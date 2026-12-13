'use strict';
// Motor de regras do Banco Cabeção. O servidor é a fonte da verdade:
// guarda o estado, controla temporizadores e aplica todas as regras.
const fs = require('fs');
const crypto = require('crypto');
const B = require('../public/shared/board');
const CARDS = require('./cards');
const GOALS = require('./goals');

const { MODES, PAWNS, money } = B;
const boardOf = mode => B.boardFor(MODES[mode].board);

const START_CASH = 1500;
const GO_SALARY = 200;
// Regra da casa: dá para construir sem o grupo completo; quem tem o grupo todo
// ganha este bônus no aluguel de todas as propriedades do grupo (com ou sem construção).
const GROUP_BONUS = 1.5;
const JAIL_FINE = 50;
const AUCTION_SECS = 15;
const TRADE_SECS = 30;     // prazo para responder uma proposta de negociação
const AWAY_SECS = 3;       // jogador desconectado nos modos com tempo: joga no automático rápido
const MAX_PLAYERS = 6;
const MIN_PLAYERS = 2;
const REACT_COOLDOWN = 3000;

const die = () => crypto.randomInt(1, 7);
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// 'A e B'; 'A, B e C'
const joinNames = a => a.length > 1 ? a.slice(0, -1).join(', ') + ' e ' + a[a.length - 1] : a.join('');

class Game {
  constructor({ onChange, onFx, savePath } = {}) {
    this.onChange = onChange || (() => {});
    this.onFx = onFx || (() => {});
    this.savePath = savePath || null;
    this.timer = null; this.clock = null; this.moveTimer = null; this.saveTimer = null;
    this.lastReact = {};
    this.s = this.freshState([], 'normal', 60);
    this.saved = this.readSave();
  }

  // ---------- estado ----------
  freshState(players, mode, duration) {
    const { props, decks } = this.layout(mode);
    return {
      status: 'lobby', mode, duration, players, order: [], turn: 0,
      phase: null, deadline: null, endsAt: null, paused: false, pausedClock: null, pausedPhase: null,
      dice: null, extraRoll: false, cardUtil: false,
      pending: null, auction: null, debt: null, lastRent: null, trade: null,
      houses: 32, hotels: 12, props, turnCount: 0, builtTurn: -1,
      decks, goals: {},
      feed: [], lastCard: null, results: null, startedAt: null, seq: 0,
    };
  }

  // Propriedades e baralhos de um modo: dependem do tabuleiro dele.
  // Os baralhos guardam índices da lista completa de cartas (ver deckIndexes em cards.js).
  layout(mode) {
    const board = boardOf(mode);
    const props = {};
    for (const i of board.OWNABLE) props[i] = { owner: null, level: 0, mortgaged: false, since: 0, landed: -1 };
    const decks = { sorte: shuffle(CARDS.deckIndexes(board, 'sorte')), reves: shuffle(CARDS.deckIndexes(board, 'reves')) };
    return { props, decks };
  }

  newPlayer(name, pawn) {
    return {
      id: crypto.randomUUID(), token: crypto.randomBytes(12).toString('hex'),
      name, pawn, cash: START_CASH, pos: 0, inJail: false, jailTurns: 0, jailCards: [],
      doubles: 0, bankrupt: false, bankruptAt: null, removed: false, connected: true,
    };
  }

  resetPlayer(p) {
    Object.assign(p, { cash: START_CASH, pos: 0, inJail: false, jailTurns: 0, jailCards: [], doubles: 0, bankrupt: false, bankruptAt: null });
  }

  player(id) { return this.s.players.find(p => p.id === id); }
  cur() { return this.player(this.s.order[this.s.turn]); }
  active() { return this.s.players.filter(p => !p.bankrupt && !p.removed && this.s.order.includes(p.id)); }
  mode() { return MODES[this.s.mode]; }
  get board() { return boardOf(this.s.mode); }

  log(text, kind = 'info') {
    this.s.feed.push({ t: Date.now(), text, kind });
    if (this.s.feed.length > 80) this.s.feed.splice(0, this.s.feed.length - 80);
  }

  changed() {
    if (this.s.status === 'playing') {
      this.checkGoals();
      if (this.s.status !== 'playing') return; // finish() já fez o changed()
    }
    this.s.seq++; this.onChange(); this.scheduleSave();
  }

  // Objetivos são secretos: nunca saem no estado público (no fim o texto vai em results).
  publicState() {
    const s = this.s;
    return {
      ...s,
      decks: undefined,
      goals: undefined,
      players: s.players.map(({ token, ...p }) => ({ ...p, worth: this.netWorth(p) })),
      turnId: s.status === 'playing' ? s.order[s.turn] : null,
      now: Date.now(),
      saved: this.saved ? { savedAt: this.saved.savedAt, players: this.saved.state.players.map(p => p.pawn + ' ' + p.name), mode: this.saved.state.mode } : null,
    };
  }

  netWorth(p) {
    let v = p.cash;
    for (const i of this.board.OWNABLE) {
      const pr = this.s.props[i];
      if (pr.owner !== p.id) continue;
      const sp = this.board.SPACES[i];
      v += pr.mortgaged ? sp.price / 2 : sp.price;
      if (pr.level) v += sp.house * pr.level;
    }
    return v;
  }

  owned(p) { return this.board.OWNABLE.filter(i => this.s.props[i].owner === p.id); }

  // ---------- temporizadores ----------
  actor() {
    const s = this.s;
    if (s.phase === 'raise' && s.debt) return this.player(s.debt.debtor);
    if (s.phase === 'auction') return null;
    if (s.phase === 'trade' && s.trade) return this.player(s.trade.stage === 'offer' ? s.trade.owner : s.trade.buyer);
    return this.cur();
  }

  // Prazo da resposta na negociação: vale mesmo nos modos sem relógio de turno.
  tradeSecs() {
    const a = this.actor();
    return a && !a.connected ? AWAY_SECS : TRADE_SECS;
  }

  turnSecs() {
    const m = this.mode();
    if (!m.turn) return null;
    const a = this.actor();
    if (a && !a.connected) return AWAY_SECS;
    return m.turn;
  }

  setPhase(phase, secs) {
    const s = this.s;
    s.phase = phase;
    clearTimeout(this.timer); this.timer = null; s.deadline = null;
    clearTimeout(this.moveTimer); this.moveTimer = null;
    if (secs === undefined) secs = this.turnSecs();
    if (secs) {
      if (s.paused) { s.pausedPhase = secs * 1000; }
      else { s.deadline = Date.now() + secs * 1000; this.timer = setTimeout(() => this.onTimeout(), secs * 1000 + 60); }
    } else if (s.paused) s.pausedPhase = null;
    this.changed();
  }

  wait(ms, fn) {
    const s = this.s;
    s.phase = 'moving';
    clearTimeout(this.timer); this.timer = null; s.deadline = null;
    clearTimeout(this.moveTimer);
    this.moveTimer = setTimeout(() => { this.moveTimer = null; if (s === this.s && s.status === 'playing') fn(); }, ms);
    this.changed();
  }

  startClock() {
    clearTimeout(this.clock); this.clock = null;
    const s = this.s;
    if (s.endsAt && !s.paused) this.clock = setTimeout(() => this.finish('⏰ O tempo acabou!'), Math.max(0, s.endsAt - Date.now()));
  }

