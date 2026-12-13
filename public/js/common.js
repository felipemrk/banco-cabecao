/* Código compartilhado entre /tv e /jogar: conexão, tabuleiro, sons e animações. */
'use strict';
const { MODES, PAWNS, PLAYER_COLORS, REACTIONS, money } = window.BOARD;
// O tabuleiro depende do modo: useBoard(modo) troca estas variáveis (ver boardFor em board.js).
let BOARD_NOW = window.BOARD.boardFor('classic');
let { SPACES, GROUPS, OWNABLE, RAILS, UTILS, groupSpaces } = BOARD_NOW;
function useBoard(mode) {
  const key = (MODES[mode] || MODES.normal).board;
  if (BOARD_NOW.key === key) return false;
  BOARD_NOW = window.BOARD.boardFor(key);
  ({ SPACES, GROUPS, OWNABLE, RAILS, UTILS, groupSpaces } = BOARD_NOW);
  return true;
}

const App = {
  state: null, info: null, offset: 0,
  goal: null,        // objetivo secreto deste jogador ({ text } ou null), só chega para o dono
  anim: {},          // posição exibida do peão enquanto anima
  prevCash: null,
  onState: [], onFx: [], onInfo: [], onGoal: [],
};
const serverNow = () => Date.now() + App.offset;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const $ = (sel, root = document) => root.querySelector(sel);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function store(kind) {
  const st = kind === 'local' ? 'localStorage' : 'sessionStorage';
  return {
    get(k) { try { return JSON.parse(window[st].getItem(k)); } catch (e) { return null; } },
    set(k, v) { try { window[st].setItem(k, JSON.stringify(v)); } catch (e) { /* ok */ } },
    del(k) { try { window[st].removeItem(k); } catch (e) { /* ok */ } },
  };
}
const SS = store('session'), LS = store('local');

// ---------- conexão ----------
const params = new URLSearchParams(location.search);
let hostKey = params.get('host');
if (hostKey) SS.set('bc_hostkey', hostKey); else hostKey = SS.get('bc_hostkey');
const socket = io({ auth: { hostKey } });

socket.on('state', s => {
  App.offset = s.now - Date.now();
  const prev = App.state;
  useBoard(s.mode);
  App.state = s;
  App.onState.forEach(f => f(s, prev));
  App.prevCash = Object.fromEntries(s.players.map(p => [p.id, p.cash]));
});
socket.on('info', i => { App.info = i; if (i.hostKey) SS.set('bc_hostkey', i.hostKey); App.onInfo.forEach(f => f(i)); });
socket.on('goal', g => { App.goal = g; App.onGoal.forEach(f => f(g)); });
socket.on('toast', msg => toast(msg, 'err'));
socket.on('fx', fx => {
  if (fx.type === 'move') { // segura o peão na casa de origem até a animação começar
    if (App.anim[fx.id] === undefined) App.anim[fx.id] = fx.from;
  }
  if (fx.type === 'react' || fx.type === 'bid') { App.onFx.forEach(f => f(fx)); return; }
  queueFx(fx);
});
socket.on('disconnect', () => document.body.classList.add('offline'));
socket.on('connect', () => { document.body.classList.remove('offline'); App.goal = null; }); // o servidor reenvia o objetivo certo no bind

let fxChain = Promise.resolve();
function queueFx(fx) {
  fxChain = fxChain.then(() => runFx(fx)).catch(e => console.error(e));
}
async function runFx(fx) {
  const m = MODES[(App.state && App.state.mode) || 'normal'];
  App.onFx.forEach(f => f(fx));
  if (fx.type === 'dice') {
    Sound.play('dice');
    await sleep(Math.max(250, m.dice - 150));
  } else if (fx.type === 'move') {
    await animateMove(fx, m);
  }
}

async function animateMove(fx, m) {
  const { id, from, to, how } = fx;
  if (how === 'jump') {
    App.anim[id] = from; renderAllPawns(); await sleep(250);
    App.anim[id] = to; renderAllPawns(); await sleep(300);
  } else {
    const dir = how === 'back' ? -1 : 1;
    let pos = from;
    let guard = 0;
    while (pos !== to && guard++ < BOARD_NOW.size + 5) {
      pos = (pos + dir + BOARD_NOW.size) % BOARD_NOW.size;
      App.anim[id] = pos;
      renderAllPawns(id);
      Sound.play('step');
      await sleep(m.step);
    }
  }
  delete App.anim[id];
  renderAllPawns();
}

// ---------- ajudantes ----------
function player(id) { return App.state && App.state.players.find(p => p.id === id); }
function colorOf(id) {
  const s = App.state;
  if (!s) return '#999';
  const list = s.order.length ? s.order : s.players.map(p => p.id);
  const i = list.indexOf(id);
  return PLAYER_COLORS[(i < 0 ? s.players.findIndex(p => p.id === id) : i) % PLAYER_COLORS.length];
}
function curPlayer() { return App.state && App.state.turnId ? player(App.state.turnId) : null; }
function fmtClock(ms) {
  ms = Math.max(0, ms);
  const t = Math.ceil(ms / 1000), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0');
}
function pawnTag(p) { return `<span class="ptag" style="--pc:${colorOf(p.id)}">${p.pawn}</span>`; }
function nameTag(p) { return `${pawnTag(p)} <b>${esc(p.name)}</b>`; }

function toast(msg, kind = '') {
  const box = $('#toasts');
  if (!box) return;
  const d = document.createElement('div');
  d.className = 'toast ' + kind;
  d.textContent = msg;
  box.appendChild(d);
  setTimeout(() => d.classList.add('out'), 2600);
  setTimeout(() => d.remove(), 3100);
}

function act(type, data = {}) { Sound.ensure(); socket.emit('act', { type, ...data }); }
function hostCmd(type, data = {}) { Sound.ensure(); socket.emit('host', { type, ...data }); }

// ---------- relógios (deadline -> barra e texto) ----------
const tickers = new Set();
function onTick(fn) { tickers.add(fn); return () => tickers.delete(fn); }
(function loop() { tickers.forEach(f => { try { f(serverNow()); } catch (e) { console.error(e); } }); requestAnimationFrame(loop); })();

// ---------- tabuleiro ----------
const gridPos = i => BOARD_NOW.gridPos(i);
const sideOf = i => BOARD_NOW.sideOf(i);

let boards = [];
// Visão 2.5D (isométrica): só no desktop, e o jogador pode voltar ao tabuleiro plano.
function isoAllowed() { return window.innerWidth >= 900 && LS.get('bc_iso') !== false; }
function setIso(on) { LS.set('bc_iso', !!on); }
const ISO_TILT = 52; // graus de inclinação da câmera

