/* /jogar: controle de cada jogador (celular ou PC). */
"use strict";
const ME = { id: null, token: null };
let view = null; // 'join' | 'lobby' | 'game' | 'over'
let G = null; // elementos da tela de jogo
let tab = LS.get("bc_tab") || "props";
let pickPawn = null;

// No desktop o tabuleiro ocupa a tela toda, com o painel e o feed ao lado.
const DESKMQ = window.matchMedia("(min-width: 900px)");
const isDesk = () => DESKMQ.matches;
DESKMQ.addEventListener("change", () => {
  G = null;
  render();
});
App.onInfo.push(() => {
  if (view === "lobby") render();
});

const saved = SS.get("bc_me");
if (saved) {
  ME.id = saved.id;
  ME.token = saved.token;
}

// Reconexão: usa o id guardado nesta aba. Se o servidor reiniciou e a partida
// ainda não foi retomada, guarda o id e tenta de novo quando ele reaparecer.
let resuming = false;
function tryResume() {
  const sv = SS.get("bc_me");
  if (!sv || resuming) return;
  resuming = true;
  socket.emit("resume", { id: sv.id, token: sv.token }, (r) => {
    resuming = false;
    if (r && r.ok) {
      ME.id = sv.id;
      ME.token = sv.token;
    } else {
      ME.id = ME.token = null;
    }
    render();
  });
}
socket.on("connect", tryResume);

function me() {
  return ME.id ? player(ME.id) : null;
}

function setMe(id, token, name) {
  ME.id = id;
  ME.token = token;
  SS.set("bc_me", { id, token });
  LS.set("bc_last", { id, token, name });
}

// ---------- render principal ----------
App.onState.push((s, prev) => {
  if (ME.id && !me()) ME.id = null;
  const sv = SS.get("bc_me");
  if (
    !ME.id &&
    sv &&
    s.players.some((x) => x.id === sv.id && !x.connected && !x.removed)
  )
    tryResume();
  render(prev);
});

function render(prev) {
  const s = App.state;
  if (!s) return;
  const p = me();
  let want;
  if (!p) want = "join";
  else if (s.status === "lobby") want = "lobby";
  else if (s.status === "over") want = "over";
  else want = "game";
  if (want !== view) {
    view = want;
    G = null;
  }
  $("#app").classList.toggle("jgame", view === "game");
  if (view === "join") renderJoin(s);
  else if (view === "lobby") renderLobby(s, p);
  else if (view === "over") renderOver(s, p);
  else renderGame(s, p, prev);
}

// ---------- objetivo secreto (modo Objetivos) ----------
// O servidor manda o objetivo só para este celular (evento 'goal'). Sem barra de progresso.
App.onGoal.push(() => {
  // se o cartão do objetivo está aberto, atualiza o texto em vez de deixar o antigo na tela
  if ($("#modal .goalcard")) { if (App.goal) goalModal(); else $("#modal").className = "modal hidden"; }
  if (view === "game") renderGoal(App.state);
});
function goalModal() {
  if (!App.goal) return;
  modal(`<div class="goalcard"><div class="gc-h">🎯 Seu objetivo secreto</div>
    <p class="gc-t">${esc(App.goal.text)}</p>
    <p class="hint">Só você vê isto. Quem cumprir o próprio objetivo primeiro vence.</p></div>`);
}
function renderGoal(s) {
  const b = $("#goalbtn");
  if (!b) return;
  const show = !!(s && s.status === "playing" && MODES[s.mode].goals && App.goal);
  b.hidden = !show;
  if (!show) return;
  // abre sozinho uma vez por partida, quando o objetivo chega
  const key = ME.id + ":" + s.startedAt;
  if (SS.get("bc_goalseen") !== key) {
    SS.set("bc_goalseen", key);
    goalModal();
  }
}

// ---------- entrar ----------
function renderJoin(s) {
  const last = LS.get("bc_last");
  const lastP =
    last &&
    s.players.find((x) => x.id === last.id && !x.connected && !x.removed);
  const taken = new Set(s.players.map((x) => x.pawn));
  if (pickPawn && taken.has(pickPawn)) pickPawn = null;
  const inLobby = s.status === "lobby";
  const nameVal = ($("#nm") && $("#nm").value) || (last && last.name) || "";
  $("#app").innerHTML = `
    <div class="joinwrap">
      <div class="logo big">Banco <b>Cabeção</b><small>o Banco Imobiliário do Ceará</small></div>
      ${lastP ? `<button class="btn primary wide" id="back">↩️ Voltar como ${lastP.pawn} ${esc(lastP.name)}</button>` : ""}
      ${
        inLobby
          ? `
        <label class="lbl">Seu apelido</label>
        <input id="nm" maxlength="16" placeholder="Ex.: Felipe" value="${esc(nameVal)}" autocomplete="off">
        <label class="lbl">Escolha seu bicho</label>
        <div class="pawngrid">${PAWNS.map(
          (
            x,
          ) => `<button class="pawnbtn ${pickPawn === x.emoji ? "sel" : ""}" data-p="${x.emoji}" ${taken.has(x.emoji) ? "disabled" : ""}>
          <span>${x.emoji}</span><small>${taken.has(x.emoji) ? "ocupado" : x.name}</small></button>`,
        ).join("")}</div>
        <button class="btn primary wide" id="go">Entrar na sala</button>
        <p class="hint">${s.players.length}/6 na sala</p>`
          : `<div class="panel"><p><b>A partida já começou.</b></p><p>Só quem já estava jogando pode voltar. Se você caiu, abra o link no mesmo aparelho e navegador que usou antes.</p></div>`
      }
    </div>`;
  const back = $("#back");
  if (back)
    back.onclick = () => {
      socket.emit("resume", { id: last.id, token: last.token }, (r) => {
        if (r && r.ok) {
          setMe(last.id, last.token, last.name);
          render();
        } else toast("Não deu para voltar como esse jogador", "err");
      });
    };
  if (!inLobby) return;
  document.querySelectorAll(".pawnbtn").forEach(
    (b) =>
      (b.onclick = () => {
        pickPawn = b.dataset.p;
        renderJoin(App.state);
      }),
  );
  const go = () => {
    const name = $("#nm").value.trim();
    if (!name) return toast("Digite um apelido", "err");
    if (!pickPawn) return toast("Escolha seu bicho", "err");
    Sound.ensure();
    socket.emit("join", { name, pawn: pickPawn }, (r) => {
      if (r.error) return toast(r.error, "err");
      setMe(r.id, r.token, name);
      render();
    });
  };
  $("#go").onclick = go;
  $("#nm").onkeydown = (e) => {
    if (e.key === "Enter") go();
  };
}