  clearTimers() {
    clearTimeout(this.timer); clearTimeout(this.clock); clearTimeout(this.moveTimer);
    this.timer = this.clock = this.moveTimer = null;
  }

  onTimeout() {
    const s = this.s;
    this.timer = null;
    if (s.status !== 'playing' || s.paused) return;
    const p = this.cur();
    switch (s.phase) {
      case 'roll': return this.doRoll(p, true);
      case 'buy': return this.decline(p, true);
      case 'tax': {
        const pct = Math.round(this.netWorth(p) * 0.1);
        return this.payTax(p, pct < 200 ? 'percent' : 'fixed', true);
      }
      case 'end': this.log(`⏱️ Tempo esgotado: a vez de ${p.name} terminou`, 'muted'); return this.nextTurn();
      case 'auction': return this.closeAuction();
      case 'raise': return this.autoRaise();
      case 'trade': return this.endTrade('timeout');
    }
  }

  // ---------- saguão ----------
  join(name, pawn) {
    const s = this.s;
    name = String(name || '').trim().slice(0, 16);
    if (s.status !== 'lobby') return { error: 'A partida já começou. Só quem já estava pode voltar.' };
    if (!name) return { error: 'Digite um apelido' };
    if (!PAWNS.some(x => x.emoji === pawn)) return { error: 'Escolha um peão' };
    if (s.players.length >= MAX_PLAYERS) return { error: 'A sala está cheia (máximo 6)' };
    if (s.players.some(p => p.pawn === pawn)) return { error: 'Esse peão já foi escolhido' };
    if (s.players.some(p => p.name.toLowerCase() === name.toLowerCase())) return { error: 'Já tem alguém com esse apelido' };
    const p = this.newPlayer(name, pawn);
    s.players.push(p);
    this.log(`${pawn} ${name} entrou na sala`);
    this.changed();
    return { player: p };
  }

  auth(id, token) {
    const p = this.player(id);
    return p && p.token === token && !p.removed ? p : null;
  }

  setConnected(id, v) {
    const p = this.player(id);
    if (!p || p.connected === v) return;
    p.connected = v;
    const s = this.s;
    if (s.status === 'playing' && !p.bankrupt) {
      this.log(v ? `🔌 ${p.pawn} ${p.name} voltou` : `📴 ${p.pawn} ${p.name} desconectou`, 'muted');
      // Nos modos com tempo, quem está ausente é jogado no automático.
      if (!v && this.mode().turn && this.actor() === p && s.phase !== 'moving' && !s.paused &&
          s.deadline && s.deadline - Date.now() > AWAY_SECS * 1000) {
        return this.setPhase(s.phase, AWAY_SECS);
      }
    }
    this.changed();
  }

  react(id, emoji) {
    const p = this.player(id);
    if (!p || !B.REACTIONS.includes(emoji)) return false;
    const now = Date.now();
    if (now - (this.lastReact[id] || 0) < REACT_COOLDOWN) return false;
    this.lastReact[id] = now;
    this.onFx({ type: 'react', id, emoji });
    this.log(`${p.pawn} ${p.name} reagiu ${emoji}`, 'react');
    this.changed();
    return true;
  }

  // ---------- comandos do host ----------
  host(cmd) {
    const s = this.s;
    switch (cmd && cmd.type) {
      case 'mode': {
        if (s.status !== 'lobby') return 'Só dá para mudar o modo no saguão';
        if (!Object.hasOwn(MODES, cmd.mode)) return 'Modo inválido';
        const m = MODES[cmd.mode];
        s.mode = cmd.mode;
        Object.assign(s, this.layout(cmd.mode));
        s.duration = m.durations.includes(Number(cmd.duration)) ? Number(cmd.duration) : m.durations[0];
        this.changed(); return null;
      }
      case 'start': return this.start();
      case 'remove': return this.removePlayer(cmd.id);
      case 'resume': return this.resume();
      case 'discardSave': this.deleteSave(); this.saved = null; this.changed(); return null;
      case 'pause': return this.pause();
      case 'unpause': return this.unpause();
      case 'endGame':
        if (s.status !== 'playing') return 'Não há partida em andamento';
        this.finish('🛑 Partida encerrada pelo host'); return null;
      case 'newGame': {
        if (s.status === 'playing') return 'Encerre a partida atual primeiro';
        this.clearTimers();
        const players = s.players.filter(p => !p.removed);
        players.forEach(p => this.resetPlayer(p));
        this.s = this.freshState(players, s.mode, s.duration);
        this.log('Nova sala aberta com os mesmos jogadores');
        this.changed(); return null;
      }
    }
    return 'Comando desconhecido';
  }

  start() {
    const s = this.s;
    if (s.status !== 'lobby') return 'A partida já começou';
    const players = s.players.filter(p => !p.removed);
    if (players.length < MIN_PLAYERS) return 'Precisa de pelo menos 2 jogadores';
    this.saved = null; this.deleteSave();

    // Ordem de jogo: cada um rola os dados; maior começa; empate rola de novo.
    const entries = players.map(p => { const a = die(), b = die(); this.log(`🎲 ${p.pawn} ${p.name} tirou ${a}+${b} = ${a + b}`, 'muted'); return { p, keys: [a + b] }; });
    for (let round = 0; round < 20; round++) {
      const groups = {};
      for (const e of entries) (groups[e.keys.join(',')] ||= []).push(e);
      const ties = Object.values(groups).filter(g => g.length > 1);
      if (!ties.length) break;
      for (const g of ties) for (const e of g) { const r = die() + die(); e.keys.push(r); this.log(`🎲 Desempate: ${e.p.name} tirou ${r}`, 'muted'); }
    }
    entries.sort((x, y) => { for (let i = 0; i < Math.max(x.keys.length, y.keys.length); i++) { const d = (y.keys[i] || 0) - (x.keys[i] || 0); if (d) return d; } return 0; });

    players.forEach(p => this.resetPlayer(p));
    s.players = players;
    s.order = entries.map(e => e.p.id);
    s.status = 'playing';
    s.startedAt = Date.now();
    s.endsAt = s.duration ? Date.now() + s.duration * 60000 : null;
    s.turn = 0;
    const m = this.mode();
    s.goals = m.goals ? GOALS.drawGoals(this.board, s.order) : {};
    this.log(`🚀 Partida começou! Modo ${m.label}${s.duration ? ` (${s.duration} min)` : ''}. Ordem: ${entries.map(e => e.p.pawn + ' ' + e.p.name).join(', ')}`, 'big');
    this.startClock();
    this.beginTurn();
    return null;
  }

  removePlayer(id) {
    const s = this.s;
    const p = this.player(id);
    if (!p) return 'Jogador não encontrado';
    if (s.status === 'lobby' || s.status === 'over') {
      s.players = s.players.filter(x => x !== p);
      this.log(`${p.pawn} ${p.name} foi removido da sala`, 'muted');
      this.changed(); return null;
    }
    if (p.bankrupt) { p.removed = true; this.changed(); return null; }
    p.removed = true;
    if (s.auction && s.auction.bidder === p.id) { s.auction.bid = 0; s.auction.bidder = null; }
    this.log(`🚪 ${p.pawn} ${p.name} foi removido pelo host`, 'muted');
    // Se estava devendo, o que tem em mãos vai para o credor; senão, volta ao banco.
    this.bankrupt(p, s.debt && s.debt.debtor === p.id ? undefined : 'bank');
    return null;
  }

