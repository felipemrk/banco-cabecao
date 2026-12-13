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

// ---------- negociação (fase trade) ----------
const MEIRELES = 41; // de R$ 300
const QUIXADA = 1; // de R$ 60, casa de R$ 50
const METRO = 47; // transporte de R$ 200

// Roda o teste e sempre limpa os temporizadores reais armados por setPhase.
function run(t, fn) {
  try {
    fn(t);
  } finally {
    t.g.clearTimers();
  }
}

test("setSale só liga com on === true", () => {
  const { g, b } = setup();
  const pr = g.s.props[ALDEOTA];
  pr.owner = b.id;
  g.s.phase = "end";
  assert.strictEqual(
    g.action(b.id, { type: "setSale", space: ALDEOTA, on: "false" }),
    null,
  );
  assert.strictEqual(pr.forSale, false);
  g.action(b.id, { type: "setSale", space: ALDEOTA, on: 1 });
  assert.strictEqual(pr.forSale, false);
  g.action(b.id, { type: "setSale", space: ALDEOTA, on: true });
  assert.strictEqual(pr.forSale, true);
});

test("dívida do aluguel: levanta dinheiro e canTrade vale na fase end", () => {
  const { g, a, b } = setup();
  g.s.props[ALDEOTA].owner = b.id;
  g.s.props[QUIXADA].owner = a.id;
  a.cash = 10;
  a.pos = ALDEOTA;
  run({ g }, () => {
    g.resolveLanding(a);
    assert.strictEqual(g.s.phase, "raise");
    assert.ok(g.canTrade(a, ALDEOTA), "não negocia devendo");
    assert.strictEqual(
      g.action(a.id, { type: "sellProp", space: QUIXADA }),
      null,
    );
    assert.strictEqual(g.s.phase, "end");
    assert.strictEqual(a.cash, 10 + 60 - 26);
    assert.strictEqual(g.canTrade(a, ALDEOTA), null);
  });
});

test("dívida do aluguel: quem vai à falência deixa lastRent nulo", () => {
  const { g, a, b } = setup();
  const c = g.newPlayer("Caio", "🐙");
  g.s.players.push(c);
  g.s.order.push(c.id);
  g.s.props[ALDEOTA].owner = b.id;
  a.cash = 10;
  a.pos = ALDEOTA;
  run({ g }, () => {
    g.resolveLanding(a);
    assert.strictEqual(g.s.phase, "raise");
    assert.strictEqual(g.action(a.id, { type: "bankrupt" }), null);
    assert.strictEqual(a.bankrupt, true);
    assert.strictEqual(g.s.lastRent, null);
    assert.strictEqual(g.s.status, "playing");
  });
});

test("propValue: terreno mais construções, sem casa em transporte", () => {
  assert.strictEqual(BOARD.propValue(grande.SPACES[ALDEOTA], 0), 300);
  assert.strictEqual(BOARD.propValue(grande.SPACES[ALDEOTA], 2), 700);
  assert.strictEqual(BOARD.propValue(grande.SPACES[AEROPORTO], 0), 200);
});

test("pausa durante a negociação: resposta falha, oferta segue aberta e vale depois de unpause", () => {
  run(landOnBia(), ({ g, a, b }) => {
    assert.strictEqual(g.action(a.id, { type: "offer", space: ALDEOTA, cash: 300, prop: null }), null);
    assert.strictEqual(g.pause(), null);
    assert.ok(g.action(b.id, { type: "tradeAnswer", answer: "accept" }), "pausada");
    assert.ok(g.s.trade, "oferta continua aberta");
    assert.strictEqual(g.unpause(), null);
    assert.strictEqual(g.action(b.id, { type: "tradeAnswer", answer: "accept" }), null);
    assert.strictEqual(g.s.props[ALDEOTA].owner, a.id);
  });
});

test("valueOf: terreno mais construções", () => {
  const { g } = setup();
  assert.strictEqual(g.valueOf(ALDEOTA), 300);
  g.s.props[ALDEOTA].level = 2;
  assert.strictEqual(g.valueOf(ALDEOTA), 700);
  assert.strictEqual(g.valueOf(AEROPORTO), 200);
});