function buildBoard(root, { mini = false, onCell = null, iso = false } = {}) {
  root.classList.add('board');
  // a grade tem side+1 linhas e colunas; o miolo vai da linha 2 até --end
  const span = BOARD_NOW.side - 1 + 3.2;
  const BOARD_GAPS = BOARD_NOW.side; // há side linhas de 1px entre as side+1 trilhas
  root.style.setProperty('--cols', BOARD_NOW.side - 1);
  root.style.setProperty('--span', span);
  root.style.setProperty('--end', BOARD_NOW.side + 1);
  root.style.setProperty('--gaps', BOARD_NOW.side);
  if (mini) root.classList.add('mini');
  if (iso) { root.classList.add('iso'); root.parentElement.classList.add('isowrap'); }
  root.innerHTML = '';
  const cells = [];
  for (const sp of SPACES) {
    const [r, c] = gridPos(sp.i);
    const d = document.createElement('div');
    d.className = `cell side-${sideOf(sp.i)} t-${sp.type}`;
    d.style.gridRow = r; d.style.gridColumn = c;
    d.dataset.i = sp.i;
    const color = sp.group ? GROUPS[sp.group].color : null;
    d.innerHTML = `${color ? `<div class="band" style="background:${color}"></div>` : ''}
      ${iso ? isoCellHTML(sp) : `<div class="ce"><div class="emo">${sp.emoji}</div><div class="nm">${esc(sp.short)}</div>${sp.price ? `<div class="pr">${money(sp.price)}</div>` : ''}</div>`}
      <div class="bld"></div><div class="own"></div><div class="pawns"></div>`;
    if (onCell) d.addEventListener('click', () => onCell(sp.i));
    root.appendChild(d);
    cells.push(d);
  }
  let center = document.createElement('div');
  center.className = 'center';
  root.appendChild(center);
  if (iso) {
    // o chão (parque) fica no tabuleiro; os textos e os dados ficam num painel em 2D por cima
    center.className = 'floor';
    center.innerHTML = isoPark();
    const plinth = document.createElement('div');
    plinth.className = 'plinth';
    plinth.innerHTML = `<div class="pc" style="left:0;top:0">${vpalm(-0.22, -0.22)}</div><div class="pc" style="left:100%;top:0">${vpalm(0.22, -0.22)}</div>
      <div class="pc" style="left:0;top:100%">${vpalm(-0.22, 0.22)}</div><div class="pc" style="left:100%;top:100%">${vpalm(0.22, 0.22, 0, 0.8)}</div>`;
    root.appendChild(plinth);
    root.parentElement.querySelectorAll('.hud').forEach(h => h.remove());
    const hud = document.createElement('div');
    hud.className = 'hud';
    root.parentElement.appendChild(hud);
    center = hud;
  }
  const b = { root, cells, center, mini, iso, pawnEls: {} };
  boards = boards.filter(x => x.root.isConnected); // descarta tabuleiros de partidas anteriores (outro tamanho)
  boards.push(b);
  const fit = () => {
    const par = root.parentElement, cs = getComputedStyle(par);
    const w = par.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const h = par.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    let size;
    if (iso && h > 0) {
      // diamante: largura = lado × 1,414; altura = lado × 1,414 × cos(inclinação), mais a espessura e os prédios
      size = Math.max(200, Math.min(w / (1.414 * 1.075), h * 0.95 / (1.414 * Math.cos(ISO_TILT * Math.PI / 180) * 1.075 + 0.1))) - 4;
    } else size = Math.max(200, mini || h <= 0 ? w : Math.min(w, h)) - 4;
    // span unidades + (side) linhas de 1px + borda de 2px de cada lado
    const u = ((size - (BOARD_GAPS + 6)) / span) + 'px';
    root.style.setProperty('--u', u);
    if (iso) { par.style.setProperty('--u', u); root.style.setProperty('--pu', (parseFloat(u) * 1.45) + 'px'); }
  };
  new ResizeObserver(fit).observe(root.parentElement);
  fit();
  return b;
}

// ---------- modelos 3D em blocos (medidas em unidades --u do tabuleiro) ----------
// A câmera vê o topo, a face +y (frente) e a face +x (direita) de cada bloco.
const mixc = (c, p) => `color-mix(in srgb, ${c} ${p}%, #000)`;
const r3 = n => Math.round(n * 1000) / 1000;
function vbox(x, y, w, d, h, o = {}) {
  const c = o.c || '#ddd';
  return `<div class="bx ${o.cls || ''}" style="--x:${r3(x)};--y:${r3(y)};--w:${r3(w)};--d:${r3(d)};--h:${r3(h)};--z:${r3(o.z || 0)};--ct:${c};--cf:${mixc(c, 86)};--cr:${mixc(c, 68)}${o.cw ? `;--cw:${o.cw}` : ''}"><i class="t"></i><i class="f"></i><i class="r"></i></div>`;
}
// telhado de duas águas (cumeeira ao longo de x, altura = d/2)
function vgable(x, y, w, d, z, c) {
  return `<div class="gb" style="--x:${r3(x)};--y:${r3(y)};--w:${r3(w)};--d:${r3(d)};--z:${r3(z)};--ct:${c};--cf:${mixc(c, 84)};--cr:${mixc(c, 66)}"><i class="s2"></i><i class="s1"></i><i class="g"></i></div>`;
}
function vtree(cx, cy, z = 0, k = 1) {
  return vbox(cx - .045 * k, cy - .045 * k, .09 * k, .09 * k, .2 * k, { z, c: '#7a5230' })
    + vbox(cx - .19 * k, cy - .19 * k, .38 * k, .38 * k, .26 * k, { z: z + .2 * k, c: '#3f9b4b' })
    + vbox(cx - .12 * k, cy - .12 * k, .24 * k, .24 * k, .2 * k, { z: z + .46 * k, c: '#58bb62' });
}
function vpine(cx, cy, z = 0, k = 1) {
  return vbox(cx - .04 * k, cy - .04 * k, .08 * k, .08 * k, .14 * k, { z, c: '#6b4a2b' })
    + vbox(cx - .18 * k, cy - .18 * k, .36 * k, .36 * k, .16 * k, { z: z + .14 * k, c: '#2e7d4f' })
    + vbox(cx - .13 * k, cy - .13 * k, .26 * k, .26 * k, .16 * k, { z: z + .3 * k, c: '#35905a' })
    + vbox(cx - .08 * k, cy - .08 * k, .16 * k, .16 * k, .16 * k, { z: z + .46 * k, c: '#3ea568' })
    + vbox(cx - .035 * k, cy - .035 * k, .07 * k, .07 * k, .12 * k, { z: z + .62 * k, c: '#48b874' });
}
function vpalm(cx, cy, z = 0, k = 1) {
  return vbox(cx - .035 * k, cy - .035 * k, .07 * k, .07 * k, .58 * k, { z, c: '#a07f52' })
    + vbox(cx - .3 * k, cy - .06 * k, .6 * k, .12 * k, .04 * k, { z: z + .58 * k, c: '#3fae5a' })
    + vbox(cx - .06 * k, cy - .3 * k, .12 * k, .6 * k, .04 * k, { z: z + .62 * k, c: '#49bd66' })
    + vbox(cx - .08 * k, cy - .08 * k, .16 * k, .16 * k, .06 * k, { z: z + .66 * k, c: '#2f9a4c' });
}
function vcactus(cx, cy, z = 0, k = 1) {
  const c = '#3d9a50';
  return vbox(cx - .05 * k, cy - .05 * k, .1 * k, .1 * k, .46 * k, { z, c })
    + vbox(cx - .19 * k, cy - .04 * k, .14 * k, .08 * k, .07 * k, { z: z + .16 * k, c }) + vbox(cx - .19 * k, cy - .04 * k, .08 * k, .08 * k, .16 * k, { z: z + .23 * k, c })
    + vbox(cx + .05 * k, cy - .04 * k, .13 * k, .08 * k, .07 * k, { z: z + .25 * k, c }) + vbox(cx + .1 * k, cy - .04 * k, .08 * k, .08 * k, .14 * k, { z: z + .32 * k, c });
}
function vrotor(x, y, h, s) {
  return `<div class="rotor" style="--x:${r3(x)};--y:${r3(y)};--h:${h};--s:${s}"><div class="sp"><b></b><b></b><b></b><u></u></div></div>`;
}