  pause() {
    const s = this.s;
    if (s.status !== 'playing' || s.paused) return 'Nada para pausar';
    s.paused = true;
    s.pausedClock = s.endsAt ? Math.max(0, s.endsAt - Date.now()) : null;
    s.pausedPhase = s.deadline ? Math.max(0, s.deadline - Date.now()) : null;
    clearTimeout(this.timer); clearTimeout(this.clock); this.timer = this.clock = null;
    s.deadline = null;
    this.log('⏸️ Partida pausada pelo host', 'muted');
    this.changed(); return null;
  }

  unpause() {
    const s = this.s;
    if (s.status !== 'playing' || !s.paused) return 'A partida não está pausada';
    s.paused = false;
    if (s.pausedClock != null) s.endsAt = Date.now() + s.pausedClock;
    this.startClock();
    this.log('▶️ Partida retomada', 'muted');
    if (s.phase === 'moving' && !this.moveTimer) { this.resolveLanding(this.cur()); return null; }
    if (s.phase !== 'moving') {
      // Ninguém perde a vez por causa da pausa: o relógio do turno recomeça cheio.
      s.pausedPhase = null;
      this.setPhase(s.phase, s.phase === 'auction' ? AUCTION_SECS : s.phase === 'trade' ? this.tradeSecs() : this.turnSecs());
      return null;
    }
    this.changed(); return null;
  }

  // ---------- turno ----------
  beginTurn() {
    const s = this.s;
    const p = this.cur();
    p.doubles = 0;
    s.extraRoll = false;
    s.cardUtil = false;
    s.pending = null;
    s.lastRent = null;
    s.trade = null;
    this.setPhase('roll');
  }

  nextTurn() {
    const s = this.s;
    if (s.status !== 'playing') return;
    if (this.checkOver()) return;
    s.turnCount = (s.turnCount || 0) + 1;
    s.extraRoll = false;
    const n = s.order.length;
    let i = s.turn;
    for (let k = 0; k < n; k++) {
      i = (i + 1) % n;
      const p = this.player(s.order[i]);
      if (p && !p.bankrupt && !p.removed) { s.turn = i; return this.beginTurn(); }
    }
  }

  checkOver() {
    const act = this.active();
    if (act.length <= 1) {
      const last = act[0];
      const goal = last && this.mode().goals && (this.s.goals || {})[last.id];
      const met = !!goal && GOALS.isMet(goal, { board: this.board, props: this.s.props, id: last.id, cash: last.cash, worth: this.netWorth(last) });
      this.finish(last ? `🏆 ${last.pawn} ${last.name} é o último de pé!` : 'Fim de jogo', met ? [last.id] : null);
      return true;
    }
    return false;
  }

  post() {
    const s = this.s;
    if (s.status !== 'playing') return;
    const p = this.cur();
    s.cardUtil = false;
    s.pending = null;
    if (!p || p.bankrupt) return this.nextTurn();
    if (s.extraRoll && !p.inJail) {
      this.log(`🎲 ${p.name} tirou dupla e joga de novo`, 'muted');
      return this.setPhase('roll');
    }
    s.extraRoll = false;
    this.setPhase('end');
  }

  // ---------- ações dos jogadores ----------
  canManage(p) {
    const s = this.s;
    if (s.status !== 'playing' || s.paused) return false;
    if (s.phase === 'raise') return s.debt && s.debt.debtor === p.id;
    return ['roll', 'buy', 'end', 'tax'].includes(s.phase) && this.cur() === p;
  }

  action(pid, a) {
    const s = this.s;
    const p = this.player(pid);
    if (!p || p.removed) return 'Você não está nesta partida';
    if (s.status !== 'playing') return 'A partida não está em andamento';
    if (p.bankrupt) return 'Você já faliu nesta partida';
    if (s.paused) return 'A partida está pausada';
    const mine = this.cur() === p;
    a = a || {};
    switch (a.type) {
      case 'roll':
        if (!mine || s.phase !== 'roll') return 'Não é hora de rolar';
        return this.doRoll(p), null;
      case 'payJail':
        if (!mine || s.phase !== 'roll' || !p.inJail) return 'Você não está preso';
        if (p.cash < JAIL_FINE) return 'Dinheiro insuficiente';
        p.cash -= JAIL_FINE; p.inJail = false; p.jailTurns = 0;
        this.log(`🔓 ${p.name} pagou ${money(JAIL_FINE)} e saiu da prisão`);
        this.onFx({ type: 'free', id: p.id });
        return this.changed(), null;
      case 'useCard': {
        if (!mine || s.phase !== 'roll' || !p.inJail) return 'Você não está preso';
        const c = p.jailCards.shift();
        if (!c) return 'Você não tem carta de saída livre';
        s.decks[c.deck].push(c.idx);
        p.inJail = false; p.jailTurns = 0;
        this.log(`🔓 ${p.name} usou o jeitinho e saiu da prisão`);
        this.onFx({ type: 'free', id: p.id });
        return this.changed(), null;
      }
      case 'buy':
        if (!mine || s.phase !== 'buy') return 'Não há o que comprar';
        return this.buy(p);
      case 'decline':
        if (!mine || s.phase !== 'buy') return 'Não há o que recusar';
        return this.decline(p), null;
      case 'tax':
        if (!mine || s.phase !== 'tax') return 'Não há imposto a pagar';
        return this.payTax(p, a.option === 'percent' ? 'percent' : 'fixed'), null;
      case 'end':
        if (!mine || s.phase !== 'end') return 'Não dá para encerrar agora';
        return this.nextTurn(), null;
      case 'bid':
        return this.bid(p, a.amount);
      case 'build': case 'sellBuilding': case 'mortgage': case 'unmortgage': case 'sellProp': {
        if (!this.canManage(p)) return 'Você só pode mexer nas propriedades na sua vez';
        const err = this.manage(p, a.type, Number(a.space));
        if (err) return err;
        if (s.phase === 'raise') this.checkDebt(); else this.changed();
        return null;
      }
      case 'setSale': {
        if (!this.mode().trade) return 'Este modo não tem preço fixo';
        const i = Number(a.space);
        const pr = s.props[i];
        if (!pr || pr.owner !== p.id) return 'Essa propriedade não é sua';
        if (pr.mortgaged) return 'Propriedade hipotecada não pode ficar à venda';
        if (s.phase === 'moving') return 'Espere o peão parar';
        pr.forSale = a.on === true;
        return this.changed(), null;
      }
      case 'buyFixed':
        return this.buyFixed(p, Number(a.space));
      case 'offer':
        return this.offer(p, a);
      case 'tradeAnswer':
        return this.tradeAnswer(p, a);
      case 'bankrupt':
        if (s.phase !== 'raise' || !s.debt || s.debt.debtor !== p.id) return 'Você não está devendo';
        return this.bankrupt(p), null;
    }
    return 'Ação desconhecida';
  }