test("offer inválida devolve erro e não cria trade", () => {
  // antes do aluguel
  const s0 = setup();
  s0.g.s.props[ALDEOTA].owner = s0.b.id;
  s0.g.s.phase = "end";
  assert.ok(
    s0.g.action(s0.a.id, { type: "offer", space: ALDEOTA, cash: 300, prop: null }),
  );
  assert.strictEqual(s0.g.s.trade, null);

  run(landOnBia(), ({ g, a, b }) => {
    g.s.props[MEIRELES].owner = b.id;
    g.s.props[QUIXADA].owner = a.id;
    g.s.props[43].owner = a.id;
    g.s.props[43].mortgaged = true;
    const bad = [
      [{ space: MEIRELES, cash: 300, prop: null }, "fora da queda"],
      [{ space: ALDEOTA, cash: 299, prop: null }, "menor que o preço"],
      [{ space: ALDEOTA, cash: 5000, prop: null }, "sem dinheiro"],
      [{ space: ALDEOTA, cash: 300, prop: MEIRELES }, "propriedade de outro"],
      [{ space: ALDEOTA, cash: 0, prop: 43 }, "propriedade hipotecada"],
      [{ space: ALDEOTA, cash: 0, prop: null }, "nada oferecido"],
      [{ space: ALDEOTA, cash: 300.5, prop: null }, "valor quebrado"],
      [{ space: ALDEOTA, cash: -1, prop: QUIXADA }, "negativo"],
      [{ space: ALDEOTA, cash: 239, prop: QUIXADA }, "soma menor que o preço"],
      [{ space: ALDEOTA, cash: 300, prop: ALDEOTA }, "o próprio terreno"],
    ];
    for (const [o, why] of bad) {
      assert.ok(g.action(a.id, { type: "offer", ...o }), why);
      assert.strictEqual(g.s.trade, null, why);
    }
    assert.ok(
      g.action(b.id, { type: "offer", space: ALDEOTA, cash: 300, prop: null }),
      "o dono não oferta",
    );
    assert.strictEqual(g.s.lastRent.used, false);
    assert.strictEqual(g.s.phase, "end");
  });
});

for (const [label, terms] of [
  ["só dinheiro igual ao preço", { cash: 300, prop: null }],
  ["só propriedade", { cash: 0, prop: MEIRELES }],
  ["dinheiro e propriedade", { cash: 240, prop: QUIXADA }],
]) {
  test(`offer válida (${label}) cria trade e abre a fase trade`, () => {
    run(landOnBia(), ({ g, a, b }) => {
      g.s.props[MEIRELES].owner = a.id;
      g.s.props[QUIXADA].owner = a.id;
      assert.strictEqual(
        g.action(a.id, { type: "offer", space: ALDEOTA, ...terms }),
        null,
      );
      assert.deepStrictEqual(g.s.trade, {
        buyer: a.id,
        owner: b.id,
        space: ALDEOTA,
        stage: "offer",
        terms,
        back: "end",
      });
      assert.strictEqual(g.s.phase, "trade");
      assert.ok(g.s.deadline);
      assert.strictEqual(g.actor(), b);
      assert.strictEqual(g.s.lastRent.used, true);
      assert.ok(g.canManage(a) === false && g.canManage(b) === false);
      assert.ok(feedText(g).includes("🤝"));
      // segunda oferta na mesma queda
      assert.strictEqual(g.action(b.id, { type: "tradeAnswer", answer: "reject" }), null);
      assert.ok(
        g.action(a.id, { type: "offer", space: ALDEOTA, cash: 300, prop: null }),
      );
      assert.strictEqual(g.s.trade, null);
    });
  });
}

