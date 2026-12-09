'use strict';
const test = require('node:test');
const assert = require('node:assert');
const BOARD = require('../public/shared/board');

const classic = () => BOARD.boardFor('classic');
const at = (b, name) => b.SPACES[b.indexOf(name)];

test('classic tem 40 casas, lado 10 e prisão na casa 10', () => {
  const b = classic();
  assert.strictEqual(b.size, 40);
  assert.strictEqual(b.side, 10);
  assert.strictEqual(b.jail, 10);
});

test('Canoa Quebrada ocupa a casa 37 por R$ 350', () => {
  const b = classic();
  assert.strictEqual(b.indexOf('Canoa Quebrada'), 37);
  assert.strictEqual(at(b, 'Canoa Quebrada').price, 350);
  assert.strictEqual(at(b, 'Canoa Quebrada').rent[0], 35);
});

test('Jericoacoara ocupa a casa 39 por R$ 400 e é a propriedade mais cara', () => {
  const b = classic();
  assert.strictEqual(b.indexOf('Jericoacoara'), 39);
  const jeri = at(b, 'Jericoacoara');
  assert.strictEqual(jeri.price, 400);
  assert.strictEqual(jeri.rent[5], 2000);
  const max = Math.max(...b.SPACES.filter(s => s.type === 'prop').map(s => s.price));
  assert.strictEqual(jeri.price, max);
});

test('nomes de casas são únicos (exceto Mistério, que se repete)', () => {
  const names = classic().SPACES.filter(s => s.type !== 'mystery').map(s => s.name);
  assert.strictEqual(new Set(names).size, names.length);
});

test('indexOf devolve -1 para nome inexistente', () => {
  assert.strictEqual(classic().indexOf('Inexistente'), -1);
});

test('gridPos do classic', () => {
  const b = classic();
  assert.deepStrictEqual(b.gridPos(0), [11, 11]);
  assert.deepStrictEqual(b.gridPos(10), [11, 1]);
  assert.deepStrictEqual(b.gridPos(20), [1, 1]);
  assert.deepStrictEqual(b.gridPos(30), [1, 11]);
  assert.deepStrictEqual(b.gridPos(39), [10, 11]);
});

test('sideOf do classic', () => {
  const b = classic();
  assert.strictEqual(b.sideOf(5), 'b');
  assert.strictEqual(b.sideOf(15), 'l');
  assert.strictEqual(b.sideOf(25), 't');
  assert.strictEqual(b.sideOf(35), 'r');
  assert.strictEqual(b.sideOf(10), 'corner');
});

test('exports antigos continuam apontando para o classic', () => {
  assert.strictEqual(BOARD.SPACES.length, 40);
  assert.strictEqual(BOARD.SPACES, classic().SPACES);
});

test('os modos atuais usam o tabuleiro classic', () => {
  for (const k of ['rush', 'normal', 'endless']) assert.strictEqual(BOARD.MODES[k].board, 'classic');
});

test('todo modo tem ícone e rótulo para os cartões da TV e do celular', () => {
  for (const [k, m] of Object.entries(BOARD.MODES)) {
    assert.ok(m.icon && m.label, k);
  }
});

test('classic também usa a casa Mistério no lugar de Sorte e Revés', () => {
  const b = classic();
  assert.strictEqual(b.SPACES.filter(s => s.type === 'mystery').length, 6);
  assert.strictEqual(b.SPACES.filter(s => s.type === 'sorte' || s.type === 'reves').length, 0);
  assert.ok(b.SPACES.filter(s => s.type === 'mystery').every(s => s.name === 'Mistério'));
});

test('todos os modos têm a trava de sorte sem aluguel (safeLuck)', () => {
  for (const [k, m] of Object.entries(BOARD.MODES)) assert.strictEqual(m.safeLuck, true, k);
});