  doRoll(p, auto) {
    const s = this.s;
    const m = this.mode();
    s.lastRent = null;
    const d1 = die(), d2 = die(), dbl = d1 === d2, total = d1 + d2;
    s.dice = [d1, d2];
    this.onFx({ type: 'dice', id: p.id, d: [d1, d2] });
    const who = `${p.pawn} ${p.name}`;
    if (auto) this.log(`⏱️ Tempo esgotado: o jogo rolou os dados por ${p.name}`, 'muted');

    if (p.inJail) {
      if (dbl) {
        p.inJail = false; p.jailTurns = 0; s.extraRoll = false;
        this.log(`🔓 ${who} tirou ${d1}+${d2}, dupla! Saiu da prisão`);
        return this.move(p, total, true);
      }
      p.jailTurns++;
      if (p.jailTurns >= 3) {
        this.log(`${who} tirou ${d1}+${d2}. Terceira tentativa: paga ${money(JAIL_FINE)} e sai`);
        s.extraRoll = false;
        return this.charge(p, 'bank', JAIL_FINE, { type: 'jailMove', steps: total }, `🔓 ${p.name} pagou a fiança de ${money(JAIL_FINE)}`);
      }
      this.log(`${who} tirou ${d1}+${d2} e continua preso (${p.jailTurns}/3)`);
      return this.wait(m.dice + m.pad, () => this.setPhase('end'));
    }

    if (dbl) {
      p.doubles++;
      if (p.doubles >= 3) {
        this.log(`🚔 ${who} tirou a terceira dupla seguida e foi preso!`);
        return this.wait(m.dice + m.pad, () => { this.goToJail(p); this.post(); });
      }
      s.extraRoll = true;
    } else s.extraRoll = false;
    this.log(`🎲 ${who} tirou ${d1}+${d2}${dbl ? ', dupla!' : ''}`, 'muted');
    this.move(p, total, true);
  }

  move(p, steps, withDice) {
    const m = this.mode();
    const from = p.pos;
    const size = this.board.size;
    const to = (from + steps) % size;
    if (from + steps >= size) { p.cash += GO_SALARY; this.log(`🏁 ${p.name} passou pelo Início e recebeu ${money(GO_SALARY)}`, 'good'); }
    p.pos = to;
    this.onFx({ type: 'move', id: p.id, from, to, how: 'step' });
    this.wait((withDice ? m.dice : 0) + steps * m.step + m.pad, () => this.resolveLanding(p));
  }

  moveTo(p, target) {
    const size = this.board.size;
    let steps = (target - p.pos + size) % size;
    if (steps === 0) steps = size;
    this.move(p, steps, false);
  }

  moveBack(p, n) {
    const m = this.mode();
    const from = p.pos;
    p.pos = (from - n + this.board.size) % this.board.size;
    this.onFx({ type: 'move', id: p.id, from, to: p.pos, how: 'back' });
    this.wait(n * m.step + m.pad, () => this.resolveLanding(p));
  }

  goToJail(p) {
    const s = this.s;
    const from = p.pos;
    p.pos = this.board.jail; p.inJail = true; p.jailTurns = 0; p.doubles = 0;
    s.extraRoll = false;
    this.onFx({ type: 'move', id: p.id, from, to: this.board.jail, how: 'jump' });
    this.onFx({ type: 'jail', id: p.id });
    this.log(`🚔 ${p.pawn} ${p.name} foi preso dentro de uma comunidade no Bom Jardim!`, 'bad');
  }

  resolveLanding(p) {
    const s = this.s;
    if (s.status !== 'playing') return;
    const sp = this.board.SPACES[p.pos];
    switch (sp.type) {
      case 'prop': case 'rail': case 'util': {
        const pr = s.props[sp.i];
        if (!pr.owner) { s.pending = { space: sp.i }; return this.setPhase('buy'); }
        if (pr.owner === p.id) {
          // Regra: só dá para construir quando o dono cai de novo na própria propriedade,
          // numa vez depois da compra. A chance vale só até o fim desta vez.
          if (sp.type === 'prop') {
            pr.landed = s.turnCount || 0;
            if (this.canBuildHere(p, sp.i)) {
              const why = this.buildBlock(p, sp.i);
              if (why) this.log(`🏗️ ${p.name} caiu de novo em ${sp.emoji} ${sp.name}, mas não dá para construir agora: ${why}`, 'muted');
              else this.log(`🏗️ ${p.name} caiu de novo em ${sp.emoji} ${sp.name} e pode construir aqui nesta vez`, 'good');
            }
          }
          return this.post();
        }
        const owner = this.player(pr.owner);
        if (pr.mortgaged) { this.log(`${p.name} caiu em ${sp.name}, que está hipotecada: sem aluguel`, 'muted'); return this.post(); }
        const rent = this.rentFor(sp);
        if (this.mode().trade) s.lastRent = { pid: p.id, space: sp.i, turn: s.turnCount || 0, used: false };
        return this.charge(p, owner.id, rent, { type: 'post' },
          `${sp.emoji} ${p.pawn} ${p.name} caiu em ${sp.name} e pagou ${money(rent)} de aluguel a ${owner.name}`);
      }
      case 'tax': return this.setPhase('tax');
      case 'profit':
        p.cash += 200;
        this.log(`🤑 ${p.name} recebeu ${money(200)} de Lucros ou Dividendos`, 'good');
        return this.post();
      case 'sorte': case 'reves': return this.drawCard(p, sp.type);
      case 'mystery': return this.drawCard(p, crypto.randomInt(2) ? 'sorte' : 'reves');
      case 'gotojail': this.goToJail(p); return this.post();
      default: return this.post();
    }
  }

  rentFor(sp) {
    const s = this.s;
    const pr = s.props[sp.i];
    const owner = pr.owner;
    if (sp.type === 'rail') {
      const n = this.board.RAILS.filter(i => s.props[i].owner === owner).length;
      return 25 * 2 ** (n - 1);
    }
    if (sp.type === 'util') {
      const n = this.board.UTILS.filter(i => s.props[i].owner === owner).length;
      if (s.cardUtil) {
        const a = die(), b = die();
        s.dice = [a, b];
        this.onFx({ type: 'dice', id: this.cur().id, d: [a, b] });
        return 10 * (a + b);
      }
      const d = s.dice ? s.dice[0] + s.dice[1] : 7;
      return (n === 2 ? 10 : 4) * d;
    }
    const base = sp.rent[pr.level];
    const full = this.board.groupSpaces(sp.group).every(i => s.props[i].owner === owner);
    return full ? Math.ceil(base * GROUP_BONUS) : base;
  }

  // Cobra um valor. Se faltar dinheiro, abre a tela de "Levantar dinheiro".
  charge(p, creditor, amount, then, msg) {
    const s = this.s;
    if (amount <= 0) return this.cont(then);
    if (p.cash >= amount) {
      this.transfer(p, creditor, amount);
      if (msg) this.log(msg, 'pay');
      return this.cont(then);
    }
    s.debt = { debtor: p.id, amount, creditor, then, msg };
    this.log(`🆘 ${p.pawn} ${p.name} precisa levantar dinheiro: deve ${money(amount)} e tem ${money(p.cash)}`, 'bad');
    this.onFx({ type: 'raise', id: p.id });
    this.setPhase('raise');
  }

