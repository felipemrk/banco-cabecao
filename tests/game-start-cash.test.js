'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { Game, START_CASH } = require('../src/game');

function started(mode) {
  const g = new Game();
  g.join('Ana', '🐢');
  g.join('Beto', '🦀');
  g.host({ type: 'mode', mode });
  assert.strictEqual(g.start(), null);
  g.clearTimers();
  return g;
}

test('modo Objetivos começa com R$ 2.000', () => {
  const g = started('objetivos');
  assert.deepStrictEqual(g.s.players.map(p => p.cash), [2000, 2000]);
});

test('os outros modos continuam com o dinheiro inicial de sempre', () => {
  for (const mode of ['normal', 'rush', 'endless']) {
    const g = started(mode);
    assert.deepStrictEqual(g.s.players.map(p => p.cash), [START_CASH, START_CASH], mode);
  }
});
