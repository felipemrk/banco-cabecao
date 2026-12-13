/* /tv: tela principal (monitor ou TV do host). */
'use strict';
let tview = null;
let T = null;

App.onInfo.push(() => render());
App.onState.push((s, prev) => render(prev));

function isHost() { return !!(App.info && App.info.isHost); }

function render(prev) {
  const s = App.state;
  if (!s) return;
  const want = s.status === 'lobby' ? 'lobby' : 'game';
  if (want !== tview) { tview = want; T = null; }
  if (tview === 'lobby') renderLobby(s);
  else renderGame(s, prev);
}

// ---------- saguão ----------
function qrBlock(title, url, qr, note) {
  if (!url) return `<div class="qr empty"><div class="qr-t">${title}</div><div class="qr-wait">${note}</div></div>`;
  return `<div class="qr"><div class="qr-t">${title}</div><img src="${qr}" alt="QR code"><div class="qr-u">${esc(url)}</div></div>`;
}

function renderLobby(s) {
  const i = App.info || {};
  const host = isHost();
  const tunnelNote = { starting: 'Abrindo o link pela internet…', failed: 'Link pela internet indisponível (cloudflared). Use o Wi-Fi.', off: 'Desligado' }[i.tunnel] || '…';
  const m = MODES[s.mode];
  $('#app').innerHTML = `
    <div class="tvlobby">
      <div class="tl-left">
        <div class="logo huge">Banco <b>Cabeção</b><small>o Banco Imobiliário do Ceará</small></div>
        <div class="qrs">
          ${qrBlock('🌎 Pela internet', i.publicUrl, i.qrPublic, tunnelNote)}
          ${qrBlock('📶 Mesma rede Wi-Fi', i.lanUrl, i.qrLan, 'Sem rede local')}
        </div>
        <p class="hint">Escaneie o QR code ou abra o link no celular. Cada um escolhe um apelido e um bicho.</p>
      </div>
      <div class="tl-right panel">
        ${host && s.saved ? `<div class="savedbox"><b>💾 Há uma partida salva</b><div>${s.saved.players.map(esc).join(', ')} · ${MODES[s.saved.mode].label}</div>
          <div class="row"><button class="btn primary" id="resume">Retomar partida</button><button class="btn ghost" id="discard">Descartar</button></div></div>` : ''}
        <h3>Jogadores (${s.players.length}/6)</h3>
        <ul class="plist big">${s.players.map(p => `<li>${nameTag(p)}${p.connected ? '' : ' <span class="off">desconectado</span>'}${host ? ` <button class="x" data-rm="${p.id}" title="Remover">✖</button>` : ''}</li>`).join('') || '<li class="hint">Ninguém ainda…</li>'}</ul>
        <h3>Modo de jogo</h3>
        ${host ? `<div class="modes">${Object.entries(MODES).map(([k, v]) => `<div class="modecard ${s.mode === k ? 'sel' : ''}" data-card="${k}">
            <div class="mc-t">${v.icon} ${v.label}</div>
            <div class="mc-d">${v.turn ? `${v.turn} s por jogada` : 'Sem relógio por jogada'}</div>
            <div class="mc-b">${v.durations.map(d => `<button class="chip ${s.mode === k && s.duration === d ? 'on' : ''}" data-mode="${k}" data-dur="${d}">${d ? (d >= 60 ? d / 60 + 'h' : d + ' min') : 'Sem limite'}</button>`).join('')}</div>
          </div>`).join('')}</div>
          <button class="btn primary wide big" id="start" ${s.players.length < 2 ? 'disabled' : ''}>🚀 Começar partida</button>
          ${s.players.length < 2 ? '<p class="hint">Precisa de pelo menos 2 jogadores.</p>' : ''}`
        : `<p><b>${m.label}</b> · ${s.duration ? s.duration + ' min' : 'sem limite'}</p><p class="hint">Aguardando o host começar.</p>
          <div class="note">🔒 Esta tela não está como <b>host</b>, por isso não dá para escolher o modo aqui. Abra <b>http://localhost:${location.port || 80}/tv</b> no PC que roda o servidor, ou use o link com <b>?host=…</b> mostrado na janela do servidor. Se você já é jogador, o botão de modo também aparece na tela de jogar quando você é o host.</div>`}
      </div>
    </div>`;
  document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => hostCmd('mode', { mode: b.dataset.mode, duration: Number(b.dataset.dur) }));
  // Tocar em qualquer parte do card escolhe o modo (com a duração atual, se for o mesmo modo, ou a primeira).
  document.querySelectorAll('[data-card]').forEach(c => c.onclick = e => {
    if (e.target.closest('[data-mode]')) return;
    const k = c.dataset.card;
    hostCmd('mode', { mode: k, duration: App.state.mode === k ? App.state.duration : MODES[k].durations[0] });
  });
  document.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => hostCmd('remove', { id: b.dataset.rm }));
  const st = $('#start'); if (st) st.onclick = () => hostCmd('start');
  const rs = $('#resume'); if (rs) rs.onclick = () => hostCmd('resume');
  const dc = $('#discard'); if (dc) dc.onclick = () => hostCmd('discardSave');
}

// ---------- jogo ----------
function buildGame() {
  $('#app').innerHTML = `
    <div class="tvgame">
      <div class="tv-board"><div id="board"></div></div>
      <aside class="tv-side">
        <div class="tv-top"><div class="logo small">Banco <b>Cabeção</b></div><div class="tv-clock" id="clock"></div><button class="iconbtn" id="iso" title="Alternar 2D / 2.5D">🧊</button><button class="iconbtn" id="mute"></button></div>
        <ul class="tv-players" id="players"></ul>
        <ul class="feed tv-feed" id="feed"></ul>
        <div class="tv-foot" id="foot"></div>
      </aside>
    </div>
    <div id="tvover"></div>`;
  T = { board: buildBoard($('#board'), { iso: isoAllowed(), onCell: i => modal(spaceCardHTML(i)) }) };
  T.board.center.innerHTML = `
    <div class="logo mid">Banco <b>Cabeção</b><small>Ceará</small></div>
    <div class="dice big" id="dice"></div>
    <div class="cstat" id="cstat"></div>
    <div class="tv-turnbar"><i id="tvfill"></i></div>
    <div class="tv-trade" id="tvtrade"></div>
    <div class="tv-auction" id="tvauction"></div>
    <div class="lastcard" id="lastcard"></div>`;
  $('#iso').onclick = () => { setIso(LS.get('bc_iso') === false); T = null; render(); };
  $('#mute').onclick = () => { Sound.toggle(); $('#mute').textContent = Sound.muted ? '🔇' : '🔊'; };
  $('#mute').textContent = Sound.muted ? '🔇' : '🔊';
  onTick(tick);
}

function tick(now) {
  const s = App.state;
  if (tview !== 'game' || !s) return;
  const c = $('#clock');
  if (c) c.textContent = s.status === 'over' ? 'Fim' : s.endsAt ? '⏱️ ' + fmtClock(s.endsAt - now) : (s.paused && s.pausedClock != null ? '⏸️ ' + fmtClock(s.pausedClock) : '♾️ Endless');
  const f = $('#tvfill');
  if (f) {
    const total = s.phase === 'auction' ? 15000 : s.phase === 'trade' ? 30000 : ((MODES[s.mode].turn || 0) * 1000);
    if (s.deadline && total) { const left = s.deadline - now; f.style.width = Math.max(0, Math.min(100, left / total * 100)) + '%'; f.parentElement.classList.toggle('low', left < 5000); f.parentElement.style.visibility = 'visible'; }
    else f.parentElement.style.visibility = 'hidden';
  }
  const tc = $('#tv-trade-count');
  if (tc) tc.textContent = s.deadline ? Math.ceil(Math.max(0, s.deadline - now) / 1000) + ' s' : '';
  const ac = $('#tv-auc-count');
  if (ac && s.deadline) { const left = Math.max(0, s.deadline - now); ac.textContent = Math.ceil(left / 1000); ac.classList.toggle('low', left < 5000); }
}

function renderGame(s, prev) {
  if (!T) buildGame();
  const host = isHost();
  updateBoard(T.board, s);
  $('#cstat').innerHTML = phaseText(s);

  // jogadores
  const list = s.order.map(id => player(id)).filter(p => p && !p.removed);
  $('#players').innerHTML = list.map(p => {
    const n = OWNABLE.filter(i => s.props[i].owner === p.id).length;
    return `<li class="${p.bankrupt ? 'dead' : ''} ${p.id === s.turnId ? 'now' : ''}" style="--pc:${colorOf(p.id)}">
      <span class="tp-pawn">${p.pawn}</span>
      <div class="tp-mid"><b>${esc(p.name)}</b> ${p.inJail ? '🚔' : ''}${p.jailCards.length ? '🃏' : ''}${!p.connected && !p.bankrupt ? ' <span class="off">📴</span>' : ''}
        <small>${p.bankrupt ? 'faliu' : `${n} prop. · patrimônio ${money(p.worth)}`}</small></div>
      <span class="tp-cash" data-id="${p.id}">${p.bankrupt ? '💀' : money(p.cash)}</span>
      ${host && s.status === 'playing' && !p.bankrupt && (!p.connected || s.mode === 'endless') ? `<button class="x" data-rm="${p.id}" title="Remover jogador">✖</button>` : ''}
    </li>`;
  }).join('');
  document.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => {
    if (b.dataset.armed) return hostCmd('remove', { id: b.dataset.rm });
    b.dataset.armed = '1'; b.textContent = 'Remover?'; setTimeout(() => { delete b.dataset.armed; b.textContent = '✖'; }, 3000);
  });

  // dinheiro
  if (App.prevCash) for (const p of s.players) {
    const before = App.prevCash[p.id];
    if (before !== undefined && before !== p.cash) {
      floatMoney(p.id, p.cash - before);
      const el = document.querySelector(`.tp-cash[data-id="${p.id}"]`);
      if (el) { el.classList.add(p.cash > before ? 'up' : 'down'); }
    }
  }
  if (App.prevCash && s.players.some(p => App.prevCash[p.id] !== undefined && App.prevCash[p.id] !== p.cash)) {
    const up = s.players.some(p => App.prevCash[p.id] !== undefined && p.cash > App.prevCash[p.id]);
    Sound.play(up ? 'gain' : 'loss');
  }

  $('#feed').innerHTML = feedHTML(s, 30);

  // negociação em andamento (modo Objetivos): faixa discreta; o desfecho aparece no log
  const tt = $('#tvtrade');
  if (hasTrade(s) && s.trade) {
    const t = s.trade;
    tt.className = 'tv-trade show';
    tt.innerHTML = `<b>🤝 ${tradeLine(s)}</b><small>${t.stage === 'offer' ? 'Oferta' : 'Contraproposta'}: ${termsText(t.terms)} · <span id="tv-trade-count"></span></small>`;
  } else { tt.className = 'tv-trade'; tt.innerHTML = ''; }

  // leilão no centro
  const au = $('#tvauction');
  if (s.phase === 'auction' && s.auction) {
    const sp = SPACES[s.auction.space];
    const top = s.auction.bidder && player(s.auction.bidder);
    au.className = 'tv-auction show';
    au.innerHTML = `<div class="ta-t">🔨 LEILÃO</div><div class="ta-p">${sp.emoji} ${esc(sp.name)} <small>tabela ${money(sp.price)}</small></div>
      <div class="ta-bid">${top ? `${money(s.auction.bid)} <small>${top.pawn} ${esc(top.name)}</small>` : 'Sem lances ainda'}</div><div class="ta-count" id="tv-auc-count"></div>`;
  } else { au.className = 'tv-auction'; au.innerHTML = ''; }

  // última carta
  const lc = $('#lastcard');
  if (s.lastCard && Date.now() - s.lastCard.t < 60000) lc.innerHTML = `<div class="lc deck-${s.lastCard.deck}"><b>${s.lastCard.deck === 'sorte' ? '🍀 Sorte' : '🌧️ Revés'}</b> ${esc(s.lastCard.text)} <small>${esc(s.lastCard.desc)}</small></div>`;
  else lc.innerHTML = '';

  // rodapé: link para reconectar e controles do host
  const i = App.info || {};
  const url = i.publicUrl || i.lanUrl;
  $('#foot').innerHTML = `${url ? `<div class="mini-qr">${(i.qrPublic || i.qrLan) ? `<img src="${i.qrPublic || i.qrLan}" alt="">` : ''}<div><small>Para voltar à partida</small><div class="u">${esc(url)}</div></div></div>` : ''}
    ${host && s.status === 'playing' ? `<div class="row">
      ${s.paused ? '<button class="btn primary" id="unpause">▶️ Continuar</button>' : '<button class="btn" id="pause">⏸️ Pausar</button>'}
      <button class="btn ghost" id="endgame">🛑 Encerrar partida</button></div>` : ''}`;
  const pz = $('#pause'); if (pz) pz.onclick = () => hostCmd('pause');
  const up = $('#unpause'); if (up) up.onclick = () => hostCmd('unpause');
  const eg = $('#endgame'); if (eg) eg.onclick = () => {
    if (eg.dataset.armed) return hostCmd('endGame');
    eg.dataset.armed = '1'; eg.textContent = 'Encerrar mesmo? Toque de novo'; setTimeout(() => { delete eg.dataset.armed; eg.textContent = '🛑 Encerrar partida'; }, 3000);
  };

  // pódio
  const ov = $('#tvover');
  if (s.status === 'over') {
    const r = s.results || [];
    ov.className = 'tvover show';
    ov.innerHTML = `<div class="panel podium big">
      <h2>🏆 Fim de jogo</h2>
      <div class="pod">${[1, 0, 2].map(k => r[k] ? `<div class="pd p${k + 1}"><div class="pd-e">${r[k].pawn}</div><div class="pd-n">${esc(r[k].name)}</div><div class="pd-w">${r[k].bankrupt ? 'faliu' : money(r[k].worth)}</div><div class="pd-b">${k + 1}º</div></div>` : '').join('')}</div>
      ${r.some(x => x.goal) ? `<ul class="tvgoals">${r.map(x => x.goal ? `<li class="${x.won ? 'won' : ''}"><span>${x.pawn} <b>${esc(x.name)}</b></span> <span>${x.won ? '✅' : '🎯'} ${esc(x.goal)}</span></li>` : '').join('')}</ul>` : ''}
      ${r.length > 3 ? `<ol start="4">${r.slice(3).map(x => `<li>${x.pawn} ${esc(x.name)} · ${x.bankrupt ? 'faliu' : money(x.worth)}</li>`).join('')}</ol>` : ''}
      ${host ? '<button class="btn primary big" id="again">🔁 Nova partida com os mesmos jogadores</button>' : ''}
    </div>`;
    const ag = $('#again'); if (ag) ag.onclick = () => hostCmd('newGame');
  } else { ov.className = 'tvover'; ov.innerHTML = ''; }
}

App.onFx.push(fx => {
  const s = App.state;
  if (fx.type === 'dice') {
    const m = MODES[(s && s.mode) || 'normal'];
    rollDiceInto($('#dice'), fx.d, Math.max(250, m.dice - 250));
  } else if (fx.type === 'card') showCard(fx);
  else if (fx.type === 'react') { pawnBubble(fx.id, fx.emoji); Sound.play('react'); }
  else if (fx.type === 'bid') Sound.play('bid');
  else if (fx.type === 'jail') Sound.play('jail');
  else if (fx.type === 'buy') Sound.play('buy');
  else if (fx.type === 'build') Sound.play('build');
  else if (fx.type === 'bankrupt') Sound.play('bankrupt');
  else if (fx.type === 'over') Sound.play('win');
});
