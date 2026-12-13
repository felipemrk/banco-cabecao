'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { Game } = require('../src/game');
const BOARD = require('../public/shared/board');
const { describe: goalText } = require('../src/goals');

const grande = BOARD.boardFor('grande');

// Jogo sem temporizadores, dois jogadores, partida em andamento.
function setup(mode = 'objetivos') {
  const g = new Game();
  g.wait = (ms, fn) => fn();
  g.resolveLanding = () => {};
  const a = g.newPlayer('Ana', '🐢');
  const b = g.newPlayer('Bia', '🦀');
  g.s = g.freshState([a, b], mode, 60);
  g.s.order = [a.id, b.id];
  g.s.status = 'playing';
  return { g, a, b };
}
const feedText = g => g.s.feed.map(f => f.text).join('\n');

test('MODES: só objetivos tem goals', () => {
  assert.strictEqual(BOARD.MODES.objetivos.goals, true);
  for (const m of ['rush', 'normal', 'endless']) assert.ok(!('goals' in BOARD.MODES[m]));
});

test('freshState começa com goals vazio', () => {
  const { g } = setup();
  assert.deepStrictEqual(g.s.goals, {});
});

test('start() sorteia um objetivo por jogador só no modo objetivos', () => {
  for (const [mode, expected] of [['objetivos', 2], ['normal', 0]]) {
    const g = new Game();
    g.wait = (ms, fn) => fn();
    g.resolveLanding = () => {};
    g.s = g.freshState([g.newPlayer('Ana', '🐢'), g.newPlayer('Bia', '🦀')], mode, 60);
    try {
      assert.strictEqual(g.start(), null);
      assert.strictEqual(Object.keys(g.s.goals).length, expected);
      for (const id of g.s.order) if (expected) assert.ok(g.s.goals[id] && g.s.goals[id].type);
      assert.ok(!feedText(g).includes('objetivo'), 'nenhum log fala de objetivo antes do fim');
    } finally { g.clearTimers(); }
  }
});

test('privacidade: publicState e feed não vazam objetivos; privateGoal devolve só o próprio', () => {
  const { g, a, b } = setup();
  g.s.goals = { [a.id]: { type: 'cash', n: 2500 }, [b.id]: { type: 'group', group: Object.keys(grande.GROUPS)[0] } };
  const ta = goalText(g.s.goals[a.id], grande), tb = goalText(g.s.goals[b.id], grande);
  const json = JSON.stringify(g.publicState());
  assert.ok(!json.includes('"goals"'));
  assert.ok(!json.includes(ta) && !json.includes(tb));
  assert.ok(!feedText(g).includes(ta) && !feedText(g).includes(tb));
  assert.deepStrictEqual(g.privateGoal(a.id), { text: ta });
  assert.deepStrictEqual(g.privateGoal(b.id), { text: tb });
  assert.strictEqual(g.privateGoal('inexistente'), null);
  g.s.status = 'over';
  assert.strictEqual(g.publicState().goals, undefined, 'goals sai sempre, mesmo fora de playing');
  assert.ok(!JSON.stringify(g.publicState()).includes('"goals"'));
});

test('privateGoal é null no modo normal', () => {
  const { g, a } = setup('normal');
  assert.strictEqual(g.privateGoal(a.id), null);
});

test('vitória: quem cumpre o objetivo vence', () => {
  const { g, a, b } = setup();
  g.s.goals = { [a.id]: { type: 'cash', n: 2500 }, [b.id]: { type: 'cash', n: 2500 } };
  a.cash = 2500;
  g.changed();
  assert.strictEqual(g.s.status, 'over');
  assert.strictEqual(g.s.results[0].id, a.id);
  assert.strictEqual(g.s.results[0].won, true);
  assert.ok(!g.s.results[1].won);
  assert.ok(feedText(g).includes('🏆 Vencedor: 🐢 Ana cumpriu o objetivo: Junte'));
  assert.strictEqual(g.s.results[0].goal, goalText(g.s.goals[a.id], grande));
});

test('empate: dois cumprem ao mesmo tempo', () => {
  const { g, a, b } = setup();
  g.s.goals = { [a.id]: { type: 'cash', n: 2500 }, [b.id]: { type: 'cash', n: 2500 } };
  a.cash = 2500; b.cash = 3000;
  g.changed();
  assert.strictEqual(g.s.status, 'over');
  assert.strictEqual(g.s.results[0].won, true);
  assert.strictEqual(g.s.results[1].won, true);
  assert.ok(feedText(g).includes('🤝 Empate: 🦀 Bia e 🐢 Ana cumpriram'));
});

