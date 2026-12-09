'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { Game, START_CASH } = require('../src/game');
const BOARD = require('../public/shared/board');
const CARDS = require('../src/cards');

const GO = 200;
const grande = BOARD.boardFor('grande');
const classic = BOARD.boardFor('classic');

// Jogo sem temporizadores: wait executa na hora e a chegada na casa não dispara regras.
function setup(mode = 'normal') {
  const g = new Game();
  g.wait = (ms, fn) => fn();
  g.resolveLanding = () => {};
  const p = g.newPlayer('Ana', '🐢');
  g.s = g.freshState([p], mode, 60);
  return { g, p };
}
const sorted = a => [...a].sort((x, y) => x - y);
const cardIdx = (deck, target) => CARDS[deck].findIndex(c => c.e.target === target);

test('freshState monta propriedades e baralhos do tabuleiro do modo', () => {
  const { g } = setup('objetivos');
  assert.deepStrictEqual(sorted(Object.keys(g.s.props).map(Number)), sorted(grande.OWNABLE));
  assert.deepStrictEqual(sorted(g.s.decks.sorte), sorted(CARDS.deckIndexes(grande, 'sorte')));
  assert.deepStrictEqual(sorted(g.s.decks.reves), sorted(CARDS.deckIndexes(grande, 'reves')));
});

test('trocar o modo no saguão refaz propriedades e baralhos (Normal → Objetivos → Normal)', () => {
  const { g } = setup('normal');
  assert.strictEqual(g.host({ type: 'mode', mode: 'objetivos' }), null);
  assert.deepStrictEqual(sorted(Object.keys(g.s.props).map(Number)), sorted(grande.OWNABLE));
  assert.strictEqual(g.board.size, 56);
  assert.strictEqual(g.host({ type: 'mode', mode: 'normal' }), null);
  assert.deepStrictEqual(sorted(Object.keys(g.s.props).map(Number)), sorted(classic.OWNABLE));
  assert.strictEqual(g.board.size, 40);
});

test('trocar de modo começa com todas as propriedades sem dono', () => {
  const { g } = setup('normal');
  g.s.props[1].owner = 'x';
  g.host({ type: 'mode', mode: 'objetivos' });
  assert.ok(Object.values(g.s.props).every(pr => pr.owner === null));
});

test('move dá a volta no tamanho do tabuleiro e paga o salário', () => {
  let { g, p } = setup('objetivos');
  p.pos = 54; g.move(p, 4, false);
  assert.strictEqual(p.pos, 2);
  assert.strictEqual(p.cash, START_CASH + GO);
  ({ g, p } = setup('normal'));
  p.pos = 38; g.move(p, 4, false);
  assert.strictEqual(p.pos, 2);
  assert.strictEqual(p.cash, START_CASH + GO);
});

test('cair exatamente no Início paga o salário uma única vez', () => {
  const { g, p } = setup('objetivos');
  p.pos = 52; g.move(p, 4, false);
  assert.strictEqual(p.pos, 0);
  assert.strictEqual(p.cash, START_CASH + GO);
});

test('carta de avançar para a casa onde já está dá a volta inteira e paga', () => {
  const { g, p } = setup('objetivos');
  p.pos = grande.indexOf('Aldeota');
  const idx = cardIdx('sorte', 'Aldeota');
  g.applyCard(p, CARDS.sorte[idx], 'sorte', idx);
  assert.strictEqual(p.pos, grande.indexOf('Aldeota'));
  assert.strictEqual(p.cash, START_CASH + GO);
});

test('carta de Jericoacoara leva à casa certa em cada tabuleiro', () => {
  const idx = cardIdx('sorte', 'Jericoacoara');
  let { g, p } = setup('normal');
  g.applyCard(p, CARDS.sorte[idx], 'sorte', idx);
  assert.strictEqual(p.pos, 39);
  ({ g, p } = setup('objetivos'));
  g.applyCard(p, CARDS.sorte[idx], 'sorte', idx);
  assert.strictEqual(p.pos, 55);
});

test('moveBack dá a volta para trás no tamanho do tabuleiro', () => {
  let { g, p } = setup('objetivos');
  p.pos = 1; g.moveBack(p, 3);
  assert.strictEqual(p.pos, 54);
  ({ g, p } = setup('normal'));
  p.pos = 1; g.moveBack(p, 3);
  assert.strictEqual(p.pos, 38);
});

test('ir preso leva o peão à casa da prisão do tabuleiro', () => {
  let { g, p } = setup('objetivos');
  g.goToJail(p);
  assert.strictEqual(p.pos, 14);
  assert.ok(p.inJail);
  ({ g, p } = setup('normal'));
  g.goToJail(p);
  assert.strictEqual(p.pos, 10);
});

test('companhia mais próxima é medida no tamanho do tabuleiro', () => {
  const { g, p } = setup('objetivos');
  p.pos = 30;
  g.applyCard(p, { e: { type: 'nearestUtil' } }, 'sorte', 0);
  assert.strictEqual(p.pos, grande.indexOf('Parque Eólico'));
});
