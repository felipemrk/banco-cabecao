"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { Game } = require("../src/game");
const BOARD = require("../public/shared/board");

const grande = BOARD.boardFor("grande");
const ALDEOTA = 40; // terreno de R$ 300, casa de R$ 200
const AEROPORTO = 6; // transporte de R$ 200

// Jogo sem temporizadores, dois jogadores, partida em andamento.
// resolveLanding fica o de verdade: os testes de queda usam o fluxo real.
function setup(mode = "objetivos") {
  const g = new Game();
  g.wait = (ms, fn) => fn();
  const a = g.newPlayer("Ana", "🐢");
  const b = g.newPlayer("Bia", "🦀");
  g.s = g.freshState([a, b], mode, 60);
  g.s.order = [a.id, b.id];
  g.s.status = "playing";
  return { g, a, b };
}

// Ana (da vez) cai em Aldeota, que é de Bia, e paga o aluguel.
function landOnBia(mode = "objetivos", space = ALDEOTA) {
  const t = setup(mode);
  const { g, a, b } = t;
  g.s.props[space].owner = b.id;
  a.pos = g.board.SPACES.findIndex((sp) => sp.i === space);
  g.resolveLanding(a);
  return t;
}

const feedText = (g) => g.s.feed.map((f) => f.text).join("\n");

test("MODES: só objetivos tem trade", () => {
  assert.strictEqual(BOARD.MODES.objetivos.trade, true);
  for (const m of ["rush", "normal", "endless"])
    assert.ok(!("trade" in BOARD.MODES[m]));
});

test("salePrice: 2x sem construção, 3x o total com construção", () => {
  assert.strictEqual(BOARD.salePrice(grande.SPACES[ALDEOTA], 0), 600);
  assert.strictEqual(BOARD.salePrice(grande.SPACES[ALDEOTA], 2), 2100);
  assert.strictEqual(BOARD.salePrice(grande.SPACES[AEROPORTO], 0), 400);
  const { g } = setup();
  assert.strictEqual(g.salePrice(ALDEOTA), 600);
  g.s.props[ALDEOTA].level = 2;
  assert.strictEqual(g.salePrice(ALDEOTA), 2100);
  assert.strictEqual(g.salePrice(AEROPORTO), 400);
});

test("freshState começa com lastRent null", () => {
  const { g } = setup();
  assert.strictEqual(g.s.lastRent, null);
});

test("queda em terreno de outro registra lastRent e cobra o aluguel; no normal fica null", () => {
  const { g, a, b } = landOnBia();
  try {
    assert.deepStrictEqual(g.s.lastRent, {
      pid: a.id,
      space: ALDEOTA,
      turn: 0,
      used: false,
    });
    const rent = grande.SPACES[ALDEOTA].rent[0];
    assert.strictEqual(a.cash, 1500 - rent);
    assert.strictEqual(b.cash, 1500 + rent);
  } finally {
    g.clearTimers();
  }

  const classic = BOARD.boardFor("classic");
  const sp = classic.SPACES.find((x) => x.type === "prop");
  const n = landOnBia("normal", sp.i);
  try {
    assert.strictEqual(n.g.s.lastRent, null);
    assert.strictEqual(n.a.cash, 1500 - sp.rent[0]);
  } finally {
    n.g.clearTimers();
  }
});

test("queda em terreno hipotecado não registra lastRent", () => {
  const { g, a, b } = setup();
  g.s.props[ALDEOTA].owner = b.id;
  g.s.props[ALDEOTA].mortgaged = true;
  a.pos = ALDEOTA;
  try {
    g.resolveLanding(a);
    assert.strictEqual(g.s.lastRent, null);
  } finally {
    g.clearTimers();
  }
});

test("buyFixed sem aluguel antes devolve erro e nada muda", () => {
  const { g, a, b } = setup();
  g.s.props[ALDEOTA].owner = b.id;
  g.s.props[ALDEOTA].forSale = true;
  g.s.phase = "end";
  assert.ok(g.action(a.id, { type: "buyFixed", space: ALDEOTA }));
  assert.strictEqual(g.s.props[ALDEOTA].owner, b.id);
  assert.strictEqual(a.cash, 1500);
  delete g.s.lastRent; // save antigo
  assert.ok(g.action(a.id, { type: "buyFixed", space: ALDEOTA }));
});