test('só b cumprindo: só b vence, mesmo com menos patrimônio', () => {
  const { g, a, b } = setup();
  g.s.goals = { [a.id]: { type: 'cash', n: 99999 }, [b.id]: { type: 'cash', n: 2500 } };
  a.cash = 5000; b.cash = 2500;
  g.changed();
  assert.strictEqual(g.s.status, 'over');
  assert.strictEqual(g.s.results[0].id, b.id);
  assert.strictEqual(g.s.results[0].won, true);
  assert.ok(!g.s.results[1].won);
});

test('dívida pendente e movimento seguram a vitória', () => {
  for (const block of [g => { g.s.debt = { debtor: g.s.order[0], amount: 1 }; }, g => { g.s.phase = 'moving'; }]) {
    const { g, a, b } = setup();
    g.s.goals = { [a.id]: { type: 'cash', n: 2500 }, [b.id]: { type: 'cash', n: 99999 } };
    a.cash = 2500;
    block(g);
    g.changed();
    assert.strictEqual(g.s.status, 'playing');
    g.s.debt = null; g.s.phase = null;
    g.changed();
    assert.strictEqual(g.s.status, 'over');
  }
});

test('pausa segura a vitória', () => {
  const { g, a, b } = setup();
  g.s.goals = { [a.id]: { type: 'cash', n: 2500 }, [b.id]: { type: 'cash', n: 99999 } };
  a.cash = 2500; g.s.paused = true;
  g.changed();
  assert.strictEqual(g.s.status, 'playing');
});

test('falido ou removido não vence por objetivo', () => {
  for (const flag of ['bankrupt', 'removed']) {
    const { g, a, b } = setup();
    g.s.goals = { [a.id]: { type: 'cash', n: 2500 }, [b.id]: { type: 'cash', n: 99999 } };
    a.cash = 2500; a[flag] = true;
    g.checkGoals();
    assert.strictEqual(g.s.status, 'playing');
  }
});

test('fim por relógio: vence o maior patrimônio e results traz o texto do objetivo', () => {
  const { g, a, b } = setup();
  g.s.goals = { [a.id]: { type: 'cash', n: 99999 }, [b.id]: { type: 'props', n: 10 } };
  b.cash = 2000;
  g.finish('Tempo esgotado');
  assert.strictEqual(g.s.status, 'over');
  assert.strictEqual(g.s.results[0].id, b.id);
  assert.ok(feedText(g).includes('🏆 Vencedor: 🦀 Bia com '));
  assert.ok(!g.s.results.some(r => r.won));
  assert.strictEqual(g.s.results.find(r => r.id === a.id).goal, goalText(g.s.goals[a.id], grande));
  assert.strictEqual(g.s.results.find(r => r.id === b.id).goal, goalText(g.s.goals[b.id], grande));
});

test('modo normal: dinheiro alto não encerra e results.goal é null', () => {
  const { g, a } = setup('normal');
  a.cash = 99999;
  g.changed();
  assert.strictEqual(g.s.status, 'playing');
  g.finish('fim');
  assert.strictEqual(g.s.results[0].goal, null);
});

test('save antigo sem goals não quebra', () => {
  const { g, a } = setup();
  delete g.s.goals;
  assert.doesNotThrow(() => g.changed());
  assert.doesNotThrow(() => g.privateGoal(a.id));
  assert.doesNotThrow(() => g.checkGoals());
  assert.strictEqual(g.privateGoal(a.id), null);
  assert.doesNotThrow(() => g.finish('fim'));
  assert.strictEqual(g.s.results[0].goal, null);
});

// ---------- fluxo real ----------
test('leilão que entrega o último transporte encerra por objetivo (closeAuction)', () => {
  const { g, a, b } = setup();
  try {
    g.s.goals = { [a.id]: { type: 'rails', n: grande.RAILS.length }, [b.id]: { type: 'cash', n: 99999 } };
    const last = grande.RAILS[grande.RAILS.length - 1];
    for (const i of grande.RAILS) if (i !== last) g.s.props[i].owner = a.id;
    a.cash = 1000;
    g.s.phase = 'auction';
    g.s.auction = { space: last, bid: 100, bidder: a.id };
    assert.strictEqual(g.s.props[last].owner, null);
    g.closeAuction();
    assert.strictEqual(g.s.props[last].owner, a.id);
    assert.strictEqual(g.s.status, 'over');
    assert.strictEqual(g.s.results[0].id, a.id);
    assert.strictEqual(g.s.results[0].won, true);
    assert.ok(feedText(g).includes('🏆 Vencedor: 🐢 Ana cumpriu o objetivo'));
  } finally { g.clearTimers(); }
});