test("tradeAnswer accept pelo dono troca dinheiro e propriedades", () => {
  run(landOnBia(), ({ g, a, b }) => {
    const pr = g.s.props[ALDEOTA];
    pr.level = 2;
    pr.forSale = true;
    g.s.props[QUIXADA].owner = a.id;
    g.s.props[QUIXADA].level = 1;
    g.s.props[QUIXADA].forSale = true;
    g.s.turnCount = 0;
    const ca = a.cash,
      cb = b.cash;
    const fx = [];
    g.onFx = (e) => fx.push(e);
    assert.strictEqual(
      g.action(a.id, { type: "offer", space: ALDEOTA, cash: 200, prop: QUIXADA }),
      null,
    );
    assert.ok(
      g.action(a.id, { type: "tradeAnswer", answer: "accept" }),
      "o comprador não responde a própria oferta",
    );
    assert.strictEqual(g.s.phase, "trade");
    assert.strictEqual(
      g.action(b.id, { type: "tradeAnswer", answer: "accept" }),
      null,
    );
    assert.strictEqual(a.cash, ca - 200);
    assert.strictEqual(b.cash, cb + 200);
    assert.strictEqual(pr.owner, a.id);
    assert.strictEqual(pr.level, 2);
    assert.strictEqual(pr.forSale, false);
    assert.strictEqual(pr.landed, -1);
    assert.strictEqual(g.s.props[QUIXADA].owner, b.id);
    assert.strictEqual(g.s.props[QUIXADA].level, 1);
    assert.strictEqual(g.s.props[QUIXADA].forSale, false);
    assert.strictEqual(g.s.phase, "end");
    assert.strictEqual(g.s.trade, null);
    assert.deepStrictEqual(
      fx.find((e) => e.type === "buy"),
      { type: "buy", id: a.id, space: ALDEOTA },
    );
    assert.ok(
      g.action(b.id, { type: "tradeAnswer", answer: "accept" }),
      "sem negociação aberta",
    );
  });
});

test("tradeAnswer reject: nada muda e a fase volta", () => {
  run(landOnBia(), ({ g, a, b }) => {
    const ca = a.cash,
      cb = b.cash;
    g.action(a.id, { type: "offer", space: ALDEOTA, cash: 300, prop: null });
    assert.strictEqual(
      g.action(b.id, { type: "tradeAnswer", answer: "reject" }),
      null,
    );
    assert.strictEqual(a.cash, ca);
    assert.strictEqual(b.cash, cb);
    assert.strictEqual(g.s.props[ALDEOTA].owner, b.id);
    assert.strictEqual(g.s.phase, "end");
    assert.strictEqual(g.s.trade, null);
    assert.ok(g.action(b.id, { type: "tradeAnswer", answer: "talvez" }));
  });
});

for (const [label, counter] of [
  ["só dinheiro", { cash: 500, prop: null }],
  ["só propriedade", { cash: 0, prop: QUIXADA }],
  ["os dois", { cash: 100, prop: MEIRELES }],
]) {
  test(`counter (${label}): o comprador aceita com os novos termos`, () => {
    run(landOnBia(), ({ g, a, b }) => {
      g.s.props[MEIRELES].owner = a.id;
      g.s.props[QUIXADA].owner = a.id;
      g.action(a.id, { type: "offer", space: ALDEOTA, cash: 300, prop: null });
      assert.strictEqual(
        g.action(b.id, { type: "tradeAnswer", answer: "counter", ...counter }),
        null,
      );
      assert.strictEqual(g.s.trade.stage, "counter");
      assert.deepStrictEqual(g.s.trade.terms, counter);
      assert.strictEqual(g.s.phase, "trade");
      assert.strictEqual(g.actor(), a);
      assert.ok(
        g.action(a.id, { type: "tradeAnswer", answer: "counter", cash: 300 }),
        "só uma contraproposta",
      );
      assert.ok(
        g.action(b.id, { type: "tradeAnswer", answer: "accept" }),
        "o dono não responde a própria contraproposta",
      );
      const ca = a.cash,
        cb = b.cash;
      assert.strictEqual(
        g.action(a.id, { type: "tradeAnswer", answer: "accept" }),
        null,
      );
      assert.strictEqual(a.cash, ca - counter.cash);
      assert.strictEqual(b.cash, cb + counter.cash);
      assert.strictEqual(g.s.props[ALDEOTA].owner, a.id);
      if (counter.prop != null)
        assert.strictEqual(g.s.props[counter.prop].owner, b.id);
      assert.strictEqual(g.s.phase, "end");
      assert.strictEqual(g.s.trade, null);
    });
  });
}

