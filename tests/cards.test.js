'use strict';
const test = require('node:test');
const assert = require('node:assert');
const CARDS = require('../src/cards');
const BOARD = require('../public/shared/board');

const classic = BOARD.boardFor('classic');
const all = [...CARDS.sorte, ...CARDS.reves];

test('toda carta moveTo aponta a casa por nome (string)', () => {
  const moves = all.filter(c => c.e.type === 'moveTo');
  assert.ok(moves.length >= 6);
  for (const c of moves) assert.strictEqual(typeof c.e.target, 'string', c.text);
});

test('no classic todas as cartas são jogáveis', () => {
  assert.strictEqual(CARDS.deckIndexes(classic, 'sorte').length, CARDS.sorte.length);
  assert.strictEqual(CARDS.deckIndexes(classic, 'reves').length, CARDS.reves.length);
});

test('targetIndex da carta de Jericoacoara é a casa 39 no classic', () => {
  const card = CARDS.sorte.find(c => c.e.target === 'Jericoacoara');
  assert.ok(card);
  assert.strictEqual(CARDS.targetIndex(classic, card), 39);
});

test('carta cujo destino não existe no tabuleiro fica fora do baralho', () => {
  const semAldeota = { indexOf: n => (n === 'Aldeota' ? -1 : classic.indexOf(n)) };
  const idx = CARDS.deckIndexes(semAldeota, 'sorte');
  const aldeota = CARDS.sorte.findIndex(c => c.e.target === 'Aldeota');
  assert.ok(aldeota >= 0);
  assert.ok(!idx.includes(aldeota));
  assert.strictEqual(idx.length, CARDS.sorte.length - 1);
});

test('cartas que não são moveTo sempre entram no baralho', () => {
  const nada = { indexOf: () => -1 };
  const idx = CARDS.deckIndexes(nada, 'reves');
  const esperado = CARDS.reves.filter(c => c.e.type !== 'moveTo').length;
  assert.strictEqual(idx.length, esperado);
});
