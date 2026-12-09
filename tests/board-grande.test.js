'use strict';
const test = require('node:test');
const assert = require('node:assert');
const BOARD = require('../public/shared/board');
const CARDS = require('../src/cards');

const g = BOARD.boardFor('grande');
const props = g.SPACES.filter(s => s.type === 'prop');
const count = t => g.SPACES.filter(s => s.type === t).length;

test('grande tem 56 casas e lado 14', () => {
  assert.strictEqual(g.size, 56);
  assert.strictEqual(g.side, 14);
  assert.strictEqual(g.jail, 14);
});

test('cantos do grande: início, prisão, parada livre e vá preso', () => {
  assert.deepStrictEqual([0, 14, 28, 42].map(i => g.SPACES[i].type), ['go', 'jail', 'parking', 'gotojail']);
});

test('gridPos e sideOf do grande (grade 15x15)', () => {
  assert.deepStrictEqual(g.gridPos(0), [15, 15]);
  assert.deepStrictEqual(g.gridPos(14), [15, 1]);
  assert.deepStrictEqual(g.gridPos(28), [1, 1]);
  assert.deepStrictEqual(g.gridPos(42), [1, 15]);
  assert.deepStrictEqual(g.gridPos(55), [14, 15]);
  assert.strictEqual(g.sideOf(7), 'b');
  assert.strictEqual(g.sideOf(20), 'l');
  assert.strictEqual(g.sideOf(35), 't');
  assert.strictEqual(g.sideOf(50), 'r');
});

test('nomes únicos, exceto Mistério (que se repete)', () => {
  const names = g.SPACES.filter(s => s.type !== 'mystery').map(s => s.name);
  assert.strictEqual(new Set(names).size, names.length);
});

test('entre 11 e 12 grupos, cada um com 3 ou 4 propriedades', () => {
  const keys = [...new Set(props.map(s => s.group))];
  assert.ok(keys.length >= 11 && keys.length <= 12, 'grupos: ' + keys.length);
  for (const k of keys) {
    const n = g.groupSpaces(k).length;
    assert.ok(n === 3 || n === 4, `${k} tem ${n}`);
    assert.ok(g.GROUPS[k].color && g.GROUPS[k].house > 0, k);
  }
});

test('composição das casas especiais', () => {
  assert.strictEqual(count('rail'), 4);
  assert.strictEqual(count('util'), 2);
  assert.strictEqual(count('mystery'), 10);
  assert.strictEqual(count('sorte'), 0);
  assert.strictEqual(count('reves'), 0);
  assert.ok(g.SPACES.filter(s => s.type === 'mystery').every(s => s.name === 'Mistério'));
  assert.strictEqual(count('tax'), 1);
  assert.strictEqual(count('profit'), 1);
});

test('preços nunca diminuem dentro do grupo nem de um grupo para o seguinte', () => {
  let last = 0;
  const seen = new Set();
  for (const s of props) {
    if (seen.has(s.group)) continue;
    seen.add(s.group);
    assert.ok(s.price >= last, `${s.group} começa em ${s.price} depois de ${last}`);
    last = s.price;
  }
  for (const k of seen) {
    const ps = g.groupSpaces(k).map(i => g.SPACES[i].price);
    assert.deepStrictEqual(ps, [...ps].sort((a, b) => a - b), k);
  }
});

test('toda propriedade tem 6 valores de aluguel crescentes e custo de casa do grupo', () => {
  for (const s of props) {
    assert.strictEqual(s.rent.length, 6, s.name);
    assert.deepStrictEqual(s.rent, [...s.rent].sort((a, b) => a - b), s.name);
    assert.strictEqual(s.house, g.GROUPS[s.group].house, s.name);
  }
});

test('Jericoacoara é a propriedade mais cara e Canoa custa menos', () => {
  const jeri = g.SPACES[g.indexOf('Jericoacoara')], canoa = g.SPACES[g.indexOf('Canoa Quebrada')];
  assert.strictEqual(jeri.price, Math.max(...props.map(s => s.price)));
  assert.ok(canoa.price < jeri.price);
});

test('todas as cartas atuais são jogáveis no grande', () => {
  assert.strictEqual(CARDS.deckIndexes(g, 'sorte').length, CARDS.sorte.length);
  assert.strictEqual(CARDS.deckIndexes(g, 'reves').length, CARDS.reves.length);
});

test('modo objetivos usa o tabuleiro grande, com as regras do Normal', () => {
  const m = BOARD.MODES.objetivos;
  assert.strictEqual(m.board, 'grande');
  assert.strictEqual(m.label, 'Objetivos');
  for (const k of ['turn', 'step', 'dice', 'card', 'pad', 'evenBuild']) assert.strictEqual(m[k], BOARD.MODES.normal[k], k);
  assert.deepStrictEqual(m.durations, [60, 120]);
  assert.strictEqual(m.safeLuck, true);
  for (const k of ['rush', 'normal', 'endless']) assert.ok(!BOARD.MODES[k].safeLuck, k);
});