test("counter: comprador recusa; pedidos inválidos dão erro", () => {
  run(landOnBia(), ({ g, a, b }) => {
    g.s.props[QUIXADA].owner = a.id;
    g.s.props[MEIRELES].owner = b.id;
    g.s.props[43].owner = a.id;
    g.s.props[43].mortgaged = true;
    g.action(a.id, { type: "offer", space: ALDEOTA, cash: 300, prop: null });
    const bad = [
      [{ cash: 0, prop: null }, "nada pedido"],
      [{ cash: a.cash + 1, prop: null }, "mais do que o comprador tem"],
      [{ cash: 0, prop: MEIRELES }, "propriedade que não é do comprador"],
      [{ cash: 0, prop: 43 }, "propriedade hipotecada"],
      [{ cash: -5, prop: QUIXADA }, "negativo"],
    ];
    for (const [c, why] of bad) {
      assert.ok(
        g.action(b.id, { type: "tradeAnswer", answer: "counter", ...c }),
        why,
      );
      assert.strictEqual(g.s.trade.stage, "offer", why);
    }
    // sem mínimo: contraproposta de R$ 1
    assert.strictEqual(
      g.action(b.id, { type: "tradeAnswer", answer: "counter", cash: 1 }),
      null,
    );
    const ca = a.cash;
    assert.strictEqual(
      g.action(a.id, { type: "tradeAnswer", answer: "reject" }),
      null,
    );
    assert.strictEqual(a.cash, ca);
    assert.strictEqual(g.s.props[ALDEOTA].owner, b.id);
    assert.strictEqual(g.s.phase, "end");
    assert.strictEqual(g.s.trade, null);
  });
});

for (const [label, change] of [
  ["terreno hipotecado", (g) => (g.s.props[ALDEOTA].mortgaged = true)],
  ["terreno vendido ao banco", (g) => (g.s.props[ALDEOTA].owner = null)],
  ["comprador sem dinheiro", (g, a) => (a.cash = 100)],
  ["propriedade oferecida mudou de dono", (g, a, b) => (g.s.props[QUIXADA].owner = b.id)],
  ["propriedade oferecida hipotecada", (g) => (g.s.props[QUIXADA].mortgaged = true)],
]) {
  test(`accept revalida: ${label} cancela sem trocar nada`, () => {
    run(landOnBia(), ({ g, a, b }) => {
      g.s.props[QUIXADA].owner = a.id;
      g.action(a.id, { type: "offer", space: ALDEOTA, cash: 250, prop: QUIXADA });
      change(g, a, b);
      const ca = a.cash,
        cb = b.cash;
      const owners = [ALDEOTA, QUIXADA].map((i) => g.s.props[i].owner);
      assert.strictEqual(
        g.action(b.id, { type: "tradeAnswer", answer: "accept" }),
        null,
      );
      assert.strictEqual(a.cash, ca);
      assert.strictEqual(b.cash, cb);
      assert.deepStrictEqual(
        [ALDEOTA, QUIXADA].map((i) => g.s.props[i].owner),
        owners,
      );
      assert.ok(feedText(g).includes("Negociação cancelada: algo mudou"));
      assert.strictEqual(g.s.phase, "end");
      assert.strictEqual(g.s.trade, null);
    });
  });
}

test("tempo: onTimeout na fase trade recusa e volta a fase", () => {
  run(landOnBia(), ({ g, a, b }) => {
    g.action(a.id, { type: "offer", space: ALDEOTA, cash: 300, prop: null });
    assert.strictEqual(g.s.phase, "trade");
    g.clearTimers(); // o temporizador real "disparou"
    g.onTimeout();
    assert.strictEqual(g.s.trade, null);
    assert.strictEqual(g.s.phase, "end");
    assert.strictEqual(g.s.props[ALDEOTA].owner, b.id);
    assert.ok(feedText(g).includes("⏱️"));
  });
});

test("tempo: sem relógio de turno a fase trade ainda tem prazo", () => {
  const turn = BOARD.MODES.objetivos.turn;
  BOARD.MODES.objetivos.turn = null;
  try {
    run(landOnBia(), ({ g, a }) => {
      assert.strictEqual(g.s.deadline, null);
      g.action(a.id, { type: "offer", space: ALDEOTA, cash: 300, prop: null });
      assert.strictEqual(g.s.phase, "trade");
      assert.ok(g.s.deadline);
      assert.ok(g.s.deadline - Date.now() > 29000);
    });
  } finally {
    BOARD.MODES.objetivos.turn = turn;
  }
});

