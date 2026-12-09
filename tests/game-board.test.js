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

// ---------- Mistério e sorte sem aluguel ----------
function comOutroJogador(mode) {
  const { g, p } = setup(mode);
  const q = g.newPlayer('Bia', '🦀');
  g.s.players.push(q);
  return { g, p, q };
}
const cartaDe = (deck, target) => CARDS[deck].findIndex(c => c.e.target === target);
const dinheiro = deck => CARDS[deck].findIndex(c => c.e.type === 'money' && c.e.amount > 0);
// Põe a carta no topo do baralho (seguida de uma carta de dinheiro) e tira uma carta.
function tirar(g, p, deck, idx) {
  g.s.decks[deck] = [idx, dinheiro(deck), ...g.s.decks[deck].filter(i => i !== idx && i !== dinheiro(deck))];
  const aplicadas = [];
  g.applyCard = (pl, card) => aplicadas.push(card);
  g.drawCard(p, deck);
  return aplicadas;
}

test('casa Mistério sorteia o baralho de Sorte ou o de Revés', () => {
  const { g, p } = setup('objetivos');
  const mist = grande.SPACES.findIndex(s => s.type === 'mystery');
  g.s.status = 'playing';
  p.pos = mist;
  const decks = new Set();
  g.drawCard = (pl, deck) => decks.add(deck);
  for (let n = 0; n < 200; n++) Game.prototype.resolveLanding.call(g, p);
  assert.deepStrictEqual([...decks].sort(), ['reves', 'sorte']);
});

test('com safeLuck, carta de Sorte para propriedade de outro jogador é pulada e fica no baralho', () => {
  const { g, p, q } = comOutroJogador('objetivos');
  const jeri = cartaDe('sorte', 'Jericoacoara');
  g.s.props[grande.indexOf('Jericoacoara')].owner = q.id;
  const aplicadas = tirar(g, p, 'sorte', jeri);
  assert.strictEqual(aplicadas.length, 1);
  assert.notStrictEqual(aplicadas[0].e.target, 'Jericoacoara');
  assert.ok(g.s.decks.sorte.includes(jeri));
});

test('com safeLuck, a carta sai se a propriedade é livre, é do próprio jogador ou está hipotecada', () => {
  const jeri = cartaDe('sorte', 'Jericoacoara');
  const i = grande.indexOf('Jericoacoara');
  let { g, p, q } = comOutroJogador('objetivos');
  assert.strictEqual(tirar(g, p, 'sorte', jeri)[0].e.target, 'Jericoacoara');
  ({ g, p, q } = comOutroJogador('objetivos'));
  g.s.props[i].owner = p.id;
  assert.strictEqual(tirar(g, p, 'sorte', jeri)[0].e.target, 'Jericoacoara');
  ({ g, p, q } = comOutroJogador('objetivos'));
  g.s.props[i].owner = q.id; g.s.props[i].mortgaged = true;
  assert.strictEqual(tirar(g, p, 'sorte', jeri)[0].e.target, 'Jericoacoara');
});

test('com safeLuck, a companhia mais próxima de outro dono bloqueia a carta, mas só se for a mais próxima', () => {
  const util = CARDS.sorte.findIndex(c => c.e.type === 'nearestUtil');
  let { g, p, q } = comOutroJogador('objetivos');
  p.pos = 30; // a mais próxima é o Parque Eólico
  g.s.props[grande.indexOf('Parque Eólico')].owner = q.id;
  assert.notStrictEqual(tirar(g, p, 'sorte', util)[0].e.type, 'nearestUtil');
  ({ g, p, q } = comOutroJogador('objetivos'));
  p.pos = 30;
  g.s.props[grande.indexOf('Cagece')].owner = q.id; // a outra, mais longe
  assert.strictEqual(tirar(g, p, 'sorte', util)[0].e.type, 'nearestUtil');
});

test('Revés não tem a trava: a carta de Quixadá sai mesmo com dono', () => {
  const { g, p, q } = comOutroJogador('objetivos');
  g.s.props[grande.indexOf('Quixadá')].owner = q.id;
  assert.strictEqual(tirar(g, p, 'reves', cartaDe('reves', 'Quixadá'))[0].e.target, 'Quixadá');
});

test('o Normal também pula a carta de Sorte que cobraria aluguel', () => {
  const { g, p, q } = comOutroJogador('normal');
  g.s.props[classic.indexOf('Jericoacoara')].owner = q.id;
  const aplicadas = tirar(g, p, 'sorte', cartaDe('sorte', 'Jericoacoara'));
  assert.notStrictEqual(aplicadas[0].e.target, 'Jericoacoara');
});

test('casa Mistério sorteia os dois baralhos também no classic', () => {
  const { g, p } = setup('normal');
  p.pos = classic.SPACES.findIndex(s => s.type === 'mystery');
  g.s.status = 'playing';
  const decks = new Set();
  g.drawCard = (pl, deck) => decks.add(deck);
  for (let n = 0; n < 200; n++) Game.prototype.resolveLanding.call(g, p);
  assert.deepStrictEqual([...decks].sort(), ['reves', 'sorte']);
});

// ---------- achados da revisão independente ----------
test('ir preso anima o peão até a prisão do tabuleiro, não até a casa 10', () => {
  for (const [mode, jail] of [['objetivos', 14], ['normal', 10]]) {
    const { g, p } = setup(mode);
    const fxs = [];
    g.onFx = fx => fxs.push(fx);
    p.pos = 42 % g.board.size;
    g.goToJail(p);
    const mv = fxs.find(f => f.type === 'move' && f.how === 'jump');
    assert.ok(mv, mode);
    assert.strictEqual(mv.to, jail, mode);
  }
});

test('com safeLuck, a carta pulada vai para o fundo do baralho (não fica no topo para o dono)', () => {
  const { g, p, q } = comOutroJogador('objetivos');
  const jeri = cartaDe('sorte', 'Jericoacoara');
  g.s.props[grande.indexOf('Jericoacoara')].owner = q.id;
  tirar(g, p, 'sorte', jeri);
  assert.ok(g.s.decks.sorte.includes(jeri));
  assert.notStrictEqual(g.s.decks.sorte[0], jeri);
});

test('comando de modo recusa nomes que não são modos (constructor, toString)', () => {
  const { g } = setup('normal');
  for (const nome of ['constructor', 'toString', '__proto__', 'nada']) {
    assert.strictEqual(g.host({ type: 'mode', mode: nome }), 'Modo inválido', nome);
    assert.strictEqual(g.s.mode, 'normal', nome);
  }
});

test('publicState funciona no tabuleiro grande', () => {
  const { g, p } = setup('objetivos');
  const pub = g.publicState();
  assert.strictEqual(pub.players[0].worth, START_CASH);
  assert.strictEqual(pub.mode, 'objetivos');
});