test("buyFixed com forSale falso ou dinheiro insuficiente devolve erro", () => {
  const { g, a, b } = landOnBia();
  try {
    assert.ok(
      g.action(a.id, { type: "buyFixed", space: ALDEOTA }),
      "forSale ausente",
    );
    g.s.props[ALDEOTA].forSale = false;
    assert.ok(
      g.action(a.id, { type: "buyFixed", space: ALDEOTA }),
      "forSale falso",
    );
    g.s.props[ALDEOTA].forSale = true;
    a.cash = 599;
    assert.ok(
      g.action(a.id, { type: "buyFixed", space: ALDEOTA }),
      "sem dinheiro",
    );
    assert.strictEqual(g.s.props[ALDEOTA].owner, b.id);
    assert.strictEqual(g.s.lastRent.used, false);
  } finally {
    g.clearTimers();
  }
});

test("buyFixed válido: paga salePrice ao dono, leva a propriedade com as casas, marca lastRent usado", () => {
  const { g, a, b } = setup();
  const pr = g.s.props[ALDEOTA];
  pr.owner = b.id;
  pr.level = 2;
  pr.forSale = true;
  a.pos = ALDEOTA;
  try {
    g.resolveLanding(a);
    const rent = grande.SPACES[ALDEOTA].rent[2];
    const ca = a.cash,
      cb = b.cash;
    assert.strictEqual(ca, 1500 - rent);
    const fx = [];
    g.onFx = (e) => fx.push(e);
    a.cash = 3000;
    assert.strictEqual(
      g.action(a.id, { type: "buyFixed", space: ALDEOTA }),
      null,
    );
    assert.strictEqual(a.cash, 3000 - 2100);
    assert.strictEqual(b.cash, cb + 2100);
    assert.strictEqual(pr.owner, a.id);
    assert.strictEqual(pr.level, 2);
    assert.strictEqual(pr.forSale, false);
    assert.strictEqual(pr.since, 0);
    assert.strictEqual(pr.landed, -1);
    assert.strictEqual(g.s.lastRent.used, true);
    assert.ok(
      feedText(g).includes("🏷️ 🐢 Ana comprou 🏙️ Aldeota de Bia por R$ 2.100"),
    );
    assert.deepStrictEqual(
      fx.find((e) => e.type === "buy"),
      { type: "buy", id: a.id, space: ALDEOTA },
    );
    // devolve para Bia e tenta de novo no mesmo aluguel
    pr.owner = b.id;
    pr.forSale = true;
    assert.ok(
      g.action(a.id, { type: "buyFixed", space: ALDEOTA }),
      "segunda compra no mesmo aluguel",
    );
  } finally {
    g.clearTimers();
  }
});

test("buyFixed não vale com lastRent de outro turno, em fase raise, nem no modo normal", () => {
  const { g, a } = landOnBia();
  try {
    g.s.props[ALDEOTA].forSale = true;
    g.s.turnCount = 1;
    assert.ok(g.action(a.id, { type: "buyFixed", space: ALDEOTA }));
    g.s.turnCount = 0;
    g.s.phase = "raise";
    assert.ok(g.action(a.id, { type: "buyFixed", space: ALDEOTA }));
    g.s.phase = "end";
    assert.strictEqual(g.canTrade(a, ALDEOTA), null);
    g.s.mode = "normal";
    assert.ok(g.canTrade(a, ALDEOTA));
  } finally {
    g.clearTimers();
  }
});