test("pausa: unpause devolve o prazo cheio da fase trade", () => {
  run(landOnBia(), ({ g, a, b }) => {
    g.action(a.id, { type: "offer", space: ALDEOTA, cash: 300, prop: null });
    assert.strictEqual(g.pause(), null);
    assert.strictEqual(g.s.deadline, null);
    assert.ok(g.action(b.id, { type: "tradeAnswer", answer: "accept" }), "pausada");
    assert.strictEqual(g.unpause(), null);
    assert.strictEqual(g.s.phase, "trade");
    const left = g.s.deadline - Date.now();
    assert.ok(left > 29000 && left <= 30000, String(left));
    // respondedor desconectado: prazo curto
    g.pause();
    b.connected = false;
    g.unpause();
    assert.ok(g.s.deadline - Date.now() <= 3000);
  });
});

test("resume de partida salva na fase trade volta pausada e continua com prazo", () => {
  run(landOnBia(), ({ g, a }) => {
    g.action(a.id, { type: "offer", space: ALDEOTA, cash: 300, prop: null });
    const state = JSON.parse(JSON.stringify(g.s));
    g.clearTimers();
    const h = new Game();
    h.saved = { savedAt: Date.now(), remainingMs: null, state };
    run({ g: h }, () => {
      assert.strictEqual(h.resume(), null);
      assert.strictEqual(h.s.phase, "trade");
      h.s.players.forEach((p) => (p.connected = true));
      assert.strictEqual(h.unpause(), null);
      assert.ok(h.s.deadline - Date.now() > 29000);
      assert.strictEqual(h.s.trade.stage, "offer");
    });
  });
});

test("dupla: a negociação volta para a fase roll", () => {
  const { g, a, b } = setup();
  g.s.props[ALDEOTA].owner = b.id;
  a.pos = ALDEOTA;
  g.s.extraRoll = true;
  run({ g }, () => {
    g.resolveLanding(a);
    assert.strictEqual(g.s.phase, "roll");
    assert.strictEqual(
      g.action(a.id, { type: "offer", space: ALDEOTA, cash: 300, prop: null }),
      null,
    );
    assert.strictEqual(g.s.trade.back, "roll");
    g.action(b.id, { type: "tradeAnswer", answer: "accept" });
    assert.strictEqual(g.s.phase, "roll");
    assert.strictEqual(g.s.props[ALDEOTA].owner, a.id);
  });
});

test("objetivo: troca que completa os transportes encerra a partida", () => {
  const { g, a, b } = setup();
  for (const i of grande.RAILS) g.s.props[i].owner = i === METRO ? b.id : a.id;
  g.s.goals = {
    [a.id]: { type: "rails", n: grande.RAILS.length },
    [b.id]: { type: "cash", n: 99999 },
  };
  a.pos = METRO;
  run({ g }, () => {
    g.resolveLanding(a);
    assert.strictEqual(g.s.status, "playing");
    assert.strictEqual(
      g.action(a.id, { type: "offer", space: METRO, cash: 200, prop: null }),
      null,
    );
    g.action(b.id, { type: "tradeAnswer", answer: "accept" });
    assert.strictEqual(g.s.status, "over");
    assert.strictEqual(g.s.results[0].id, a.id);
    assert.strictEqual(g.s.results[0].won, true);
    assert.strictEqual(g.s.trade, null);
  });
});

test("falência de quem negocia cancela a negociação", () => {
  const { g, a, b } = setup();
  const c = g.newPlayer("Caio", "🐙");
  g.s.players.push(c);
  g.s.order.push(c.id);
  g.s.props[ALDEOTA].owner = b.id;
  a.pos = ALDEOTA;
  run({ g }, () => {
    g.resolveLanding(a);
    g.action(a.id, { type: "offer", space: ALDEOTA, cash: 300, prop: null });
    assert.strictEqual(g.host({ type: "remove", id: b.id }), null);
    assert.strictEqual(g.s.trade, null);
    assert.strictEqual(g.s.phase, "end");
  });
});

test("modo normal: offer e tradeAnswer devolvem erro", () => {
  const classic = BOARD.boardFor("classic");
  const sp = classic.SPACES.find((x) => x.type === "prop");
  run(landOnBia("normal", sp.i), ({ g, a, b }) => {
    assert.ok(g.action(a.id, { type: "offer", space: sp.i, cash: sp.price, prop: null }));
    assert.ok(g.action(b.id, { type: "tradeAnswer", answer: "accept" }));
    assert.strictEqual(g.s.trade, null);
  });
});