// ---------- saguão ----------
function renderLobby(s, p) {
  const m = MODES[s.mode];
  const host = !!(App.info && App.info.isHost);
  $("#app").innerHTML = `
    <div class="joinwrap">
      <div class="logo">Banco <b>Cabeção</b></div>
      <div class="panel">
        <div class="you">${pawnTag(p)} <span>Você é <b>${esc(p.name)}</b></span></div>
        <div class="modeinfo">Modo <b>${m.label}</b>${s.duration ? ` · ${s.duration} min` : " · sem limite de tempo"}</div>
        <ul class="plist">${s.players.map((x) => `<li>${nameTag(x)}${x.id === p.id ? " <em>(você)</em>" : ""}${x.connected ? "" : ' <span class="off">desconectado</span>'}</li>`).join("")}</ul>
        ${
          host
            ? `<h3 class="lbl">Modo de jogo (você é o host)</h3>
          <div class="modes stack">${Object.entries(MODES)
            .map(
              ([
                k,
                v,
              ]) => `<div class="modecard ${s.mode === k ? "sel" : ""}" data-card="${k}">
            <div class="mc-t">${v.icon} ${v.label}</div>
            <div class="mc-d">${v.turn ? `${v.turn} s por jogada` : "Sem relógio por jogada"}</div>
            <div class="mc-b">${v.durations.map((d) => `<button class="chip ${s.mode === k && s.duration === d ? "on" : ""}" data-mode="${k}" data-dur="${d}">${d ? (d >= 60 ? d / 60 + "h" : d + " min") : "Sem limite"}</button>`).join("")}</div>
          </div>`,
            )
            .join("")}</div>
          <button class="btn primary wide big" id="start" ${s.players.length < 2 ? "disabled" : ""}>🚀 Começar partida</button>
          ${s.players.length < 2 ? '<p class="hint">Precisa de pelo menos 2 jogadores.</p>' : ""}`
            : '<p class="hint">Aguardando o host começar a partida…</p>'
        }
      </div>
      <button class="btn ghost wide" id="leave">Sair da sala</button>
    </div>`;
  document
    .querySelectorAll("[data-mode]")
    .forEach(
      (b) =>
        (b.onclick = () =>
          hostCmd("mode", {
            mode: b.dataset.mode,
            duration: Number(b.dataset.dur),
          })),
    );
  // Tocar em qualquer parte do card escolhe o modo (com a duração atual, se for o mesmo modo, ou a primeira).
  document.querySelectorAll("[data-card]").forEach(
    (c) =>
      (c.onclick = (e) => {
        if (e.target.closest("[data-mode]")) return;
        const k = c.dataset.card;
        hostCmd("mode", {
          mode: k,
          duration:
            App.state.mode === k ? App.state.duration : MODES[k].durations[0],
        });
      }),
  );
  const st = $("#start");
  if (st) st.onclick = () => hostCmd("start");
  $("#leave").onclick = () => {
    socket.emit("leaveLobby");
    SS.del("bc_me");
    ME.id = null;
    LS.del("bc_last");
    render();
  };
}

// ---------- fim ----------
function renderOver(s, p) {
  const r = s.results || [];
  $("#app").innerHTML = `
    <div class="joinwrap">
      <div class="logo">Banco <b>Cabeção</b></div>
      <div class="panel podium">
        <h2>🏆 Fim de jogo</h2>
        <ol>${r.map((x, k) => `<li class="${x.id === p.id ? "me" : ""}"><span class="medal">${["🥇", "🥈", "🥉"][k] || k + 1 + "º"}</span> ${x.pawn} <b>${esc(x.name)}</b> <span class="w">${x.bankrupt ? "faliu" : money(x.worth)}</span>${x.goal ? `<div class="rgoal${x.won ? " won" : ""}">${x.won ? "✅" : "🎯"} ${esc(x.goal)}</div>` : ""}</li>`).join("")}</ol>
        <p class="hint">O host pode abrir uma nova partida com os mesmos jogadores.</p>
      </div>
    </div>`;
}

