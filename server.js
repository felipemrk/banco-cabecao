'use strict';
// Banco Cabeção: servidor. Roda no PC do host.
const path = require('path');
const fs = require('fs');
const os = require('os');
const http = require('http');
const crypto = require('crypto');
const { spawn, exec } = require('child_process');
const express = require('express');
const { Server } = require('socket.io');
const QRCode = require('qrcode');
const { Game } = require('./src/game');

const PORT = Number(process.env.PORT) || 3000;
const NO_TUNNEL = process.env.NO_TUNNEL === '1';
const NO_BROWSER = process.env.NO_BROWSER === '1';
const SAVE_PATH = process.env.SAVE_PATH || path.join(__dirname, 'save', 'partida.json');
const HOST_KEY = crypto.randomBytes(8).toString('hex');

const app = express();
const pub = path.join(__dirname, 'public');
app.get('/', (req, res) => res.redirect('/jogar'));
app.get('/tv', (req, res) => res.sendFile(path.join(pub, 'tv.html')));
app.get('/jogar', (req, res) => res.sendFile(path.join(pub, 'jogar.html')));
app.use(express.static(pub));

const server = http.createServer(app);
const io = new Server(server, { pingInterval: 10000, pingTimeout: 8000 });

// ---------- endereços e QR codes ----------
const info = { lanUrl: null, publicUrl: null, qrLan: null, qrPublic: null, tunnel: NO_TUNNEL ? 'off' : 'starting' };

function lanIp() {
  const all = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) all.push(a.address);
  }
  return all.find(a => a.startsWith('192.168.')) || all.find(a => a.startsWith('10.')) || all[0] || null;
}

async function setUrls() {
  const ip = lanIp();
  if (ip) {
    info.lanUrl = `http://${ip}:${PORT}/jogar`;
    info.qrLan = await QRCode.toDataURL(info.lanUrl, { margin: 1, width: 320 });
  }
}

async function setPublic(url) {
  info.publicUrl = url + '/jogar';
  info.qrPublic = await QRCode.toDataURL(info.publicUrl, { margin: 1, width: 320 });
  info.tunnel = 'on';
  sendInfo();
  console.log('\n  🌎 Link para jogar pela internet:  ' + info.publicUrl + '\n');
}