  transfer(p, creditor, amount) {
    p.cash -= amount;
    if (creditor === 'bank') return;
    if (creditor === 'all') {
      const others = this.active().filter(o => o !== p);
      const each = others.length ? amount / others.length : 0;
      others.forEach(o => { o.cash += each; });
      return;
    }
    const c = this.player(creditor);
    if (c) c.cash += amount;
  }

  cont(then) {
    const p = this.cur();
    switch (then && then.type) {
      case 'post': return this.post();
      case 'jailMove':
        p.inJail = false; p.jailTurns = 0;
        return this.move(p, then.steps, true);
      default: return this.changed();
    }
  }

  checkDebt() {
    const s = this.s;
    const d = s.debt;
    if (!d) return this.changed();
    const p = this.player(d.debtor);
    if (p.cash >= d.amount) {
      s.debt = null;
      this.transfer(p, d.creditor, d.amount);
      this.log(d.msg || `✅ ${p.name} pagou a dívida de ${money(d.amount)}`, 'pay');
      return this.cont(d.then);
    }
    this.changed();
  }

  autoRaise() {
    const s = this.s;
    const d = s.debt;
    if (!d) return;
    const p = this.player(d.debtor);
    this.log(`⏱️ Tempo esgotado: o banco vendeu bens de ${p.name} para cobrir a dívida`, 'muted');
    this.liquidate(p, d.amount);
    if (p.cash >= d.amount) return this.checkDebt();
    this.bankrupt(p);
  }

  // Vende bens de p ao banco até ter target em mãos (ou acabar o que vender).
  liquidate(p, target) {
    const s = this.s;
    for (let guard = 0; guard < 200 && p.cash < target; guard++) {
      // Construções primeiro (respeitando a venda uniforme), depois propriedades mais baratas.
      const built = this.owned(p).filter(i => {
        const pr = s.props[i];
        if (!pr.level) return false;
        const g = this.board.groupSpaces(this.board.SPACES[i].group).filter(j => s.props[j].owner === p.id);
        return pr.level === Math.max(...g.map(j => s.props[j].level));
      }).sort((a, b) => this.board.SPACES[a].house - this.board.SPACES[b].house);
      if (built.length) { this.manage(p, 'sellBuilding', built[0]); continue; }
      const props = this.owned(p).sort((a, b) => this.board.SPACES[a].price - this.board.SPACES[b].price);
      if (props.length) { this.manage(p, 'sellProp', props[0]); continue; }
      break;
    }
  }

  bankrupt(p, forceCreditor) {
    const s = this.s;
    const d = s.debt && s.debt.debtor === p.id ? s.debt : null;
    if (d) s.debt = null;
    const creditor = forceCreditor || (d ? d.creditor : 'bank');
    // Falência devendo a jogador: o banco vende os bens até cobrir a dívida.
    // O credor recebe no máximo o valor da dívida; se não der, recebe tudo o que houver.
    if (creditor !== 'bank' && d) {
      if (p.cash < d.amount && this.owned(p).length) {
        this.log(`🏦 O banco vendeu bens de ${p.name} para pagar a dívida`, 'muted');
        this.liquidate(p, d.amount);
      }
      const pay = Math.min(p.cash, d.amount);
      const to = creditor === 'all' ? 'os outros jogadores' : (this.player(creditor) || {}).name;
      if (pay > 0 && to) {
        this.transfer(p, creditor, pay);
        this.log(pay >= d.amount
          ? `💸 ${p.name} pagou a dívida inteira (${money(pay)}) a ${to} com a venda dos bens`
          : `💸 ${p.name} entregou o que tinha (${money(pay)}) a ${to}; faltaram ${money(d.amount - pay)}`, 'pay');
      }
    }
    p.cash = 0;
    for (const i of this.owned(p)) {
      const pr = s.props[i];
      if (pr.level === 5) s.hotels++; else s.houses += pr.level;
      pr.owner = null; pr.level = 0; pr.mortgaged = false; pr.forSale = false;
    }
    for (const c of p.jailCards) s.decks[c.deck].push(c.idx);
    p.jailCards = [];
    p.bankrupt = true; p.bankruptAt = Date.now(); p.inJail = false;
    if (!p.removed) this.log(`💀 ${p.pawn} ${p.name} foi à falência! As propriedades voltaram ao banco.`, 'bad');
    this.onFx({ type: 'bankrupt', id: p.id });
    const t = s.trade && (s.trade.buyer === p.id || s.trade.owner === p.id) ? s.trade : null;
    if (t) { s.trade = null; this.log('Negociação cancelada: um dos lados saiu da partida', 'muted'); }
    if (this.cur() === p) {
      s.auction = null; s.pending = null;
      return this.nextTurn();
    }
    if (this.checkOver()) return;
    if (t && s.phase === 'trade') return this.setPhase(t.back);
    this.changed();
  }

  // ---------- compra e leilão ----------
  buy(p) {
    const s = this.s;
    const sp = this.board.SPACES[s.pending.space];
    if (p.cash < sp.price) return 'Dinheiro insuficiente';
    p.cash -= sp.price;
    s.props[sp.i].owner = p.id; s.props[sp.i].since = s.turnCount || 0; s.props[sp.i].landed = -1; s.props[sp.i].forSale = false;
    this.log(`🏠 ${p.pawn} ${p.name} comprou ${sp.emoji} ${sp.name} por ${money(sp.price)}`, 'buy');
    this.onFx({ type: 'buy', id: p.id, space: sp.i });
    this.post();
    return null;
  }

  decline(p, auto) {
    const s = this.s;
    const sp = this.board.SPACES[s.pending.space];
    this.log(auto ? `⏱️ Tempo esgotado: ${p.name} não comprou ${sp.name}. Leilão!` : `🔨 ${p.name} recusou ${sp.emoji} ${sp.name}. Leilão!`, 'auction');
    s.auction = { space: sp.i, bid: 0, bidder: null, bids: 0 };
    s.pending = null;
    this.onFx({ type: 'auction', space: sp.i });
    this.setPhase('auction', AUCTION_SECS);
  }

  bid(p, amount) {
    const s = this.s;
    if (s.phase !== 'auction' || !s.auction) return 'Não há leilão agora';
    amount = Math.floor(Number(amount));
    const min = Math.max(10, s.auction.bid + 10);
    if (!Number.isFinite(amount) || amount < min) return `O lance mínimo é ${money(min)}`;
    if (amount > p.cash) return 'Você não tem esse dinheiro';
    s.auction.bid = amount; s.auction.bidder = p.id; s.auction.bids++;
    this.onFx({ type: 'bid', id: p.id, amount });
    this.setPhase('auction', AUCTION_SECS);
    return null;
  }

  closeAuction() {
    const s = this.s;
    const a = s.auction;
    s.auction = null;
    if (a && a.bidder) {
      const w = this.player(a.bidder);
      const sp = this.board.SPACES[a.space];
      if (w && !w.bankrupt && w.cash >= a.bid) {
        w.cash -= a.bid;
        s.props[a.space].owner = w.id; s.props[a.space].since = s.turnCount || 0; s.props[a.space].landed = -1; s.props[a.space].forSale = false;
        this.log(`🔨 ${w.pawn} ${w.name} arrematou ${sp.emoji} ${sp.name} por ${money(a.bid)}`, 'buy');
        this.onFx({ type: 'buy', id: w.id, space: a.space });
      }
    } else if (a) {
      this.log(`Ninguém deu lance: ${this.board.SPACES[a.space].name} continua sem dono`, 'muted');
    }
    this.post();
  }

