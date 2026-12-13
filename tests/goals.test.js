'use strict';
const test = require('node:test');
const assert = require('node:assert');
const BOARD = require('../public/shared/board');
const { TYPES, drawGoal, drawGoals, describe, isMet } = require('../src/goals');

const board = BOARD.boardFor('grande');
const ME = 'a';
const own = (idxs, extra = {}) => {
  const props = {};
  for (const i of idxs) props[i] = Object.assign({ owner: ME, level: 0, mortgaged: false }, extra);
  return props;
};
const ctx = (props, o = {}) => ({ board, props, id: ME, cash: 1500, worth: 1500, ...o });
const groupKeys = Object.keys(board.GROUPS);
const g0 = groupKeys[0], g1 = groupKeys[1];

test('TYPES tem 7 tipos e todos são sorteáveis', () => {
  assert.deepStrictEqual(TYPES, ['props', 'group', 'twoGroups', 'worth', 'cash', 'builds', 'rails']);
  const seen = new Set();
  for (let i = 0; i <= 50; i++) seen.add(drawGoal(board, k => i % k).type);
  for (const t of TYPES) assert.ok(seen.has(t), t);
});

test('drawGoals permite repetição', () => {
  const r = drawGoals(board, ['a', 'b'], () => 0);
  assert.deepStrictEqual(r.a, r.b);
  assert.deepStrictEqual(Object.keys(r), ['a', 'b']);
});

test('describe', () => {
  for (let i = 0; i < 7; i++) {
    const t = describe(drawGoal(board, k => i % k), board);
    assert.ok(t.length > 0 && !t.includes('undefined'));
  }
  assert.ok(describe({ type: 'worth', n: 4000 }, board).includes('R$ 4.000'));
  assert.ok(describe({ type: 'group', group: g0 }, board).includes(board.GROUPS[g0].name));
});

test('isMet falso sem nada, para todos os tipos sorteados', () => {
  for (const rnd of [() => 0, k => k - 1])
    assert.strictEqual(isMet(drawGoal(board, rnd), ctx({})), false);
  for (let i = 0; i < 60; i++) {
    const goal = drawGoal(board, k => i % k);
    assert.strictEqual(isMet(goal, ctx({})), false, goal.type);
  }
  for (let i = 0; i < 7; i++) assert.strictEqual(isMet(drawGoal(board, k => i % k), ctx({})), false);
});

test('isMet positivo por tipo', () => {
  assert.ok(isMet({ type: 'props', n: 10 }, ctx(own(board.OWNABLE.slice(0, 10)))));
  assert.ok(isMet({ type: 'group', group: g0 }, ctx(own(board.groupSpaces(g0)))));
  assert.ok(isMet({ type: 'twoGroups', n: 2 }, ctx(own([...board.groupSpaces(g0), ...board.groupSpaces(g1)]))));
  assert.ok(isMet({ type: 'worth', n: 4000 }, ctx({}, { worth: 4000 })));
  assert.ok(isMet({ type: 'cash', n: 2500 }, ctx({}, { cash: 2500 })));
  const p = own(board.groupSpaces(g0).slice(0, 2), { level: 4 });
  assert.ok(isMet({ type: 'builds', n: 8 }, ctx(p)));
  assert.ok(isMet({ type: 'rails' }, ctx(own(board.RAILS))));
});

test('isMet negativo', () => {
  const ten = board.OWNABLE.slice(0, 10);
  const p = own(ten);
  p[ten[0]].mortgaged = true;
  assert.strictEqual(isMet({ type: 'props', n: 10 }, ctx(p)), false);
  assert.strictEqual(isMet({ type: 'props', n: 10 }, ctx(own(ten.slice(0, 9)))), false);

  const gs = board.groupSpaces(g0);
  const pg = own(gs);
  pg[gs[0]].mortgaged = true;
  assert.strictEqual(isMet({ type: 'group', group: g0 }, ctx(pg)), false);
  assert.strictEqual(isMet({ type: 'group', group: g0 }, ctx(own(gs.slice(1)))), false);
  const po = own(gs);
  po[gs[0]].owner = 'b';
  assert.strictEqual(isMet({ type: 'group', group: g0 }, ctx(po)), false);

  assert.strictEqual(isMet({ type: 'builds', n: 8 }, ctx(own(gs.slice(0, 2), { level: 0 }))), false);
  const pb = own(gs.slice(0, 2), { level: 0 });
  pb[gs[0]].level = 4; pb[gs[1]].level = 3;
  assert.strictEqual(isMet({ type: 'builds', n: 8 }, ctx(pb)), false);

  const pr = own(board.RAILS);
  pr[board.RAILS[0]].mortgaged = true;
  assert.strictEqual(isMet({ type: 'rails' }, ctx(pr)), false);
  assert.strictEqual(isMet({ type: 'rails' }, ctx(own(board.RAILS.slice(0, 3)))), false);
});