// Peões: os bichos do Ceará em blocos, em cima de um disco na cor do jogador.
function pawnModel(emoji) {
  const B = (x, y, w, d, h, z, c) => vbox(x, y, w, d, h, { z, c });
  switch (emoji) {
    case '🐢': return B(.06, .1, .08, .08, .06, 0, '#8bc34a') + B(.36, .1, .08, .08, .06, 0, '#8bc34a') + B(.06, .34, .08, .08, .06, 0, '#8bc34a') + B(.36, .34, .08, .08, .06, 0, '#8bc34a')
      + B(.1, .1, .3, .32, .14, .05, '#3f8f4f') + B(.15, .16, .2, .2, .06, .19, '#2f7a40') + B(.2, .42, .1, .1, .1, .07, '#9ccc65');
    case '🦀': return B(.04, .16, .08, .04, .05, 0, '#c62828') + B(.38, .16, .08, .04, .05, 0, '#c62828') + B(.04, .26, .08, .04, .05, 0, '#c62828') + B(.38, .26, .08, .04, .05, 0, '#c62828')
      + B(.12, .12, .26, .22, .11, .04, '#e53935') + B(.03, .36, .11, .11, .1, .04, '#ef5350') + B(.36, .36, .11, .11, .1, .04, '#ef5350')
      + B(.17, .3, .03, .03, .08, .15, '#ffffff') + B(.3, .3, .03, .03, .08, .15, '#ffffff') + B(.165, .295, .04, .04, .03, .23, '#111111') + B(.295, .295, .04, .04, .03, .23, '#111111');
    case '🐦': return B(.18, .24, .03, .03, .09, 0, '#f39c12') + B(.29, .24, .03, .03, .09, 0, '#f39c12')
      + B(.14, .1, .22, .28, .17, .09, '#222222') + B(.16, .1, .18, .16, .04, .26, '#ffffff') + B(.17, .28, .16, .14, .14, .26, '#222222')
      + B(.21, .34, .08, .08, .07, .4, '#e53935') + B(.22, .42, .06, .06, .04, .3, '#f1c40f') + B(.2, .02, .1, .08, .04, .12, '#333333');
    case '🐍': return B(.06, .08, .38, .36, .07, 0, '#b8963e') + B(.13, .14, .24, .24, .07, .07, '#8d6e2f') + B(.2, .24, .1, .1, .17, .14, '#b8963e')
      + B(.16, .24, .18, .2, .09, .31, '#c9a84a') + B(.235, .44, .03, .06, .02, .33, '#e53935') + B(.44, .04, .06, .06, .16, 0, '#e8d9a0');
    case '🐐': return B(.13, .1, .05, .05, .15, 0, '#bdbdbd') + B(.32, .1, .05, .05, .15, 0, '#bdbdbd') + B(.13, .34, .05, .05, .15, 0, '#bdbdbd') + B(.32, .34, .05, .05, .15, 0, '#bdbdbd')
      + B(.11, .08, .28, .33, .16, .15, '#f5f5f5') + B(.17, .36, .16, .15, .14, .31, '#eeeeee') + B(.17, .38, .04, .04, .1, .45, '#8d6e63') + B(.29, .38, .04, .04, .1, .45, '#8d6e63')
      + B(.22, .51, .06, .03, .07, .24, '#9e9e9e') + B(.22, .04, .06, .04, .06, .27, '#f5f5f5');
    case '🦎': return B(.06, .16, .12, .05, .04, 0, '#5aa83b') + B(.32, .16, .12, .05, .04, 0, '#5aa83b') + B(.06, .32, .12, .05, .04, 0, '#5aa83b') + B(.32, .32, .12, .05, .04, 0, '#5aa83b')
      + B(.18, .12, .14, .3, .08, .02, '#6fbf4a') + B(.16, .42, .18, .12, .1, .02, '#7ccc55') + B(.215, 0, .07, .12, .05, .02, '#5aa83b')
      + B(.17, .49, .04, .04, .03, .12, '#111111') + B(.29, .49, .04, .04, .03, .12, '#111111');
  }
  return `<span class="pw-e">${emoji}</span>`;
}