test('falência real: o credor chega ao objetivo e só vence depois da dívida resolvida', () => {
  const g = new Game();
  g.wait = (ms, fn) => fn();
  g.resolveLanding = () => {};
  const [a, b, c] = [g.newPlayer('Ana', '🐢'), g.newPlayer('Bia', '🦀'), g.newPlayer('Caio', '🦊')];
  g.s = g.freshState([a, b, c], 'objetivos', 60);
  g.s.order = [a.id, b.id, c.id];
  g.s.status = 'playing';
  g.s.turn = 1; // vez da Bia, a devedora
  try {
    g.s.goals = { [a.id]: { type: 'cash', n: 2500 }, [b.id]: { type: 'cash', n: 99999 }, [c.id]: { type: 'cash', n: 99999 } };
    a.cash = 2450; b.cash = 100;
    g.charge(b, a.id, 1100, { type: 'post' }, 'aluguel');
    assert.ok(g.s.debt, 'dívida aberta');
    assert.strictEqual(g.s.status, 'playing', 'não acaba com a dívida pendente');
    g.checkDebt(); // ainda sem saldo: continua em aberto
    assert.strictEqual(g.s.status, 'playing');
    g.bankrupt(b); // caminho real: entrega o que tem ao credor, passa a vez e chama changed()
    assert.ok(b.bankrupt);
    assert.strictEqual(a.cash, 2550);
    assert.strictEqual(g.s.status, 'over');
    assert.strictEqual(g.s.results[0].id, a.id);
    assert.strictEqual(g.s.results[0].won, true);
  } finally { g.clearTimers(); }
});

test('partida retomada de um save fica pausada sem vencer e vence ao continuar', () => {
  const { g: orig, a, b } = setup();
  orig.s.goals = { [a.id]: { type: 'cash', n: 2500 }, [b.id]: { type: 'cash', n: 99999 } };
  orig.s.phase = 'roll';
  a.cash = 2500;
  const g = new Game();
  g.wait = (ms, fn) => fn();
  g.resolveLanding = () => {};
  // simulado: o save vem do estado em memória, sem passar por arquivo (readSave/writeSave)
  g.saved = { v: 1, remainingMs: null, state: JSON.parse(JSON.stringify(orig.s)) };
  try {
    assert.strictEqual(g.resume(), null);
    assert.strictEqual(g.s.status, 'playing');
    assert.strictEqual(g.s.paused, true);
    g.changed();
    assert.strictEqual(g.s.status, 'playing', 'pausada não vence');
    assert.strictEqual(g.unpause(), null);
    assert.strictEqual(g.s.status, 'over');
    assert.strictEqual(g.s.results[0].id, a.id);
    assert.strictEqual(g.s.results[0].won, true);
  } finally { g.clearTimers(); }
});

test('último de pé com objetivo cumprido vence por objetivo; sem objetivo, como antes', () => {
  const { g, a, b } = setup();
  g.s.goals = { [a.id]: { type: 'cash', n: 2500 }, [b.id]: { type: 'cash', n: 99999 } };
  a.cash = 2500; b.bankrupt = true;
  assert.strictEqual(g.checkOver(), true);
  assert.strictEqual(g.s.results[0].id, a.id);
  assert.strictEqual(g.s.results[0].won, true);
  assert.ok(feedText(g).includes('🏆 Vencedor: 🐢 Ana cumpriu o objetivo'));

  const o = setup();
  o.g.s.goals = { [o.a.id]: { type: 'cash', n: 99999 }, [o.b.id]: { type: 'cash', n: 99999 } };
  o.b.bankrupt = true;
  assert.strictEqual(o.g.checkOver(), true);
  assert.ok(!o.g.s.results.some(r => r.won));
  assert.ok(feedText(o.g).includes('é o último de pé!'));
  assert.ok(feedText(o.g).includes('🏆 Vencedor: 🐢 Ana com '));
});