// ---------- jogo ----------
function buildGame() {
  const desk = isDesk();
  $("#app").innerHTML = `
    <div class="jg-top">
      <header class="topbar">
        <div class="tb-me" id="tbme"></div>
        <div class="tb-cash" id="tbcash"></div>
        <div class="tb-clock" id="tbclock"></div>
        <button class="iconbtn" id="isobtn" title="Alternar 2D / 2.5D">🧊</button>
        <button class="iconbtn" id="mute"></button>
      </header>
      <button class="goalbtn" id="goalbtn" hidden>🎯 Meu objetivo</button>
      <section class="turnbar" id="turnbar"><div class="tt" id="turntext"></div><div class="bar"><i id="turnfill"></i></div></section>
      <section class="ticker" id="ticker"></section>
      <section class="actions" id="actions"></section>
    </div>
    <section class="boardwrap mini jg-board"><div id="board"></div></section>
    <div class="jg-bot">
      <p class="hint center-t">Toque numa casa para ver os detalhes</p>
      <section class="reactions" id="reactions">${REACTIONS.map((e) => `<button data-e="${e}">${e}</button>`).join("")}</section>
      <nav class="tabs" id="tabs">
        <button data-t="props">Minhas propriedades</button><button data-t="players">Jogadores</button><button data-t="feed">Eventos</button>
      </nav>
      <section id="tabc"></section>
    </div>
    <aside class="jg-feed"><h4>Eventos</h4><ul class="feed" id="sidefeed"></ul></aside>
    <div id="overlay"></div>`;
  G = {
    board: buildBoard($("#board"), {
      mini: !desk,
      iso: desk && isoAllowed(),
      onCell: (i) => modal(spaceCardHTML(i)),
    }),
  };
  G.board.center.innerHTML = `<div class="dice${desk ? " big" : ""}" id="dice"></div><div class="cstat" id="cstat"></div>`;
  $("#isobtn").onclick = () => {
    setIso(LS.get("bc_iso") === false);
    G = null;
    render();
  };
  $("#mute").onclick = () => {
    Sound.toggle();
    renderMute();
  };
  renderMute();
  $("#goalbtn").onclick = goalModal;
  document.querySelectorAll("#reactions button").forEach(
    (b) =>
      (b.onclick = () => {
        socket.emit("react", b.dataset.e);
        b.disabled = true;
        setTimeout(() => {
          b.disabled = false;
        }, 3000);
      }),
  );
  document.querySelectorAll("#tabs button").forEach(
    (b) =>
      (b.onclick = () => {
        tab = b.dataset.t;
        LS.set("bc_tab", tab);
        renderTab(App.state, me());
      }),
  );
  onTick(tickGame);
}
function renderMute() {
  const b = $("#mute");
  if (b) b.textContent = Sound.muted ? "🔇" : "🔊";
}

function tickGame(now) {
  const s = App.state;
  if (view !== "game" || !s) return;
  const clock = $("#tbclock");
  if (clock)
    clock.textContent = s.endsAt
      ? "⏱️ " + fmtClock(s.endsAt - now)
      : s.paused && s.pausedClock != null
        ? "⏸️ " + fmtClock(s.pausedClock)
        : "∞";
  const fill = $("#turnfill");
  if (fill) {
    const total =
      s.phase === "auction" ? 15000 : s.phase === "trade" ? 30000 : (MODES[s.mode].turn || 0) * 1000;
    if (s.deadline && total) {
      const left = s.deadline - now;
      fill.style.width = Math.max(0, Math.min(100, (left / total) * 100)) + "%";
      fill.parentElement.classList.toggle("low", left < 5000);
      fill.parentElement.style.visibility = "visible";
    } else fill.parentElement.style.visibility = "hidden";
  }
  const ac = $("#auc-count");
  if (ac && s.deadline) {
    const left = Math.max(0, s.deadline - now);
    ac.textContent = Math.ceil(left / 1000);
    const af = $("#auc-fill");
    if (af) af.style.width = left / 150 + "%";
    ac.classList.toggle("low", left < 5000);
  }
  const rc = $("#raise-count");
  if (rc) rc.textContent = s.deadline ? fmtClock(s.deadline - now) : "";
  const tc = $("#trade-count");
  if (tc) tc.textContent = s.deadline ? Math.ceil(Math.max(0, s.deadline - now) / 1000) + " s" : "";
}

function renderGame(s, p, prev) {
  if (!G) buildGame();
  const mine = s.turnId === p.id;
  $("#tbme").innerHTML = `${pawnTag(p)} <span>${esc(p.name)}</span>`;
  $("#tbcash").innerHTML = money(p.cash);
  // dinheiro: anima e toca som para o próprio jogador
  if (
    App.prevCash &&
    App.prevCash[p.id] !== undefined &&
    App.prevCash[p.id] !== p.cash
  ) {
    const diff = p.cash - App.prevCash[p.id];
    const el = $("#tbcash");
    el.classList.remove("up", "down");
    void el.offsetWidth;
    el.classList.add(diff > 0 ? "up" : "down");
    Sound.play(diff > 0 ? "gain" : "loss");
  }
  if (App.prevCash)
    for (const x of s.players) {
      const before = App.prevCash[x.id];
      if (before !== undefined && before !== x.cash)
        floatMoney(x.id, x.cash - before);
    }
  if (prev && prev.turnId !== s.turnId && mine) {
    Sound.play("myturn");
    if (navigator.vibrate) navigator.vibrate(120);
  }

  $("#turntext").innerHTML = phaseText(s);
  $("#cstat").innerHTML = s.paused ? "⏸️" : "";
  $("#ticker").innerHTML =
    `<ul>${feedHTML({ feed: s.feed.filter((e) => e.kind !== "react" && e.kind !== "muted") }, 3)}</ul>`;
  $("#sidefeed").innerHTML = feedHTML(s, 40);
  updateBoard(G.board, s);
  renderActions(s, p, mine);
  renderOverlay(s, p);
  renderTab(s, p);
  renderGoal(s);
  closeStaleTradeForm(s, p);
}

function canManage(s, p) {
  if (s.paused || p.bankrupt) return false;
  if (s.phase === "raise") return s.debt && s.debt.debtor === p.id;
  return s.turnId === p.id && ["roll", "buy", "end", "tax"].includes(s.phase);
}