// Modelo 3D da casa (ou '' quando o ícone é abstrato e fica impresso no cartão).
function isoModel(sp) {
  const side = sideOf(sp.i);
  const W = '#cfeaff';
  if (side === 'corner') {
    if (sp.type === 'go') return vbox(.28, .5, .12, .12, .62, { c: '#f4f6f7' }) + vbox(1.12, .5, .12, .12, .62, { c: '#f4f6f7' })
      + vbox(.22, .47, 1.08, .18, .2, { z: .62, c: '#ffffff', cls: 'chk' }) + vbox(.22, .47, 1.08, .18, .04, { z: .82, c: '#e23b3b' });
    if (sp.type === 'jail') return vbox(.45, .35, .75, .55, .34, { c: '#a3a9af', cls: 'bars' }) + vbox(.4, .3, .85, .65, .06, { z: .34, c: '#5f666d' })
      + vbox(.2, .45, .18, .18, .56, { c: '#8d949b' }) + vbox(.17, .42, .24, .24, .05, { z: .56, c: '#e23b3b' });
    if (sp.type === 'parking') return [[.3, .25], [.9, .25], [.3, .75], [.9, .75]].map(([x, y]) => vbox(x, y, .05, .05, .36, { c: '#8b5a2b' })).join('')
      + vbox(.42, .36, .4, .3, .17, { c: '#f1e0b8' })
      + vbox(.2, .15, .85, .75, .06, { z: .36, c: '#e0ab45' }) + vbox(.32, .26, .61, .53, .08, { z: .42, c: '#cf9a36' }) + vbox(.45, .38, .35, .29, .08, { z: .5, c: '#bd882b' })
      + vbox(1.26, .48, .04, .04, .4, { c: '#ffffff' }) + vbox(1.1, .32, .36, .36, .05, { z: .4, c: '#ef5350' }) + vbox(1.2, .42, .16, .16, .04, { z: .45, c: '#ffffff' });
    if (sp.type === 'gotojail') return vbox(.4, .28, .62, .5, .46, { c: '#2456a6', cls: 'win', cw: W }) + vbox(.35, .23, .72, .6, .06, { z: .46, c: '#f4f6f7' })
      + vbox(.55, .46, .13, .13, .1, { z: .52, c: '#ff3b3b', cls: 'siren' }) + vbox(.74, .46, .13, .13, .1, { z: .52, c: '#3b8bff', cls: 'siren alt' });
    return '';
  }
  const horiz = side === 'b' || side === 't';
  const off = sp.type === 'prop' ? (side === 'b' ? .34 : side === 'r' ? .28 : 0) : 0;
  const P = (a, b, wa, db, h, o) => horiz ? vbox(a, b + off, wa, db, h, o) : vbox(b + off, a, db, wa, h, o);
  const C = (fn, a, b, z, k) => horiz ? fn(a, b + off, z, k) : fn(b + off, a, z, k);
  switch (sp.name) {
    case 'Aeroporto de Fortaleza': return P(.06, .2, .5, .3, .15, { c: '#e9eef2', cls: 'win', cw: '#7fc4ee' }) + P(.68, .28, .14, .14, .52, { c: '#dfe5ea' })
      + P(.62, .22, .26, .26, .14, { z: .52, c: '#2f6f9f', cls: 'win', cw: W }) + P(.66, .26, .18, .18, .04, { z: .66, c: '#e9573f' });
    case 'Porto do Pecém': return P(.06, .16, .32, .14, .13, { c: '#e4572e' }) + P(.06, .34, .32, .14, .13, { c: '#2e86de' }) + P(.06, .52, .32, .14, .13, { c: '#27ae60' })
      + P(.06, .25, .32, .14, .13, { z: .13, c: '#f4b400' })
      + [[.52, .16], [.86, .16], [.52, .5], [.86, .5]].map(([a, b]) => P(a, b, .06, .06, .58, { c: '#f39c12' })).join('')
      + P(.4, .28, .56, .12, .07, { z: .58, c: '#e67e22' });
    case 'Rodoviária': return P(.05, .1, .05, .05, .32, { c: '#7f8c8d' }) + P(.9, .1, .05, .05, .32, { c: '#7f8c8d' }) + P(.02, .06, .96, .24, .05, { z: .32, c: '#e94f37' })
      + P(.22, .4, .1, .2, .06, { c: '#222' }) + P(.66, .4, .1, .2, .06, { c: '#222' }) + P(.16, .4, .68, .2, .2, { z: .06, c: '#ffc531', cls: 'win', cw: '#3b5368' });
    case 'Metrô de Fortaleza': return P(.03, .18, .94, .42, .05, { c: '#9aa3ab' }) + P(.08, .29, .84, .2, .24, { z: .05, c: '#e23b3b', cls: 'win', cw: '#dff3ff' }) + P(.1, .31, .8, .16, .03, { z: .29, c: '#c9ced3' });
    case 'Cagece': return [[.34, .19], [.61, .19], [.34, .46], [.61, .46]].map(([a, b]) => P(a, b, .05, .05, .36, { c: '#8795a1' })).join('')
      + P(.28, .13, .44, .44, .26, { z: .36, c: '#2e9bd6' }) + P(.33, .18, .34, .34, .05, { z: .62, c: '#1c6fa3' });
    case 'Parque Eólico': return P(.42, .26, .16, .16, .06, { c: '#b9c0c6' }) + P(.47, .31, .06, .06, .84, { z: .06, c: '#f4f6f7' }) + P(.44, .28, .12, .14, .08, { z: .9, c: '#e8ecef' })
      + (horiz ? vrotor(.5, .44, .94, .86) : vrotor(.44, .5, .94, .86));
    // propriedades cujo ícone é um lugar ou objeto
    case 'Quixadá': return P(.24, .14, .3, .24, .3, { c: '#8d8f92' }) + P(.56, .2, .2, .18, .17, { c: '#a1a3a6' }) + P(.3, .18, .16, .14, .13, { z: .3, c: '#7d7f82' });
    case 'Crateús': return C(vcactus, .5, .25, 0, 1);
    case 'Crato': return C(vtree, .5, .25, 0, 1);
    case 'Cocó': return C(vtree, .36, .26, 0, .9) + C(vtree, .7, .22, 0, .7);
    case 'Pacoti': return C(vpine, .5, .25, 0, 1);
    case 'Caponga': return C(vpalm, .5, .25, 0, 1);
    case 'Juazeiro do Norte': return P(.14, .16, .16, .16, .46, { c: '#fbe8c0' }) + P(.12, .14, .2, .2, .05, { z: .46, c: '#c0392b' }) + P(.21, .23, .025, .025, .12, { z: .51, c: '#f1c40f' })
      + P(.32, .14, .44, .24, .24, { c: '#fff3d6', cls: 'win', cw: '#8fb9d9' }) + P(.3, .12, .48, .28, .05, { z: .24, c: '#c0392b' });
    case 'Tianguá': return P(.14, .06, .72, .4, .12, { c: '#6aa35a' }) + P(.26, .12, .48, .28, .14, { z: .12, c: '#5c9350' }) + P(.37, .18, .26, .16, .14, { z: .26, c: '#8a8f8a' }) + P(.44, .22, .12, .08, .06, { z: .4, c: '#ffffff' });
    case 'Morro Branco': return P(.12, .08, .56, .34, .1, { c: '#f6e3b4' }) + P(.22, .14, .32, .2, .1, { z: .1, c: '#f1d9a0' }) + P(.72, .2, .2, .2, .07, { c: '#f8ebc8' });
    case 'Centro': return P(.18, .08, .64, .38, .05, { c: '#e8e2d0' }) + [[.2, .1], [.75, .1], [.2, .39], [.75, .39], [.475, .39]].map(([a, b]) => P(a, b, .05, .05, .26, { z: .05, c: '#ffffff' })).join('')
      + P(.28, .16, .44, .2, .26, { z: .05, c: '#d9d2bd' }) + P(.18, .08, .64, .38, .06, { z: .31, c: '#cfc7ae' }) + P(.3, .16, .4, .22, .05, { z: .37, c: '#bdb59c' });
    case 'Henrique Jorge': return P(.18, .14, .64, .26, .2, { c: '#f6c85f', cls: 'win', cw: '#ffffff' }) + P(.16, .12, .68, .3, .04, { z: .2, c: '#b03a2e' }) + P(.86, .3, .025, .025, .4, { c: '#ffffff' }) + P(.885, .3, .1, .02, .07, { z: .33, c: '#2fa84f' });
    case 'Aldeota': return P(.18, .12, .2, .2, .6, { c: '#5b8fb9', cls: 'win', cw: W }) + P(.42, .2, .18, .2, .4, { c: '#7aa7c7', cls: 'win', cw: W }) + P(.64, .1, .18, .22, .76, { c: '#3f6f94', cls: 'win', cw: W });
    case 'Meireles': return P(.24, .12, .52, .26, .5, { c: '#f4d9b0', cls: 'win', cw: '#6aa9d8' }) + P(.22, .1, .56, .3, .04, { z: .5, c: '#e07b3a' }) + P(.42, .2, .16, .08, .1, { z: .54, c: '#e53935' });
    case 'Canoa Quebrada': return P(.16, .08, .68, .38, .04, { c: '#f3dfa2' }) + C(vpalm, .42, .26, .04, .85) + P(.62, .26, .14, .1, .06, { z: .04, c: '#8d8f92' });
  }
  return '';
}