function startTunnel() {
  if (NO_TUNNEL) return;
  const local = path.join(__dirname, process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared');
  const bin = fs.existsSync(local) ? local : 'cloudflared';
  let proc;
  try {
    proc = spawn(bin, ['tunnel', '--no-autoupdate', '--url', `http://localhost:${PORT}`], { windowsHide: true });
  } catch (e) { return tunnelFail(); }
  let found = false;
  const onData = buf => {
    const m = String(buf).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
    if (m && !found) { found = true; setPublic(m[0]); }
  };
  proc.stdout.on('data', onData);
  proc.stderr.on('data', onData);
  proc.on('error', tunnelFail);
  proc.on('exit', () => { if (!found) tunnelFail(); else { info.tunnel = 'off'; info.publicUrl = null; sendInfo(); } });
  const kill = () => { try { proc.kill(); } catch (e) { /* ok */ } };
  process.on('exit', kill);
  process.on('SIGINT', () => { kill(); process.exit(0); });
}

function tunnelFail() {
  if (info.tunnel === 'failed') return;
  info.tunnel = 'failed';
  sendInfo();
  console.log('\n  ⚠️  Não consegui abrir o link pela internet (cloudflared). Dá para jogar na mesma rede Wi-Fi.\n');
}

// ---------- jogo ----------
let pending = false;
function broadcast() {
  if (pending) return;
  pending = true;
  setImmediate(() => {
    pending = false;
    io.emit('state', game.publicState());
    for (const s of io.sockets.sockets.values()) sendGoal(s);
  });
}

// O objetivo secreto vai só para o socket do próprio jogador (a TV não tem pid, nunca recebe).
function sendGoal(socket) {
  const goal = socket.data.pid ? game.privateGoal(socket.data.pid) : null;
  const key = JSON.stringify(goal);
  if ((socket.data.lastGoal || 'null') === key) return;
  socket.data.lastGoal = key;
  socket.emit('goal', goal);
}

const game = new Game({
  onChange: broadcast,
  onFx: fx => io.emit('fx', fx),
  savePath: SAVE_PATH,
});

const socketsOf = {}; // id do jogador -> nº de abas conectadas

function isLocal(socket) {
  const h = socket.handshake.headers;
  if (h['cf-connecting-ip'] || h['cf-ray'] || h['x-forwarded-for']) return false;
  const a = socket.handshake.address || '';
  return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
}

function sendInfo(socket) {
  const targets = socket ? [socket] : io.sockets.sockets.values();
  for (const s of targets) s.emit('info', { ...info, isHost: !!s.data.isHost, hostKey: s.data.isHost ? HOST_KEY : undefined });
}

function bind(socket, id) {
  if (socket.data.pid === id) return;
  unbind(socket);
  socket.data.pid = id;
  socketsOf[id] = (socketsOf[id] || 0) + 1;
  game.setConnected(id, true);
  sendGoal(socket);
}

function unbind(socket) {
  const id = socket.data.pid;
  if (!id) return;
  socket.data.pid = null;
  socketsOf[id] = Math.max(0, (socketsOf[id] || 1) - 1);
  if (!socketsOf[id]) game.setConnected(id, false);
}

io.on('connection', socket => {
  const auth = socket.handshake.auth || {};
  socket.data.isHost = isLocal(socket) || auth.hostKey === HOST_KEY;
  sendInfo(socket);
  socket.emit('state', game.publicState());

  socket.on('resume', (d, ack) => {
    const p = d && game.auth(d.id, d.token);
    if (!p) return ack && ack({ ok: false });
    bind(socket, p.id);
    ack && ack({ ok: true, id: p.id });
  });

  socket.on('join', (d, ack) => {
    const r = game.join(d && d.name, d && d.pawn);
    if (r.error) return ack && ack({ error: r.error });
    bind(socket, r.player.id);
    ack && ack({ id: r.player.id, token: r.player.token });
  });

  socket.on('leaveLobby', () => {
    const id = socket.data.pid;
    if (!id || game.s.status !== 'lobby') return;
    unbind(socket);
    game.removePlayer(id);
  });

  socket.on('act', (a, ack) => {
    const err = socket.data.pid ? game.action(socket.data.pid, a) : 'Entre na partida primeiro';
    if (err) socket.emit('toast', err);
    ack && ack({ error: err || null });
  });

  socket.on('react', emoji => { if (socket.data.pid) game.react(socket.data.pid, emoji); });

  socket.on('host', (cmd, ack) => {
    const err = socket.data.isHost ? game.host(cmd) : 'Só o host pode fazer isso';
    if (err) socket.emit('toast', err);
    ack && ack({ error: err || null });
  });

  socket.on('disconnect', () => unbind(socket));
});

server.listen(PORT, async () => {
  await setUrls();
  console.log('');
  console.log('  ============================================');
  console.log('     🏝️  BANCO CABEÇÃO  · servidor ligado');
  console.log('  ============================================');
  console.log(`  📺 Tela principal (neste PC):  http://localhost:${PORT}/tv`);
  if (info.lanUrl) console.log(`  📶 Mesma rede Wi-Fi:           ${info.lanUrl}`);
  console.log(`  🔑 Abrir a TV como host em outro aparelho: http://<endereço>/tv?host=${HOST_KEY}`);
  console.log('  Para desligar, feche esta janela.');
  console.log('');
  sendInfo();
  startTunnel();
  if (!NO_BROWSER && process.platform === 'win32') exec(`start "" "http://localhost:${PORT}/tv"`);
});
module.exports = { game, server };