function renderActions(s, p, mine) {
  const box = $("#actions");
  let h = "";
  if (p.bankrupt)
    h = `<div class="note">💀 Você faliu nesta partida. Pode continuar assistindo e reagindo.</div>`;
  else if (s.paused)
    h = `<div class="note">⏸️ Partida pausada pelo host.</div>`;
  else if (s.phase === "trade" && s.trade && hasTrade(s))
    h = `<div class="note">${tradeStatus(s, p)}</div>`;
  else if (!mine) {
    const c = curPlayer();
    h = `<div class="note">${c && !c.connected && !MODES[s.mode].turn ? `⏳ Esperando ${esc(c.name)} reconectar…` : "Aguarde sua vez."}</div>`;
  } else {
    switch (s.phase) {
      case "roll":
        if (p.inJail)
          h = `<div class="note">🚔 Você está preso no Bom Jardim (tentativa ${p.jailTurns + 1}/3)</div>
          <div class="row"><button class="btn" data-a="payJail" ${p.cash < 50 ? "disabled" : ""}>Pagar R$ 50</button>
          <button class="btn" data-a="useCard" ${p.jailCards.length ? "" : "disabled"}>Usar jeitinho (${p.jailCards.length})</button></div>
          <button class="btn primary wide" data-a="roll">🎲 Tentar tirar dupla</button>`;
        else {
          // Dupla: a vez continua em 'roll', então a oferta de construir também precisa aparecer aqui.
          const here = SPACES[p.pos];
          const why = here.type === "prop" ? buildWhyNot(s, p, here.i) : null;
          const canHere = why === "";
          const lv = s.props[here.i] ? s.props[here.i].level : 0;
          h = `${
            canHere
              ? `<div class="note">🏗️ Você caiu de novo em ${here.emoji} <b>${esc(here.name)}</b>: dá para construir aqui nesta vez!</div>
            <button class="btn primary wide" data-a="build" data-s="${here.i}">${lv === 4 ? "🏨 Construir hotel" : "🏠 Construir casa"} (${money(here.house)})</button>`
              : why
                ? `<div class="note">🏗️ Você caiu de novo em ${here.emoji} <b>${esc(here.name)}</b>, mas não dá para construir agora: ${esc(why)}</div>`
                : ""
          }
            ${tradeHTML(s, p)}
            <button class="btn ${canHere ? "" : "primary big"} wide" data-a="roll">🎲 ${s.extraRoll ? "Rolar de novo (dupla!)" : "Rolar os dados"}</button>`;
        }
        break;
      case "buy": {
        const sp = SPACES[s.pending.space];
        h = `<div class="buybox" style="--gc:${sp.group ? GROUPS[sp.group].color : "#0f3d3e"}"><span class="be">${sp.emoji}</span><div><b>${esc(sp.name)}</b><small>${sp.group ? GROUPS[sp.group].name : sp.type === "rail" ? "Transporte" : "Companhia"}</small></div><button class="iconbtn" id="buyinfo">ℹ️</button></div>
          <div class="row"><button class="btn primary" data-a="buy" ${p.cash < sp.price ? "disabled" : ""}>Comprar por ${money(sp.price)}</button>
          <button class="btn" data-a="decline">Recusar (vai a leilão)</button></div>
          ${p.cash < sp.price ? '<div class="note small">Sem dinheiro suficiente. Dá para hipotecar ou vender algo antes.</div>' : ""}`;
        break;
      }
      case "tax": {
        const pct = Math.round(p.worth * 0.1);
        h = `<div class="note">💸 Imposto de Renda: escolha como pagar</div>
          <div class="row"><button class="btn" data-a="tax" data-o="fixed">Pagar R$ 200</button><button class="btn" data-a="tax" data-o="percent">Pagar 10% (${money(pct)})</button></div>`;
        break;
      }
      case "end": {
        // Caiu de novo na própria propriedade? Oferece construir ali mesmo.
        const here = SPACES[p.pos];
        const why = here.type === "prop" ? buildWhyNot(s, p, here.i) : null;
        const canHere = why === "";
        const lv = s.props[here.i] ? s.props[here.i].level : 0;
        h = `${
          canHere
            ? `<div class="note">🏗️ Você caiu de novo em ${here.emoji} <b>${esc(here.name)}</b>: dá para construir aqui nesta vez!</div>
          <button class="btn primary wide" data-a="build" data-s="${here.i}">${lv === 4 ? "🏨 Construir hotel" : "🏠 Construir casa"} (${money(here.house)})</button>`
            : why
              ? `<div class="note">🏗️ Você caiu de novo em ${here.emoji} <b>${esc(here.name)}</b>, mas não dá para construir agora: ${esc(why)}</div>`
              : ""
        }
          ${tradeHTML(s, p)}
          <div class="note small">${canHere ? "Ou hipoteque e venda" : why ? "Para hipotecar ou vender" : "Para construir, caia de novo numa propriedade sua. Para hipotecar ou vender"}, use “Minhas propriedades” abaixo.</div>
          <button class="btn ${canHere ? "" : "primary"} wide" data-a="end">✓ Encerrar a vez</button>`;
        break;
      }
      case "moving":
        h = `<div class="note">…</div>`;
        break;
      case "auction":
        h = `<div class="note">🔨 Leilão em andamento</div>`;
        break;
      case "raise":
        h = `<div class="note">🆘 Levante dinheiro para pagar a dívida</div>`;
        break;
    }
  }
  box.innerHTML = h;
  box.querySelectorAll("[data-a]").forEach(
    (b) =>
      (b.onclick = () => {
        const a = b.dataset.a;
        if (a === "tax") act("tax", { option: b.dataset.o });
        else if (a === "build") act("build", { space: Number(b.dataset.s) });
        else if (a === "buyFixed") act("buyFixed", { space: Number(b.dataset.s) });
        else act(a);
        box.querySelectorAll("button").forEach((x) => {
          x.disabled = true;
        });
      }),
  );
  const bi = $("#buyinfo");
  if (bi) bi.onclick = () => modal(spaceCardHTML(s.pending.space));
  const ob = $("#offerbtn");
  if (ob) ob.onclick = () => offerForm(Number(ob.dataset.s));
}