// Conteúdo impresso no cartão (emoji, nome e valor), na orientação da casa.
function isoCellHTML(sp) {
  const side = sideOf(sp.i), model = isoModel(sp);
  const cls = side === 'corner' ? 'fc' : sp.type === 'prop' ? ((side === 'b' || side === 'r') ? 'btop' : 'bbot') : 'nb';
  return `<div class="face ${cls} ${model ? 'has3d' : ''}">${model ? '' : `<div class="emo">${sp.emoji}</div>`}<div class="nm ${side === 'corner' ? '' : sp.short.length > 10 && !sp.short.includes(' ') ? 'xlong' : sp.short.length >= 9 ? 'long' : ''}">${esc(sp.short)}</div>${sp.price ? `<div class="pr">${money(sp.price)}</div>` : ''}</div>${model ? `<div class="mdl">${model}</div>` : ''}`;
}

// Centro do tabuleiro: maquete do Ceará. Serra ao fundo, cidade à direita, caatinga à esquerda e praia na frente.
function isoPark() {
  const zn = (cls, x, y, w, d) => `<i class="zn ${cls}" style="--x:${x};--y:${y};--w:${w};--d:${d}"></i>`;
  const sail = (x, y, z, s) => `<i class="sail" style="--x:${x};--y:${y};--z:${z};--s:${s}"></i>`;
  const W = '#cfeaff';
  const house = (x, y, c, roof, z = 0) => vbox(x, y, .34, .3, .2, { z, c }) + vgable(x - .02, y - .02, .38, .34, z + .2, roof);
  const umbrella = (x, y, c) => vbox(x, y, .03, .03, .28, { c: '#ffffff' }) + vbox(x - .13, y - .13, .29, .29, .04, { z: .28, c });
  const jangada = (x, y) => vbox(x, y, .5, .18, .05, { c: '#b8895a' }) + vbox(x + .22, y + .07, .03, .03, .5, { z: .05, c: '#7a5230' }) 
    + vbox(x + .25, y + .075, .22, .02, .13, { z: .1, c: '#ffffff' }) + vbox(x + .25, y + .075, .15, .02, .13, { z: .23, c: '#ffffff' }) + vbox(x + .25, y + .075, .08, .02, .13, { z: .36, c: '#ffffff' });
  // serra
  const serra = vbox(.62, .62, 3.4, 3.4, .18, { c: '#74ad62' }) + vbox(1.02, 1.02, 2.4, 2.4, .2, { z: .18, c: '#629a54' })
    + vbox(1.42, 1.42, 1.5, 1.5, .22, { z: .38, c: '#538947' }) + vbox(1.8, 1.8, .7, .7, .22, { z: .6, c: '#8a918a' }) + vbox(1.98, 1.98, .34, .34, .1, { z: .82, c: '#ffffff' })
    + vpine(.82, 3.72, .18, .8) + vpine(3.72, .82, .18, .8) + vpine(3.72, 2.3, .18, .9) + vpine(2.3, 3.72, .18, .9) + vpine(3.72, 3.72, .18, 1) + vtree(.82, 2.2, .18, .7)
    + vpine(3.16, 1.7, .38, .8) + vpine(1.7, 3.16, .38, .8) + vpine(3.16, 3.16, .38, .9)
    + house(2.5, 1.5, '#fff3dc', '#b03a2e', .6) + vpine(2.7, 2.7, .6, .7)
    + vbox(2.1, 3.42, .22, .04, .2, { z: .18, c: '#7fd4f2' }) + vbox(2.1, 2.92, .22, .5, .02, { z: .38, c: '#7fd4f2' });
  // cidade
  const city = zn('zcity', 5.3, .62, 3.24, 3.3)
    + vbox(5.6, .8, .5, .5, 0.93, { c: '#5b8fb9', cls: 'win', cw: W }) + vbox(6.35, .75, .45, .45, 1.21, { c: '#3f6f94', cls: 'win', cw: W })
    + vbox(7.05, .8, .55, .5, 0.78, { c: '#7aa7c7', cls: 'win', cw: W }) + vbox(7.85, .8, .5, .5, 1.02, { c: '#4d7ea8', cls: 'win', cw: W })
    + vbox(6.48, .88, .19, .19, 0.25, { z: 1.21, c: '#c9ced3' }) + vbox(6.56, .96, .03, .03, 0.3, { z: 1.46, c: '#e23b3b' })
    + vbox(5.7, 1.65, .5, .5, 0.56, { c: '#f4d9b0', cls: 'win', cw: '#6aa9d8' }) + vbox(6.45, 1.7, .6, .45, 0.68, { c: '#e8eef2', cls: 'win', cw: '#6aa9d8' })
    + vbox(7.3, 1.65, .45, .5, 0.5, { c: '#f6c85f', cls: 'win', cw: '#ffffff' }) + vbox(7.95, 1.7, .45, .45, 0.62, { c: '#c9d6df', cls: 'win', cw: '#5b8fb9' })
    + vbox(5.75, 2.55, .6, .4, 0.45, { c: '#e9967a', cls: 'win', cw: '#ffffff' }) + vbox(6.6, 2.6, .4, .4, 0.55, { c: '#d7e3ea', cls: 'win', cw: '#5b8fb9' })
    + house(7.25, 2.6, '#fff3dc', '#c0392b') + house(7.85, 2.6, '#ffe9c9', '#2e86de')
    + vtree(5.65, 3.5, 0, .6) + house(6.1, 3.35, '#fdf1d8', '#27ae60') + vtree(6.9, 3.5, 0, .6) + house(7.3, 3.35, '#fff3dc', '#e67e22') + vtree(8.15, 3.5, 0, .6);
  // caatinga
  const caat = zn('zcaat', .62, 5, 3.3, 3.54)
    + vcactus(1.2, 5.6, 0, 1.1) + vcactus(2.8, 5.45, 0, 1.3) + vcactus(1, 7.3) + vcactus(3.3, 7.7, 0, 1.1) + vcactus(2.2, 8.1, 0, .8) + vcactus(3.5, 6.3, 0, .8)
    + vbox(1.55, 6.35, .62, .5, .62, { c: '#9a8f84' }) + vbox(2.2, 6.55, .4, .4, .34, { c: '#ada399' }) + vbox(1.65, 6.45, .36, .3, .24, { z: .62, c: '#8a7f75' }) + vbox(1.3, 6.75, .22, .22, .16, { c: '#b5aba1' })
    + house(2.75, 6.9, '#dba676', '#a8553a') + vbox(2.45, 7.35, .04, .04, .14, { c: '#7a5230' }) + vbox(2.45, 7.35, .9, .03, .03, { z: .14, c: '#7a5230' }) + vbox(3.33, 7.35, .04, .04, .14, { c: '#7a5230' })
    + vbox(1.75, 7.75, .06, .06, .34, { c: '#6b4a2b' }) + vbox(1.6, 7.76, .36, .04, .04, { z: .34, c: '#6b4a2b' }) + vbox(1.64, 7.76, .04, .04, .14, { z: .38, c: '#6b4a2b' }) + vbox(1.9, 7.76, .04, .04, .1, { z: .38, c: '#6b4a2b' });
  // praia e mar
  const praia = zn('zsand', 5, 5, 3.54, 3.54) + zn('zsea', 6.3, 6.3, 2.24, 2.24)
    + vpalm(5.45, 5.5) + vpalm(6.3, 5.35, 0, .85) + vpalm(5.35, 6.5, 0, .9) + vpalm(5.5, 7.9) + vpalm(7.3, 5.45, 0, .9)
    + vbox(8, 5.5, .32, .32, .3, { c: '#ffffff' }) + vbox(8.03, 5.53, .26, .26, .3, { z: .3, c: '#e23b3b' }) + vbox(8.06, 5.56, .2, .2, .3, { z: .6, c: '#ffffff' })
    + vbox(8.01, 5.51, .3, .3, .05, { z: .9, c: '#3a3f44' }) + vbox(8.09, 5.59, .14, .14, .13, { z: .95, c: '#ffd54a', cls: 'siren' }) + vbox(8.06, 5.56, .2, .2, .05, { z: 1.08, c: '#e23b3b' })
    + umbrella(6, 6.15, '#ef5350') + umbrella(5.95, 7.25, '#f4b400') + umbrella(6.9, 5.95, '#2e86de')
    + vbox(6.6, 5.6, .5, .36, .2, { c: '#f1e0b8' }) + vbox(6.54, 5.54, .62, .48, .06, { z: .2, c: '#d9a441' })
    + jangada(6.9, 7.2) + jangada(7.6, 6.75) + jangada(7.45, 7.95);
  return '<i class="pond"></i>' + serra + city + caat + praia + vtree(4.5, .95, 0, .8) + vpalm(4.5, 8.1, 0, .9) + vtree(.95, 4.5, 0, .8) + vpalm(8.1, 4.5, 0, .9);
}