  // ---------- preço fixo (modo Objetivos) ----------
  salePrice(i) {
    return B.salePrice(this.board.SPACES[i], this.s.props[i].level);
  }

  // Motivo de p não poder comprar ou ofertar pela casa agora, ou null se pode.
  // Vale só logo depois de pagar o aluguel dela, na própria vez (inclusive antes de rolar a dupla).
  canTrade(p, space) {
    const s = this.s;
    if (!this.mode().trade) return 'Este modo não tem negociação';
    if (this.cur() !== p) return 'Só dá para negociar na sua vez';
    if (s.phase !== 'roll' && s.phase !== 'end') return 'Não dá para negociar agora';
    const r = s.lastRent;
    if (!r || r.pid !== p.id || r.space !== space || r.turn !== (s.turnCount || 0)) return 'Você só negocia a casa em que acabou de pagar aluguel';
    if (r.used) return 'Você já negociou depois deste aluguel';
    const pr = s.props[space];
    if (!pr || !pr.owner || pr.owner === p.id) return 'Essa propriedade não é de outro jogador';
    if (pr.mortgaged) return 'Propriedade hipotecada não pode ser negociada';
    return null;
  }

  buyFixed(p, i) {
    const s = this.s;
    const why = this.canTrade(p, i);
    if (why) return why;
    const pr = s.props[i];
    if (!pr.forSale) return 'O dono não colocou esta propriedade à venda';
    const price = this.salePrice(i);
    if (p.cash < price) return 'Dinheiro insuficiente';
    const owner = this.player(pr.owner);
    const sp = this.board.SPACES[i];
    this.transfer(p, pr.owner, price);
    pr.owner = p.id; pr.forSale = false; pr.since = s.turnCount || 0; pr.landed = -1;
    s.lastRent.used = true;
    this.log(`🏷️ ${p.pawn} ${p.name} comprou ${sp.emoji} ${sp.name} de ${owner ? owner.name : 'outro jogador'} por ${money(price)}`, 'buy');
    this.onFx({ type: 'buy', id: p.id, space: i });
    this.changed();
    return null;
  }

  // ---------- negociação (modo Objetivos) ----------
  // Valor de uma propriedade numa proposta: terreno mais construções.
  valueOf(i) {
    const sp = this.board.SPACES[i];
    return sp.price + (sp.house || 0) * (this.s.props[i].level || 0);
  }

  // Lê dinheiro e propriedade de uma proposta. Devolve { error } ou { cash, prop }.
  // from é quem entrega: o dinheiro sai do caixa dele e a propriedade tem que ser dele.
  readTerms(a, from, space) {
    const cash = a.cash == null || a.cash === '' ? 0 : Number(a.cash);
    const prop = a.prop == null || a.prop === '' ? null : Number(a.prop);
    if (!Number.isInteger(cash) || cash < 0) return { error: 'Valor inválido' };
    if (cash > from.cash) return { error: 'Dinheiro insuficiente' };
    if (prop != null) {
      const pr = this.s.props[prop];
      if (!pr || pr.owner !== from.id || prop === space) return { error: 'Essa propriedade não é do comprador' };
      if (pr.mortgaged) return { error: 'Propriedade hipotecada não pode ser negociada' };
    }
    if (!cash && prop == null) return { error: 'Escolha um valor, uma propriedade ou os dois' };
    return { cash, prop };
  }

  // 'R$ 300 e 🏙️ Meireles'
  termsText({ cash, prop }) {
    const parts = [];
    if (cash) parts.push(money(cash));
    if (prop != null) { const sp = this.board.SPACES[prop]; parts.push(`${sp.emoji} ${sp.name}`); }
    return joinNames(parts);
  }

  offer(p, a) {
    const s = this.s;
    const space = Number(a.space);
    const why = this.canTrade(p, space);
    if (why) return why;
    const terms = this.readTerms(a, p, space);
    if (terms.error) return terms.error;
    const sp = this.board.SPACES[space];
    if (terms.cash + (terms.prop == null ? 0 : this.valueOf(terms.prop)) < sp.price) return `A proposta precisa valer pelo menos ${money(sp.price)}`;
    const owner = this.player(s.props[space].owner);
    s.trade = { buyer: p.id, owner: owner.id, space, stage: 'offer', terms: { cash: terms.cash, prop: terms.prop }, back: s.phase };
    s.lastRent.used = true;
    this.log(`🤝 ${p.pawn} ${p.name} ofereceu ${this.termsText(terms)} a ${owner.name} por ${sp.emoji} ${sp.name}`, 'info');
    this.setPhase('trade', this.tradeSecs());
    return null;
  }

  tradeAnswer(p, a) {
    const s = this.s;
    const t = s.trade;
    if (!this.mode().trade) return 'Este modo não tem negociação';
    if (s.phase !== 'trade' || !t) return 'Não há proposta para responder';
    if (this.actor() !== p) return 'Não é você quem responde esta proposta';
    switch (a.answer) {
      case 'accept': case 'reject': return this.endTrade(a.answer), null;
      case 'counter': {
        if (t.stage !== 'offer') return 'Só dá para fazer uma contraproposta';
        const buyer = this.player(t.buyer);
        const terms = this.readTerms(a, buyer, t.space);
        if (terms.error) return terms.error;
        const sp = this.board.SPACES[t.space];
        t.terms = { cash: terms.cash, prop: terms.prop };
        t.stage = 'counter';
        this.log(`🔁 ${p.name} fez uma contraproposta: quer ${this.termsText(terms)} de ${buyer.name} por ${sp.emoji} ${sp.name}`, 'info');
        this.setPhase('trade', this.tradeSecs());
        return null;
      }
    }
    return 'Resposta inválida';
  }

  // Fecha a negociação: 'accept', 'reject' ou 'timeout' (vale como recusa).
  endTrade(how) {
    const s = this.s;
    const t = s.trade;
    s.trade = null;
    if (!t) return this.setPhase('end');
    const buyer = this.player(t.buyer), owner = this.player(t.owner);
    const responder = this.player(t.stage === 'offer' ? t.owner : t.buyer);
    const sp = this.board.SPACES[t.space];
    const pr = s.props[t.space];
    const { cash, prop } = t.terms;
    if (how === 'timeout') {
      this.log(`⏱️ Tempo esgotado: ${responder ? responder.name : 'ninguém'} não respondeu e a proposta por ${sp.name} foi recusada`, 'muted');
    } else if (how === 'reject') {
      this.log(`❌ ${responder.name} recusou a proposta por ${sp.emoji} ${sp.name}`, 'muted');
    } else {
      const op = prop == null ? null : s.props[prop];
      const ok = buyer && owner && !buyer.bankrupt && !owner.bankrupt &&
        pr.owner === owner.id && !pr.mortgaged && buyer.cash >= cash &&
        (!op || (op.owner === buyer.id && !op.mortgaged));
      if (!ok) this.log('Negociação cancelada: algo mudou', 'muted');
      else {
        const turn = s.turnCount || 0;
        this.transfer(buyer, owner.id, cash);
        if (op) Object.assign(op, { owner: owner.id, forSale: false, since: turn, landed: -1 });
        Object.assign(pr, { owner: buyer.id, forSale: false, since: turn, landed: -1 });
        this.log(`🤝 Negócio fechado: ${buyer.pawn} ${buyer.name} levou ${sp.emoji} ${sp.name} de ${owner.name} por ${this.termsText(t.terms)}`, 'buy');
        this.onFx({ type: 'buy', id: buyer.id, space: t.space });
      }
    }
    this.setPhase(t.back);
  }