// ---------- preço fixo e negociação (modo Objetivos) ----------
// Casa em que p acabou de pagar aluguel e ainda pode comprar ou ofertar (mesmas regras do servidor), ou null.
function tradeSpace(s, p) {
  if (!hasTrade(s) || s.paused || p.bankrupt || s.turnId !== p.id) return null;
  if (s.phase !== "roll" && s.phase !== "end") return null;
  const r = s.lastRent;
  if (!r || r.pid !== p.id || r.used || r.turn !== (s.turnCount || 0)) return null;
  const pr = s.props[r.space];
  if (!pr || !pr.owner || pr.owner === p.id || pr.mortgaged) return null;
  return r.space;
}

function tradeHTML(s, p) {
  const i = tradeSpace(s, p);
  if (i == null) return "";
  const sp = SPACES[i];
  const pr = s.props[i];
  const o = player(pr.owner);
  const price = salePrice(i, s);
  const canBuy = pr.forSale && p.cash >= price;
  return `<div class="note">🤝 Você pagou aluguel em ${sp.emoji} <b>${esc(sp.name)}</b>${o ? ` a ${esc(o.name)}` : ""}. Quer ficar com ela?</div>
    <div class="row">${canBuy ? `<button class="btn primary" data-a="buyFixed" data-s="${i}">🏷️ Comprar por ${money(price)}</button>` : ""}<button class="btn" id="offerbtn" data-s="${i}">🤝 Fazer oferta</button></div>
    ${pr.forSale && !canBuy ? `<div class="note small">Está à venda por ${money(price)}, mas falta dinheiro. Dá para fazer uma oferta.</div>` : ""}`;
}

// Quem responde a proposta agora: o dono na oferta, o comprador na contraproposta.
function tradeResponder(s) {
  const t = s.trade;
  return t ? (t.stage === "offer" ? t.owner : t.buyer) : null;
}

function tradeStatus(s, p) {
  const t = s.trade;
  const sp = SPACES[t.space];
  const who = player(tradeResponder(s));
  if (tradeResponder(s) === p.id) return `🤝 Responda a ${t.stage === "offer" ? "proposta" : "contraproposta"} por ${sp.emoji} <b>${esc(sp.name)}</b>`;
  if (t.buyer === p.id || t.owner === p.id)
    return `🤝 Esperando ${who ? esc(who.name) : "a outra pessoa"} responder ${t.stage === "offer" ? "a sua oferta" : "a sua contraproposta"} por ${sp.emoji} <b>${esc(sp.name)}</b>`;
  return `🤝 ${tradeLine(s)}`;
}

// Formulário de dinheiro e propriedade, usado na oferta (comprador) e na contraproposta (dono).
// o: { kind, space, fromId, min, title, intro, propLabel, sumLabel, send, action }
function termsForm(o) {
  const s = App.state;
  const from = player(o.fromId);
  if (!s || !from) return;
  const sp = SPACES[o.space];
  const props = OWNABLE.filter((j) => s.props[j].owner === from.id && !s.props[j].mortgaged && j !== o.space);
  modal(`<div class="tradeform" data-kind="${o.kind}">
    <div class="sh-title">${o.title}</div>
    <div class="buybox" style="--gc:${sp.group ? GROUPS[sp.group].color : "#0f3d3e"}"><span class="be">${sp.emoji}</span><div><b>${esc(sp.name)}</b><small>Preço original ${money(sp.price)}</small></div></div>
    <p>${o.intro}</p>
    <label class="flbl" for="tf-cash">Dinheiro (em reais)</label>
    <input id="tf-cash" type="number" inputmode="numeric" min="0" step="1" placeholder="0">
    <label class="flbl">${o.propLabel}</label>
    <div class="tf-props">
      <label class="tf-opt"><input type="radio" name="tf-prop" value="" checked> Nenhuma</label>
      ${props.map((j) => `<label class="tf-opt"><input type="radio" name="tf-prop" value="${j}"> ${SPACES[j].emoji} ${esc(SPACES[j].name)}<small>vale ${money(tradeValue(s, j))}</small></label>`).join("")}
    </div>
    <div class="note" id="tf-sum"></div>
    <button class="btn primary wide" id="tf-send" disabled>${o.send}</button>
  </div>`);
  const box = $("#modal .tradeform");
  const read = () => {
    const raw = $("#tf-cash").value.trim();
    const r = box.querySelector("input[name=tf-prop]:checked");
    return { cash: raw === "" ? 0 : Number(raw), prop: r && r.value !== "" ? Number(r.value) : null };
  };
  // Só bloqueia o que o servidor também recusaria; a palavra final é dele.
  const check = () => {
    const st = App.state;
    const f = player(o.fromId);
    const t = read();
    const okCash = Number.isInteger(t.cash) && t.cash >= 0;
    const total = (okCash ? t.cash : 0) + (t.prop == null ? 0 : tradeValue(st, t.prop));
    let why = "";
    if (!okCash) why = "Digite um valor em reais inteiros";
    else if (f && t.cash > f.cash) why = `${f.id === ME.id ? "Você tem" : esc(f.name) + " tem"} só ${money(f.cash)}`;
    else if (!t.cash && t.prop == null) why = "Escolha um valor, uma propriedade ou os dois";
    else if (o.min && total < o.min) why = `Valor mínimo: ${money(o.min)}`;
    $("#tf-sum").innerHTML = `${o.sumLabel}: <b>${money(total)}</b>${why ? `<br><small>${why}</small>` : ""}`;
    $("#tf-send").disabled = !!why;
    return why ? null : t;
  };
  box.addEventListener("input", check);
  box.addEventListener("change", check);
  check();
  $("#tf-send").onclick = () => {
    const t = check();
    if (!t) return;
    $("#tf-send").disabled = true;
    Sound.ensure();
    socket.emit("act", { ...o.action, cash: t.cash, prop: t.prop }, (r) => {
      if (r && r.error) check();
      else if ($("#modal .tradeform")) $("#modal").className = "modal hidden";
    });
  };
}