// Casas e hotel em cima da faixa de cor.
function isoBuildings(i, level) {
  if (!level) return '';
  const side = sideOf(i);
  const horiz = side === 'b' || side === 't';
  const band = side === 'b' ? 0.068 : side === 't' ? 1.264 + 0.068 : side === 'l' ? 1.328 + 0.036 : 0.036;
  const own = 'var(--own, #d33)';
  if (level === 5) {
    return horiz
      ? vbox(.19, band - .02, .62, .24, .46, { c: '#f7b267', cls: 'win', cw: '#fff8e7' }) + vbox(.16, band - .04, .68, .28, .05, { z: .46, c: own })
      : vbox(band - .02, .19, .24, .62, .46, { c: '#f7b267', cls: 'win', cw: '#fff8e7' }) + vbox(band - .04, .16, .28, .68, .05, { z: .46, c: own });
  }
  let h = '';
  for (let k = 0; k < level; k++) {
    const o = 0.04 + k * 0.235;
    const [x, y] = horiz ? [o, band] : [band, o];
    h += vbox(x, y, .2, .2, .15, { c: '#fff3dc' }) + vgable(x - .015, y - .015, .23, .23, .15, own);
  }
  return h;
}

function updateBoard(b, s) {
  for (const i of OWNABLE) {
    const pr = s.props[i];
    const cell = b.cells[i];
    const owner = pr.owner && player(pr.owner);
    cell.classList.toggle('owned', !!owner);
    cell.classList.toggle('mortgaged', !!pr.mortgaged);
    cell.style.setProperty('--own', owner ? colorOf(owner.id) : 'transparent');
    cell.querySelector('.own').textContent = owner ? owner.pawn : '';
    const bld = cell.querySelector('.bld');
    if (b.iso) {
      if (bld.dataset.lv !== String(pr.level)) { bld.dataset.lv = String(pr.level); bld.innerHTML = isoBuildings(i, pr.level); }
    } else if (b.mini) bld.textContent = pr.level === 5 ? 'H' : (pr.level ? String(pr.level) : '');
    else bld.textContent = pr.level === 5 ? '🏨' : '🏠'.repeat(pr.level);
    bld.classList.toggle('hotel', pr.level === 5);
  }
  renderPawns(b, s);
}

function renderPawns(b, s, hopId) {
  s = s || App.state;
  if (!s) return;
  const live = new Set();
  const turnId = s.turnId;
  for (const p of s.players) {
    if (p.bankrupt || p.removed || s.status === 'lobby') continue;
    live.add(p.id);
    let el = b.pawnEls[p.id];
    if (!el) {
      el = document.createElement('span');
      el.className = 'pawn';
      b.pawnEls[p.id] = el;
    }
    if (b.iso) { if (el.dataset.m !== p.pawn) { el.dataset.m = p.pawn; el.innerHTML = pawnModel(p.pawn); } }
    else el.textContent = p.pawn;
    el.style.setProperty('--pc', colorOf(p.id));
    el.classList.toggle('turn', p.id === turnId);
    el.classList.toggle('off', !p.connected);
    el.classList.toggle('jailed', !!p.inJail);
    el.title = p.name;
    const pos = App.anim[p.id] !== undefined ? App.anim[p.id] : p.pos;
    const cell = b.cells[pos];
    if (!cell) continue; // posição fora deste tabuleiro (ex.: tabuleiro de outro modo)
    const box = cell.querySelector('.pawns');
    if (el.parentElement !== box) {
      box.appendChild(el);
      if (hopId === p.id) { el.classList.remove('hop'); void el.offsetWidth; el.classList.add('hop'); }
    }
  }
  for (const id of Object.keys(b.pawnEls)) if (!live.has(id)) { b.pawnEls[id].remove(); delete b.pawnEls[id]; }
}
function renderAllPawns(hopId) { boards.forEach(b => renderPawns(b, null, hopId)); }