  // ---------- imposto ----------
  payTax(p, option, auto) {
    const amount = option === 'percent' ? Math.round(this.netWorth(p) * 0.1) : 200;
    if (auto) this.log(`⏱️ Tempo esgotado: o jogo escolheu o imposto mais barato para ${p.name}`, 'muted');
    this.charge(p, 'bank', amount, { type: 'post' }, `💸 ${p.name} pagou ${money(amount)} de Imposto de Renda${option === 'percent' ? ' (10% do patrimônio)' : ''}`);
  }

  // ---------- cartas ----------
  nearestUtil(p) {
    const size = this.board.size;
    return this.board.UTILS.slice().sort((a, b) => ((a - p.pos + size) % size) - ((b - p.pos + size) % size))[0];
  }

  // A carta leva o jogador a uma propriedade de outro dono (que cobraria aluguel)?
  cardCostsRent(p, card) {
    const e = card.e;
    const target = e.type === 'moveTo' ? CARDS.targetIndex(this.board, card) : e.type === 'nearestUtil' ? this.nearestUtil(p) : -1;
    const pr = this.s.props[target];
    return !!pr && !!pr.owner && pr.owner !== p.id && !pr.mortgaged;
  }

  drawCard(p, deck) {
    const s = this.s;
    const d = s.decks[deck];
    // Com safeLuck, a carta de Sorte que cobraria aluguel é pulada: as cartas puladas vão para o
    // fundo do baralho (e não ficam no topo, esperando o dono da propriedade tirá-las).
    // Se TODAS cobrassem aluguel (não acontece: há cartas de dinheiro), sai a do topo.
    let at = this.mode().safeLuck && deck === 'sorte' ? d.findIndex(i => !this.cardCostsRent(p, CARDS.sorte[i])) : 0;
    if (at < 0) at = 0;
    const skipped = d.splice(0, at);
    const idx = d.shift();
    d.push(...skipped);
    const card = CARDS[deck][idx];
    if (card.e.type !== 'jailFree') d.push(idx);
    else p.jailCards.push({ deck, idx });
    s.lastCard = { deck, text: card.text, desc: card.desc, id: p.id, t: Date.now() };
    this.onFx({ type: 'card', deck, text: card.text, desc: card.desc, id: p.id });
    this.log(`${deck === 'sorte' ? '🍀' : '🌧️'} ${p.pawn} ${p.name}: “${card.text}” ${card.desc}.`, deck);
    this.wait(this.mode().card, () => this.applyCard(p, card, deck, idx));
  }

  applyCard(p, card, deck, idx) {
    const s = this.s;
    const e = card.e;
    switch (e.type) {
      case 'moveTo': return this.moveTo(p, CARDS.targetIndex(this.board, card));
      case 'nearestUtil': {
        const target = this.nearestUtil(p);
        s.cardUtil = true;
        return this.moveTo(p, target);
      }
      case 'money':
        if (e.amount > 0) { p.cash += e.amount; return this.post(); }
        return this.charge(p, 'bank', -e.amount, { type: 'post' });
      case 'fromEach': {
        for (const o of this.active()) {
          if (o === p) continue;
          const v = Math.min(o.cash, e.amount);
          o.cash -= v; p.cash += v;
        }
        return this.post();
      }
      case 'toEach': {
        const others = this.active().filter(o => o !== p);
        return this.charge(p, 'all', e.amount * others.length, { type: 'post' });
      }
      case 'jailFree': return this.post();
      case 'gotoJail': this.goToJail(p); return this.post();
      case 'back': return this.moveBack(p, e.n);
      case 'repairs': {
        let total = 0;
        for (const i of this.owned(p)) {
          const lv = s.props[i].level;
          total += lv === 5 ? e.hotel : lv * e.house;
        }
        if (!total) { this.log(`${p.name} não tem construções: não paga nada`, 'muted'); return this.post(); }
        return this.charge(p, 'bank', total, { type: 'post' }, `${p.name} pagou ${money(total)} pelas construções`);
      }
    }
    this.post();
  }

  // Pode construir em i agora? Só se o dono caiu aqui nesta vez e a compra foi numa vez anterior.
  canBuildHere(p, i) {
    const s = this.s;
    const pr = s.props[i];
    const t = s.turnCount || 0;
    return !!pr && pr.owner === p.id && pr.landed === t && t > (pr.since || 0);
  }

  // Motivo para não construir em i agora (ou null se pode). Mesmas regras no servidor e na tela.
  buildBlock(p, i) {
    const s = this.s;
    const sp = this.board.SPACES[i];
    const pr = s.props[i];
    if (sp.type !== 'prop') return 'Só dá para construir em cidades e bairros';
    if (pr.mortgaged) return 'Quite a hipoteca antes de construir';
    // Regra da casa: só constrói quem cai de novo na própria propriedade, numa vez depois da compra.
    if (!this.canBuildHere(p, i)) return 'Só dá para construir quando você cair de novo nesta propriedade (numa vez depois da compra)';
    if (s.builtTurn === (s.turnCount || 0)) return 'Só dá para construir uma vez por vez';
    if (pr.level >= 5) return 'Já tem hotel aqui';
    const mine = this.board.groupSpaces(sp.group).filter(j => s.props[j].owner === p.id && !s.props[j].mortgaged);
    if (this.mode().evenBuild && pr.level > Math.min(...mine.map(j => s.props[j].level))) return 'Construa de forma uniforme nas suas propriedades do grupo';
    if (p.cash < sp.house) return 'Dinheiro insuficiente';
    if (pr.level === 4 ? s.hotels < 1 : s.houses < 1) return pr.level === 4 ? 'Acabaram os hotéis do banco' : 'Acabaram as casas do banco';
    return null;
  }