function offerForm(i) {
  const s = App.state;
  const sp = SPACES[i];
  const o = player(s.props[i].owner);
  termsForm({
    kind: "offer",
    space: i,
    fromId: ME.id,
    min: sp.price,
    title: "🤝 Fazer oferta",
    intro: `Ofereça dinheiro, uma propriedade sua ou os dois para ${o ? esc(o.name) : "o dono"}. Valor mínimo: <b>${money(sp.price)}</b> (o preço original). Uma propriedade vale o terreno mais as construções.`,
    propLabel: "Propriedade sua (opcional)",
    sumLabel: "Sua oferta vale",
    send: "Enviar oferta",
    action: { type: "offer", space: i },
  });
}

function counterForm() {
  const t = App.state.trade;
  if (!t) return;
  const b = player(t.buyer);
  termsForm({
    kind: "counter",
    space: t.space,
    fromId: t.buyer,
    min: 0,
    title: "🔁 Contraproposta",
    intro: `Peça dinheiro, uma propriedade de ${b ? esc(b.name) : "quem ofertou"} ou os dois. ${b ? esc(b.name) : "Quem ofertou"} só poderá aceitar ou recusar.`,
    propLabel: `Propriedade de ${b ? esc(b.name) : "quem ofertou"} (opcional)`,
    sumLabel: "Você pede o equivalente a",
    send: "Enviar contraproposta",
    action: { type: "tradeAnswer", answer: "counter" },
  });
}

function closeStaleTradeForm(s, p) {
  const f = $("#modal .tradeform");
  if (!f || $("#modal").classList.contains("hidden")) return;
  const t = s.trade;
  const ok = f.dataset.kind === "offer"
    ? tradeSpace(s, p) != null
    : !!(s.phase === "trade" && t && t.stage === "offer" && t.owner === p.id && !s.paused);
  if (!ok) $("#modal").className = "modal hidden";
}

// ---------- leilão e levantar dinheiro ----------
let lastOverlay = "";
function renderOverlay(s, p) {
  const box = $("#overlay");
  let h = "";
  if (s.phase === "auction" && s.auction) {
    const sp = SPACES[s.auction.space];
    const top = s.auction.bidder && player(s.auction.bidder);
    const min = Math.max(10, s.auction.bid + 10);
    const canBid = !p.bankrupt && !s.paused;
    const quick = [10, 50, 100]
      .map((k) => s.auction.bid + k)
      .map((v) => Math.max(v, min));
    h = `<div class="sheet auction">
      <div class="sh-title">🔨 Leilão · 15 segundos</div>
      <div class="buybox" style="--gc:${sp.group ? GROUPS[sp.group].color : "#0f3d3e"}"><span class="be">${sp.emoji}</span><div><b>${esc(sp.name)}</b><small>Preço de tabela ${money(sp.price)}</small></div></div>
      <div class="auc-mid"><div class="auc-bid">${top ? `${money(s.auction.bid)}<small>${top.pawn} ${esc(top.name)}${top.id === p.id ? " (você)" : ""}</small>` : "Sem lances<small>Lance mínimo R$ 10</small>"}</div>
      <div class="auc-count" id="auc-count"></div></div>
      <div class="bar big"><i id="auc-fill"></i></div>
      ${
        canBid
          ? `<div class="row">${quick.map((v) => `<button class="btn" data-bid="${v}" ${v > p.cash ? "disabled" : ""}>${money(v)}</button>`).join("")}</div>
      <div class="row"><input id="bidv" type="number" inputmode="numeric" min="${min}" step="10" placeholder="Outro valor"><button class="btn primary" id="bidgo">Dar lance</button></div>
      <div class="note small">Você tem ${money(p.cash)}</div>`
          : ""
      }
    </div>`;
  } else if (s.phase === "trade" && s.trade && hasTrade(s) && !s.paused && tradeResponder(s) === p.id) {
    const t = s.trade;
    const sp = SPACES[t.space];
    const offer = t.stage === "offer";
    const other = player(offer ? t.buyer : t.owner);
    const name = other ? esc(other.name) : "Alguém";
    h = `<div class="sheet trade">
      <div class="sh-title">🤝 ${offer ? "Proposta" : "Contraproposta"} <span id="trade-count"></span></div>
      <div class="buybox" style="--gc:${sp.group ? GROUPS[sp.group].color : "#0f3d3e"}"><span class="be">${sp.emoji}</span><div><b>${esc(sp.name)}</b><small>Preço original ${money(sp.price)}</small></div></div>
      <p class="tr-text">${offer ? `${name} oferece <b>${termsText(t.terms)}</b> por ${sp.emoji} ${esc(sp.name)}` : `${name} pede <b>${termsText(t.terms)}</b> por ${sp.emoji} ${esc(sp.name)}`}</p>
      ${t.terms.prop != null ? `<div class="note small">${SPACES[t.terms.prop].emoji} ${esc(SPACES[t.terms.prop].name)} vale ${money(tradeValue(s, t.terms.prop))} (terreno mais construções).</div>` : ""}
      <div class="row"><button class="btn primary" data-ans="accept">✓ Aceitar</button><button class="btn" data-ans="reject">✗ Recusar</button></div>
      ${offer ? '<button class="btn wide" id="tr-counter">🔁 Contraproposta</button>' : ""}
      <div class="note small">Se o tempo acabar, a proposta é recusada.</div>
    </div>`;
  } else if (s.phase === "raise" && s.debt && s.debt.debtor === p.id) {
    const d = s.debt;
    const falta = Math.max(0, d.amount - p.cash);
    const own = OWNABLE.filter((i) => s.props[i].owner === p.id);
    h = `<div class="sheet raise">
      <div class="sh-title">🆘 Levantar dinheiro <span id="raise-count"></span></div>
      <div class="raise-sum"><div>Dívida<b>${money(d.amount)}</b></div><div>Você tem<b>${money(p.cash)}</b></div><div class="falta">Falta<b>${money(falta)}</b></div></div>
      <div class="note small">Venda construções (metade do custo) ou propriedades (preço de compra) ao banco, ou hipoteque. A dívida é paga sozinha quando o dinheiro der.</div>
      <ul class="proplist">${own.map((i) => propRow(s, p, i, true)).join("") || '<li class="note">Você não tem mais nada para vender.</li>'}</ul>
      <button class="btn danger wide" id="bk">💀 Declarar falência</button>
    </div>`;
  }
  // só reescreve quando muda, para não perder o que foi digitado
  const key = h.replace(/id="bidv"[^>]*>/, "");
  if (key === lastOverlay) return;
  const typed = $("#bidv") && $("#bidv").value;
  lastOverlay = key;
  box.innerHTML = h;
  box.className = h ? "show" : "";
  if (typed && $("#bidv")) $("#bidv").value = typed;
  box
    .querySelectorAll("[data-bid]")
    .forEach(
      (b) => (b.onclick = () => act("bid", { amount: Number(b.dataset.bid) })),
    );
  const bg = $("#bidgo");
  if (bg)
    bg.onclick = () => {
      const v = Number($("#bidv").value);
      if (!v) return toast("Digite um valor", "err");
      act("bid", { amount: v });
      $("#bidv").value = "";
    };
  bindPropButtons(box);
  box.querySelectorAll("[data-ans]").forEach(
    (b) =>
      (b.onclick = () => {
        Sound.ensure();
        socket.emit("act", { type: "tradeAnswer", answer: b.dataset.ans }, (r) => {
          if (r && r.error)
            box.querySelectorAll("button").forEach((x) => {
              x.disabled = false;
            });
        });
        box.querySelectorAll("button").forEach((x) => {
          x.disabled = true;
        });
      }),
  );
  const trc = $("#tr-counter");
  if (trc) trc.onclick = counterForm;
  const bk = $("#bk");
  if (bk)
    bk.onclick = () => {
      if (confirmTwice(bk)) act("bankrupt");
    };
}