test("dupla: buyFixed ainda vale na fase roll; depois de doRoll não vale mais", () => {
  const { g, a, b } = setup();
  g.s.props[ALDEOTA].owner = b.id;
  g.s.props[ALDEOTA].forSale = true;
  a.pos = ALDEOTA;
  g.s.extraRoll = true;
  try {
    g.resolveLanding(a);
    assert.strictEqual(g.s.phase, "roll");
    assert.strictEqual(g.canTrade(a, ALDEOTA), null);
    g.resolveLanding = () => {};
    g.doRoll(a);
    assert.strictEqual(g.s.lastRent, null);
    g.s.phase = "roll";
    assert.ok(g.action(a.id, { type: "buyFixed", space: ALDEOTA }));
  } finally {
    g.clearTimers();
  }
});

test("beginTurn zera lastRent", () => {
  const { g } = landOnBia();
  try {
    g.nextTurn();
    assert.strictEqual(g.s.lastRent, null);
  } finally {
    g.clearTimers();
  }
});

test("setSale: só o dono liga; estranho, hipotecada, fase moving e modo normal dão erro", () => {
  const { g, a, b } = setup();
  const pr = g.s.props[ALDEOTA];
  pr.owner = b.id;
  g.s.phase = "end";
  assert.strictEqual(
    g.action(b.id, { type: "setSale", space: ALDEOTA, on: true }),
    null,
    "dono fora da vez pode",
  );
  assert.strictEqual(pr.forSale, true);
  assert.ok(
    g.action(a.id, { type: "setSale", space: ALDEOTA, on: false }),
    "estranho",
  );
  assert.strictEqual(pr.forSale, true);
  assert.strictEqual(
    g.action(b.id, { type: "setSale", space: ALDEOTA, on: false }),
    null,
  );
  assert.strictEqual(pr.forSale, false);
  g.s.phase = "moving";
  assert.ok(
    g.action(b.id, { type: "setSale", space: ALDEOTA, on: true }),
    "moving",
  );
  g.s.phase = "end";
  pr.mortgaged = true;
  assert.ok(
    g.action(b.id, { type: "setSale", space: ALDEOTA, on: true }),
    "hipotecada",
  );
  assert.ok(!pr.forSale);

  const n = setup("normal");
  const sp = BOARD.boardFor("classic").SPACES.find((x) => x.type === "prop");
  n.g.s.props[sp.i].owner = n.a.id;
  n.g.s.phase = "end";
  assert.ok(n.g.action(n.a.id, { type: "setSale", space: sp.i, on: true }));
  assert.ok(!n.g.s.props[sp.i].forSale);
});

test("hipotecar, vender ao banco e falir zeram forSale", () => {
  const { g, a, b } = setup();
  g.s.turn = 1;
  g.s.phase = "end";
  for (const i of [ALDEOTA, 41, 43]) {
    g.s.props[i].owner = b.id;
    g.s.props[i].forSale = true;
  }
  assert.strictEqual(
    g.action(b.id, { type: "mortgage", space: ALDEOTA }),
    null,
  );
  assert.strictEqual(g.s.props[ALDEOTA].forSale, false);
  assert.strictEqual(g.action(b.id, { type: "sellProp", space: 41 }), null);
  assert.strictEqual(g.s.props[41].forSale, false);
  assert.strictEqual(g.s.props[41].owner, null);
  g.s.turn = 0;
  try {
    g.bankrupt(b);
    assert.strictEqual(g.s.props[43].owner, null);
    assert.strictEqual(g.s.props[43].forSale, false);
  } finally {
    g.clearTimers();
  }
  void a;
});

test("compra do banco e leilão zeram forSale", () => {
  const { g, a, b } = setup();
  g.s.props[ALDEOTA].forSale = true; // resto de um dono antigo
  g.s.pending = { space: ALDEOTA };
  g.s.phase = "buy";
  try {
    assert.strictEqual(g.action(a.id, { type: "buy" }), null);
    assert.strictEqual(g.s.props[ALDEOTA].forSale, false);
    g.s.props[41].forSale = true;
    g.s.auction = { space: 41, bid: 100, bidder: b.id, bids: 1 };
    g.closeAuction();
    assert.strictEqual(g.s.props[41].owner, b.id);
    assert.strictEqual(g.s.props[41].forSale, false);
  } finally {
    g.clearTimers();
  }
});