  // ---------- construir, vender, hipotecar ----------
  manage(p, type, i) {
    const s = this.s;
    const sp = this.board.SPACES[i];
    const pr = s.props[i];
    if (!sp || !pr || pr.owner !== p.id) return 'Essa propriedade não é sua';
    const grp = sp.type === 'prop' ? this.board.groupSpaces(sp.group) : [i];
    // Só contam as propriedades do grupo que são deste jogador (o grupo pode ser dividido).
    const mine = grp.filter(j => s.props[j].owner === p.id);
    const groupBuilt = sp.type === 'prop' && pr.level > 0;
    const raising = s.phase === 'raise';
    switch (type) {
      case 'build': {
        if (raising) return 'Agora é hora de levantar dinheiro, não de construir';
        const why = this.buildBlock(p, i);
        if (why) return why;
        if (pr.level === 4) { s.hotels--; s.houses += 4; } else s.houses--;
        p.cash -= sp.house; pr.level++; s.builtTurn = s.turnCount || 0;
        this.log(`🏗️ ${p.name} construiu ${pr.level === 5 ? 'um hotel' : 'uma casa'} em ${sp.name}`, 'build');
        this.onFx({ type: 'build', id: p.id, space: i });
        return null;
      }
      case 'sellBuilding': {
        if (pr.level <= 0) return 'Não há construções aqui';
        if (pr.level < Math.max(...mine.map(j => s.props[j].level))) return 'Venda de forma uniforme nas suas propriedades do grupo';
        const half = sp.house / 2;
        if (pr.level === 5) {
          if (s.houses >= 4) { s.houses -= 4; s.hotels++; pr.level = 4; p.cash += half; }
          else { s.hotels++; pr.level = 0; p.cash += half * 5; }
        } else { s.houses++; pr.level--; p.cash += half; }
        this.log(`${p.name} vendeu uma construção de ${sp.name} ao banco`, 'muted');
        return null;
      }
      case 'mortgage': {
        if (pr.mortgaged) return 'Já está hipotecada';
        if (groupBuilt) return 'Venda as construções desta propriedade primeiro';
        pr.mortgaged = true; pr.forSale = false; p.cash += sp.price / 2;
        this.log(`${p.name} hipotecou ${sp.name} e recebeu ${money(sp.price / 2)}`, 'muted');
        return null;
      }
      case 'unmortgage': {
        if (raising) return 'Agora é hora de levantar dinheiro';
        if (!pr.mortgaged) return 'Não está hipotecada';
        const cost = Math.ceil(sp.price / 2 * 1.1);
        if (p.cash < cost) return 'Dinheiro insuficiente';
        p.cash -= cost; pr.mortgaged = false;
        this.log(`${p.name} quitou a hipoteca de ${sp.name} (${money(cost)})`, 'muted');
        return null;
      }
      case 'sellProp': {
        if (groupBuilt) return 'Venda as construções desta propriedade primeiro';
        const val = pr.mortgaged ? sp.price / 2 : sp.price;
        p.cash += val; pr.owner = null; pr.mortgaged = false; pr.forSale = false;
        this.log(`🏷️ ${p.name} vendeu ${sp.emoji} ${sp.name} ao banco por ${money(val)}`, 'sell');
        return null;
      }
    }
    return 'Ação desconhecida';
  }

  // ---------- objetivos secretos ----------
  goalOf(id) {
    const goal = (this.s.goals || {})[id];
    return goal ? GOALS.describe(goal, this.board) : null;
  }

  // Só o próprio jogador recebe o texto do seu objetivo (o servidor manda em particular).
  privateGoal(id) {
    if (!this.mode().goals || !this.player(id)) return null;
    const text = this.goalOf(id);
    return text ? { text } : null;
  }

  // Quem cumprir o objetivo primeiro vence; vários ao mesmo tempo empatam.
  checkGoals() {
    const s = this.s;
    if (!this.mode().goals || s.status !== 'playing' || s.paused || s.debt || s.phase === 'moving') return;
    const goals = s.goals || {};
    const ctx = p => ({ board: this.board, props: s.props, id: p.id, cash: p.cash, worth: this.netWorth(p) });
    const winners = this.active().filter(p => goals[p.id] && GOALS.isMet(goals[p.id], ctx(p)));
    if (winners.length) this.finish(winners.length > 1 ? '🎯 Objetivos cumpridos!' : '🎯 Objetivo cumprido!', winners.map(p => p.id));
  }

  // ---------- fim ----------
  finish(reason, winnerIds = null) {
    const s = this.s;
    if (s.status !== 'playing') return;
    this.clearTimers();
    s.status = 'over'; s.phase = null; s.deadline = null; s.auction = null; s.debt = null; s.trade = null; s.paused = false;
    const won = new Set(winnerIds || []);
    const byWorth = (a, b) => this.netWorth(b) - this.netWorth(a);
    const alive = s.players.filter(p => !p.bankrupt && !p.removed).sort(byWorth);
    const dead = s.players.filter(p => p.bankrupt && !p.removed).sort((a, b) => b.bankruptAt - a.bankruptAt);
    const winners = alive.filter(p => won.has(p.id));
    const ordered = [...winners, ...alive.filter(p => !won.has(p.id)), ...dead];
    s.results = ordered.map(p => ({
      id: p.id, name: p.name, pawn: p.pawn, worth: this.netWorth(p), bankrupt: p.bankrupt,
      goal: this.goalOf(p.id), ...(won.has(p.id) ? { won: true } : {}),
    }));
    this.log(reason, 'big');
    if (winners.length > 1) this.log(`🤝 Empate: ${joinNames(winners.map(p => p.pawn + ' ' + p.name))} cumpriram o objetivo ao mesmo tempo`, 'big');
    else if (winners.length) this.log(`🏆 Vencedor: ${winners[0].pawn} ${winners[0].name} cumpriu o objetivo: ${this.goalOf(winners[0].id)}`, 'big');
    else if (s.results[0]) this.log(`🏆 Vencedor: ${s.results[0].pawn} ${s.results[0].name} com ${money(s.results[0].worth)} de patrimônio`, 'big');
    this.onFx({ type: 'over' });
    this.deleteSave();
    this.changed();
  }

  // ---------- salvamento ----------
  scheduleSave() {
    if (!this.savePath || this.s.status !== 'playing' || this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      if (this.s.status !== 'playing') return;
      if (this.s.phase === 'moving') return this.scheduleSave();
      this.writeSave();
    }, 400);
  }

  writeSave() {
    const s = this.s;
    const data = {
      v: 1, savedAt: Date.now(),
      remainingMs: s.paused ? s.pausedClock : (s.endsAt ? Math.max(0, s.endsAt - Date.now()) : null),
      state: s,
    };
    try {
      fs.mkdirSync(require('path').dirname(this.savePath), { recursive: true });
      fs.writeFileSync(this.savePath + '.tmp', JSON.stringify(data));
      fs.renameSync(this.savePath + '.tmp', this.savePath);
    } catch (e) { console.error('Não consegui salvar a partida:', e.message); }
  }

  readSave() {
    if (!this.savePath) return null;
    try {
      const d = JSON.parse(fs.readFileSync(this.savePath, 'utf8'));
      if (d && d.state && d.state.status === 'playing') return d;
    } catch (e) { /* sem partida salva */ }
    return null;
  }

  deleteSave() {
    if (!this.savePath) return;
    clearTimeout(this.saveTimer); this.saveTimer = null;
    try { fs.unlinkSync(this.savePath); } catch (e) { /* ok */ }
  }

  resume() {
    if (this.s.status !== 'lobby' || !this.saved) return 'Não há partida salva';
    const d = this.saved;
    this.saved = null;
    this.clearTimers();
    const s = d.state;
    s.players.forEach(p => { p.connected = false; });
    // A partida volta pausada: o host continua quando todos tiverem reconectado.
    s.paused = true;
    s.pausedClock = d.remainingMs;
    s.pausedPhase = s.phase === 'moving' ? null : 1;
    s.deadline = null;
    s.endsAt = null;
    this.s = s;
    this.log('💾 Partida anterior carregada. Esperando os jogadores voltarem; o host aperta “Continuar”.', 'big');
    this.changed();
    return null;
  }
}

module.exports = { Game, START_CASH, AUCTION_SECS, TRADE_SECS };