function confirmTwice(btn) {
  if (btn.dataset.armed) return true;
  btn.dataset.armed = "1";
  btn.textContent = "Toque de novo para confirmar";
  setTimeout(() => {
    delete btn.dataset.armed;
    btn.textContent = "💀 Declarar falência";
  }, 3000);
  return false;
}

// Por que não dá para construir em i agora? null: não caiu de novo aqui nesta vez;
// "": pode construir; texto: caiu de novo, mas outra regra impede (mesmas regras do servidor).
function buildWhyNot(s, p, i) {
  const sp = SPACES[i],
    pr = s.props[i];
  if (!pr || sp.type !== "prop" || pr.owner !== p.id) return null;
  const t = s.turnCount || 0;
  if (!(pr.landed === t && t > (pr.since || 0))) return null;
  if (pr.mortgaged) return "quite a hipoteca antes de construir";
  if (s.builtTurn === t) return "você já construiu nesta vez (uma por vez)";
  if (pr.level >= 5) return "já tem hotel aqui";
  const mine = groupSpaces(sp.group).filter(
    (j) => s.props[j].owner === p.id && !s.props[j].mortgaged,
  );
  if (MODES[s.mode].evenBuild && pr.level > Math.min(...mine.map((j) => s.props[j].level)))
    return "construa primeiro nas outras suas do grupo (de forma uniforme)";
  if (p.cash < sp.house) return `dinheiro insuficiente (precisa de ${money(sp.house)})`;
  if (pr.level === 4 ? s.hotels < 1 : s.houses < 1)
    return pr.level === 4 ? "acabaram os hotéis do banco" : "acabaram as casas do banco";
  return "";
}