function pawnBubble(id, emoji) {
  for (const b of boards) {
    const el = b.pawnEls[id];
    if (!el) continue;
    const r = el.getBoundingClientRect();
    const d = document.createElement('div');
    d.className = 'bubble';
    d.textContent = emoji;
    d.style.left = (r.left + r.width / 2) + 'px';
    d.style.top = r.top + 'px';
    document.body.appendChild(d);
    setTimeout(() => d.remove(), 2200);
  }
}

function floatMoney(id, diff) {
  for (const b of boards) {
    const el = b.pawnEls[id];
    if (!el) continue;
    const r = el.getBoundingClientRect();
    const d = document.createElement('div');
    d.className = 'floatmoney ' + (diff > 0 ? 'up' : 'down');
    d.textContent = (diff > 0 ? '+' : '−') + money(Math.abs(diff));
    d.style.left = Math.min(window.innerWidth - 60, Math.max(60, r.left + r.width / 2)) + 'px';
    d.style.top = r.top + 'px';
    document.body.appendChild(d);
    setTimeout(() => d.remove(), 1800);
  }
}

// ---------- dados ----------
const PIPS = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };
function dieHTML(n) {
  return `<div class="die">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(k => `<i class="${PIPS[n].includes(k) ? 'on' : ''}"></i>`).join('')}</div>`;
}
async function rollDiceInto(el, d, ms) {
  if (!el) return;
  el.classList.add('rolling');
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    el.innerHTML = dieHTML(1 + Math.floor(Math.random() * 6)) + dieHTML(1 + Math.floor(Math.random() * 6));
    await sleep(70);
  }
  el.classList.remove('rolling');
  el.innerHTML = dieHTML(d[0]) + dieHTML(d[1]);
  if (d[0] === d[1]) { el.classList.add('double'); setTimeout(() => el.classList.remove('double'), 1200); }
}

// ---------- descrição das casas ----------
const SPECIAL = {
  go: 'Receba R$ 200 sempre que passar ou parar aqui.',
  tax: 'Pague R$ 200 ou 10% do seu patrimônio, à sua escolha.',
  jail: 'Quem só está de passagem não sofre nada. Para sair: pague R$ 50, use a carta do jeitinho ou tire uma dupla (até 3 tentativas).',
  sorte: 'Tire uma carta de Sorte.',
  reves: 'Tire uma carta de Revés.',
  mystery: 'Mistério: tire uma carta, que pode ser de Sorte ou de Revés.',
  parking: 'Uma parada na barraca. Nada acontece.',
  gotojail: 'Vá direto para a prisão, sem passar pelo Início.',
  profit: 'Receba R$ 200.',
};

function spaceCardHTML(i) {
  const s = App.state;
  const sp = SPACES[i];
  const pr = s && s.props[i];
  const color = sp.group ? GROUPS[sp.group].color : '#0f3d3e';
  let body = '';
  if (sp.type === 'prop') {
    const r = sp.rent;
    body = `<table class="rent">
      <tr><td>Aluguel</td><td>${money(r[0])}</td></tr>
      
      ${[1, 2, 3, 4].map(k => `<tr><td>Com ${k} casa${k > 1 ? 's' : ''}</td><td>${money(r[k])}</td></tr>`).join('')}
      <tr><td>Com hotel</td><td>${money(r[5])}</td></tr>
      <tr><td>Grupo completo</td><td>+50% em tudo</td></tr>
      <tr class="sep"><td>Casa / hotel</td><td>${money(sp.house)} cada</td></tr>
      <tr><td>Hipoteca</td><td>${money(sp.price / 2)}</td></tr>
      <tr><td>Venda ao banco</td><td>${money(sp.price)}</td></tr></table>`;
  } else if (sp.type === 'rail') {
    body = `<table class="rent"><tr><td>Com 1 transporte</td><td>R$ 25</td></tr><tr><td>Com 2</td><td>R$ 50</td></tr><tr><td>Com 3</td><td>R$ 100</td></tr><tr><td>Com 4</td><td>R$ 200</td></tr>
      <tr class="sep"><td>Hipoteca</td><td>${money(sp.price / 2)}</td></tr></table>`;
  } else if (sp.type === 'util') {
    body = `<p>Com 1 companhia: 4× o valor dos dados.<br>Com as 2: 10× o valor dos dados.</p><table class="rent"><tr class="sep"><td>Hipoteca</td><td>${money(sp.price / 2)}</td></tr></table>`;
  } else {
    body = `<p>${SPECIAL[sp.type] || ''}</p>`;
  }
  let status = '';
  if (pr) {
    const o = pr.owner && player(pr.owner);
    status = o ? `<div class="owner">Dono: ${nameTag(o)}${pr.mortgaged ? ' · <span class="tagm">hipotecada</span>' : ''}${pr.level ? ` · ${pr.level === 5 ? '🏨 hotel' : '🏠'.repeat(pr.level)}` : ''}${hasTrade(s) && pr.forSale && !pr.mortgaged ? ` · 🏷️ à venda por ${money(salePrice(i, s))}` : ''}</div>`
      : `<div class="owner free">Sem dono · ${money(sp.price)}</div>`;
  }
  const here = s ? s.players.filter(p => !p.bankrupt && p.pos === i && s.status !== 'lobby') : [];
  return `<div class="spacecard">
    <div class="sc-head" style="--gc:${color}"><span class="sc-emo">${sp.emoji}</span><div><div class="sc-name">${esc(sp.name)}</div>${sp.group ? `<div class="sc-group">${GROUPS[sp.group].name}</div>` : ''}</div></div>
    ${status}${body}
    ${here.length ? `<div class="here">Aqui agora: ${here.map(nameTag).join(' ')}</div>` : ''}
  </div>`;
}

function phaseText(s) {
  const p = curPlayer();
  if (!p) return '';
  if (s.paused) return '⏸️ Partida pausada';
  const n = `${p.pawn} ${esc(p.name)}`;
  switch (s.phase) {
    case 'roll': return p.inJail ? `${n} está preso e tenta sair` : (s.extraRoll ? `${n} tirou dupla e joga de novo` : `Vez de ${n}: rolar os dados`);
    case 'moving': return `${n} está andando…`;
    case 'buy': { const sp = SPACES[s.pending.space]; return `${n} decide se compra ${sp.emoji} ${esc(sp.name)} (${money(sp.price)})`; }
    case 'tax': return `${n} escolhe como pagar o Imposto de Renda`;
    case 'auction': return `🔨 Leilão de ${SPACES[s.auction.space].emoji} ${esc(SPACES[s.auction.space].name)}`;
    case 'raise': { const d = player(s.debt.debtor); return `🆘 ${d.pawn} ${esc(d.name)} está levantando dinheiro`; }
    case 'end': return `${n} pode construir ou encerrar a vez`;
    case 'trade': return '🤝 Negociação em andamento';
  }
  return '';
}

// ---------- preço fixo e negociação (modo Objetivos) ----------
const hasTrade = s => !!(s && (MODES[s.mode] || {}).trade);
const salePrice = (i, s) => window.BOARD.salePrice(SPACES[i], s.props[i].level || 0);
// Valor de uma propriedade numa proposta: terreno mais construções (igual ao servidor).
function tradeValue(s, i) { const sp = SPACES[i]; return sp.price + (sp.house || 0) * ((s.props[i] && s.props[i].level) || 0); }
// 'R$ 300 e 🏙️ Crato'
function termsText(t) {
  const parts = [];
  if (t.cash) parts.push(money(t.cash));
  if (t.prop != null) parts.push(`${SPACES[t.prop].emoji} ${esc(SPACES[t.prop].name)}`);
  return parts.join(' e ');
}
// 'Ana negocia 🏙️ Quixadá com Beto'
function tradeLine(s) {
  const t = s.trade, b = player(t.buyer), o = player(t.owner), sp = SPACES[t.space];
  return `${b ? `${b.pawn} ${esc(b.name)}` : 'Alguém'} negocia ${sp.emoji} ${esc(sp.name)} com ${o ? esc(o.name) : 'o dono'}`;
}

function feedHTML(s, n) {
  return s.feed.slice(-n).reverse().map(e => `<li class="fk-${e.kind}">${esc(e.text)}</li>`).join('');
}

// ---------- sons (sintetizados, sem arquivos) ----------
const Sound = {
  ctx: null,
  muted: LS.get('bc_mute') === true,
  ensure() {
    if (!this.ctx) { const C = window.AudioContext || window.webkitAudioContext; if (!C) return null; this.ctx = new C(); }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  },
  toggle() { this.muted = !this.muted; LS.set('bc_mute', this.muted); if (!this.muted) this.ensure(); return this.muted; },
  tone(f, dur = 0.12, type = 'sine', vol = 0.12, at = 0, slide) {
    const c = this.ctx;
    if (this.muted || !c || c.state !== 'running') return;
    const t = c.currentTime + at;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g).connect(c.destination);
    o.start(t); o.stop(t + dur + 0.03);
  },
  noise(dur = 0.03, vol = 0.12, at = 0) {
    const c = this.ctx;
    if (this.muted || !c || c.state !== 'running') return;
    const len = Math.floor(c.sampleRate * dur);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = c.createBufferSource(), g = c.createGain(), f = c.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.value = 2400;
    g.gain.value = vol;
    src.buffer = buf; src.connect(f).connect(g).connect(c.destination);
    src.start(c.currentTime + at);
  },
  play(name) {
    switch (name) {
      case 'dice': for (let i = 0; i < 7; i++) this.noise(0.03, 0.18, i * 0.07 + Math.random() * 0.02); break;
      case 'step': this.tone(520, 0.05, 'triangle', 0.05); break;
      case 'gain': this.tone(880, 0.09, 'sine', 0.12); this.tone(1320, 0.16, 'sine', 0.1, 0.08); break;
      case 'loss': this.tone(420, 0.2, 'sawtooth', 0.05, 0, 220); break;
      case 'buy': [523, 659, 784].forEach((f, k) => this.tone(f, 0.18, 'triangle', 0.09, k * 0.06)); break;
      case 'card': this.tone(660, 0.08, 'triangle', 0.1); this.tone(990, 0.14, 'triangle', 0.09, 0.08); break;
      case 'jail': this.tone(240, 0.35, 'square', 0.05, 0, 110); break;
      case 'tick': this.tone(1250, 0.035, 'square', 0.04); break;
      case 'bid': this.tone(740, 0.07, 'triangle', 0.1); this.tone(990, 0.07, 'triangle', 0.08, 0.06); break;
      case 'myturn': this.tone(784, 0.12, 'sine', 0.12); this.tone(1047, 0.2, 'sine', 0.1, 0.11); break;
      case 'react': this.tone(900, 0.06, 'sine', 0.06, 0, 1300); break;
      case 'bankrupt': [392, 330, 262, 196].forEach((f, k) => this.tone(f, 0.25, 'sawtooth', 0.04, k * 0.16)); break;
      case 'win': [523, 659, 784, 1047, 784, 1047].forEach((f, k) => this.tone(f, 0.2, 'triangle', 0.1, k * 0.12)); break;
      case 'build': this.noise(0.05, 0.15); this.noise(0.05, 0.15, 0.1); break;
    }
  },
};
document.addEventListener('pointerdown', () => Sound.ensure());

// Tique do leilão: acelera nos últimos 5 segundos.
let lastTick = 0;
onTick(now => {
  const s = App.state;
  if (!s || s.phase !== 'auction' || !s.deadline) return;
  const left = s.deadline - now;
  if (left > 5000 || left < 0) return;
  const gap = left > 3000 ? 1000 : left > 1500 ? 500 : 250;
  if (now - lastTick >= gap) { lastTick = now; Sound.play('tick'); }
});

// Mostra a carta tirada.
function showCard(fx) {
  const p = player(fx.id);
  const d = document.createElement('div');
  d.className = 'cardpop deck-' + fx.deck;
  d.innerHTML = `<div class="cp-in"><div class="cp-deck">${fx.deck === 'sorte' ? '🍀 Sorte' : '🌧️ Revés'}</div>
    <div class="cp-text">${esc(fx.text)}</div><div class="cp-desc">${esc(fx.desc)}</div>
    ${p ? `<div class="cp-who">${p.pawn} ${esc(p.name)}</div>` : ''}</div>`;
  document.body.appendChild(d);
  Sound.play('card');
  const m = MODES[(App.state && App.state.mode) || 'normal'];
  // some antes do peão começar a andar, para não cobrir os botões
  const show = Math.max(1100, m.card - 200);
  setTimeout(() => d.classList.add('out'), show);
  setTimeout(() => d.remove(), show + 500);
}

function modal(html, cls = '') {
  const m = $('#modal');
  m.className = 'modal ' + cls;
  m.innerHTML = `<div class="modal-box">${html}<button class="btn ghost close">Fechar</button></div>`;
  m.onclick = e => { if (e.target === m || e.target.classList.contains('close')) m.className = 'modal hidden'; };
}