// ---------- abas ----------
function propRow(s, p, i, raising) {
  const sp = SPACES[i];
  const pr = s.props[i];
  const manage = canManage(s, p);
  const grp = sp.type === "prop" ? groupSpaces(sp.group) : [i];
  const full =
    sp.type === "prop" && grp.every((j) => s.props[j].owner === p.id);
  const built = sp.type === "prop" && pr.level > 0;
  const lv = pr.level;
  const btns = [];
  // Construir: vale em qualquer propriedade sua. Grupo completo dá bônus no aluguel.
  let note = "";
  const mineG = grp.filter((j) => s.props[j].owner === p.id);
  const missing = grp.filter((j) => s.props[j].owner !== p.id);
  if (!raising && sp.type === "prop" && lv < 5) {
    const minLv = Math.min(
      ...mineG
        .filter((j) => !s.props[j].mortgaged)
        .map((j) => s.props[j].level),
    );
    const t = s.turnCount || 0;
    const landedNow =
      pr.landed === t && t > (pr.since || 0) && s.turnId === p.id;
    const blocked = pr.mortgaged
      ? "Quite a hipoteca para construir"
      : !landedNow
        ? "🎲 Para construir aqui, caia de novo nesta propriedade (numa vez depois da compra)"
        : s.builtTurn === (s.turnCount || 0)
          ? "Você já construiu nesta vez (uma por vez)"
          : MODES[s.mode].evenBuild && lv > minLv
            ? "Construa primeiro nas outras suas do grupo (de forma uniforme)"
            : p.cash < sp.house
              ? "Dinheiro insuficiente para construir"
              : !manage
                ? "Dá para construir na sua vez"
                : "";
    if (!pr.mortgaged)
      btns.push(
        `<button class="minibtn build" data-m="build" data-s="${i}" ${blocked ? "disabled" : ""}>+${lv === 4 ? "🏨" : "🏠"} Construir ${money(sp.house)}</button>`,
      );
    note = blocked;
  }
  if (sp.type === "prop" && missing.length && !raising) {
    const falta = `⭐ Grupo completo dá +50% de aluguel. Falta${missing.length > 1 ? "m" : ""}: ${missing
      .map((j) => {
        const o = s.props[j].owner && player(s.props[j].owner);
        return `${SPACES[j].name} (${o ? "de " + esc(o.name) : "sem dono"})`;
      })
      .join(", ")}`;
    note = note ? note + "<br>" + falta : falta;
  }
  if (lv > 0)
    btns.push(
      `<button class="minibtn" data-m="sellBuilding" data-s="${i}" ${!manage ? "disabled" : ""}>−${lv === 5 ? "🏨" : "🏠"} +${money(sp.house / 2)}</button>`,
    );
  if (!pr.mortgaged && !built)
    btns.push(
      `<button class="minibtn" data-m="mortgage" data-s="${i}" ${!manage ? "disabled" : ""}>Hipotecar +${money(sp.price / 2)}</button>`,
    );
  if (pr.mortgaged && !raising)
    btns.push(
      `<button class="minibtn" data-m="unmortgage" data-s="${i}" ${!manage ? "disabled" : ""}>Quitar ${money(Math.ceil((sp.price / 2) * 1.1))}</button>`,
    );
  if (!built)
    btns.push(
      `<button class="minibtn warn" data-m="sellProp" data-s="${i}" ${!manage ? "disabled" : ""}>Vender +${money(pr.mortgaged ? sp.price / 2 : sp.price)}</button>`,
    );
  if (hasTrade(s) && !raising && !pr.mortgaged && s.phase !== "moving")
    btns.push(
      `<button class="minibtn sale ${pr.forSale ? "on" : ""}" data-sale="${i}" data-on="${pr.forSale ? 1 : 0}" aria-pressed="${!!pr.forSale}">🏷️ ${pr.forSale ? "À venda por" : "Vender por"} ${money(salePrice(i, s))}</button>`,
    );
  const color = sp.group ? GROUPS[sp.group].color : "#7a6a55";
  return `<li class="prow ${pr.mortgaged ? "mort" : ""}" style="--gc:${color}">
    <div class="pr-top" data-info="${i}"><span class="pe">${sp.emoji}</span><b>${esc(sp.name)}</b>
      <span class="lv">${lv === 5 ? "🏨" : "🏠".repeat(lv)}${pr.mortgaged ? " <em>hipotecada</em>" : ""}${full && !lv ? ' <em class="ok">grupo completo</em>' : ""}</span></div>
    <div class="pr-btns">${btns.join("")}</div>${note ? `<div class="pr-note">${note}</div>` : ""}</li>`;
}

function bindPropButtons(root) {
  root
    .querySelectorAll("[data-m]")
    .forEach(
      (b) =>
        (b.onclick = () => act(b.dataset.m, { space: Number(b.dataset.s) })),
    );
  root
    .querySelectorAll("[data-sale]")
    .forEach(
      (b) =>
        (b.onclick = () =>
          act("setSale", { space: Number(b.dataset.sale), on: b.dataset.on !== "1" })),
    );
  root
    .querySelectorAll("[data-info]")
    .forEach(
      (b) => (b.onclick = () => modal(spaceCardHTML(Number(b.dataset.info)))),
    );
}

function renderTab(s, p) {
  const tb = isDesk() && tab === "feed" ? "props" : tab; // no desktop o feed fica na lateral
  document
    .querySelectorAll("#tabs button")
    .forEach((b) => b.classList.toggle("on", b.dataset.t === tb));
  const box = $("#tabc");
  if (!box) return;
  if (tb === "props") {
    const own = OWNABLE.filter((i) => s.props[i].owner === p.id);
    const manage = canManage(s, p) && s.phase !== "raise";
    box.innerHTML = own.length
      ? `${manage ? "" : '<p class="hint">Você pode construir, hipotecar e vender na sua vez.</p>'}
         <ul class="proplist">${own.map((i) => propRow(s, p, i, false)).join("")}</ul>
         <p class="hint">Banco: ${s.houses} casas e ${s.hotels} hotéis disponíveis${p.jailCards.length ? ` · Você tem ${p.jailCards.length} carta(s) do jeitinho` : ""}</p>`
      : '<p class="hint">Você ainda não tem propriedades.</p>';
    bindPropButtons(box);
  } else if (tb === "players") {
    const list = s.order.map((id) => player(id)).filter(Boolean);
    box.innerHTML = `<ul class="plist big">${list
      .map((x) => {
        const n = OWNABLE.filter((i) => s.props[i].owner === x.id).length;
        return `<li class="${x.bankrupt ? "dead" : ""} ${x.id === s.turnId ? "now" : ""}">${nameTag(x)}
        <span class="pl-r">${x.bankrupt ? "💀 faliu" : `${money(x.cash)} <small>· ${n} prop. · patrimônio ${money(x.worth)}</small>`}
        ${x.inJail ? "🚔" : ""}${!x.connected && !x.bankrupt ? " 📴" : ""}</span></li>`;
      })
      .join("")}</ul>`;
  } else {
    box.innerHTML = `<ul class="feed">${feedHTML(s, 40)}</ul>`;
  }
}

// ---------- efeitos ----------
App.onFx.push((fx) => {
  const s = App.state;
  if (fx.type === "dice") {
    const m = MODES[(s && s.mode) || "normal"];
    rollDiceInto($("#dice"), fx.d, Math.max(250, m.dice - 250));
  } else if (fx.type === "card") showCard(fx);
  else if (fx.type === "react") {
    pawnBubble(fx.id, fx.emoji);
    Sound.play("react");
  } else if (fx.type === "bid") {
    if (fx.id !== ME.id) Sound.play("bid");
  } else if (fx.type === "jail" && fx.id === ME.id) Sound.play("jail");
  else if (fx.type === "buy" && fx.id === ME.id) Sound.play("buy");
  else if (fx.type === "build" && fx.id === ME.id) Sound.play("build");
  else if (fx.type === "bankrupt") Sound.play("bankrupt");
  else if (fx.type === "over") Sound.play("win");
});
