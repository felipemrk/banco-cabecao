/* Dados do tabuleiro do Banco Cabeção. Usado pelo servidor (require) e pelo navegador (window.BOARD). */
(function (root) {
  const CLASSIC_GROUPS = {
    sertao: { name: "Sertão", color: "#9a5b2e", house: 50 },
    cariri: { name: "Cariri", color: "#4fbfee", house: 50 },
    serra: { name: "Serra", color: "#e0569b", house: 100 },
    oeste: { name: "Litoral oeste", color: "#f59a2f", house: 100 },
    leste: { name: "Litoral leste", color: "#e53935", house: 150 },
    fortmed: { name: "Fortaleza (médios)", color: "#f2cf2a", house: 150 },
    fortcaro: { name: "Fortaleza (caros)", color: "#2fa84f", house: 200 },
    topo: { name: "Topo do tabuleiro", color: "#2457c5", house: 200 },
  };

  const P = (name, short, emoji, group, price, rent) => ({
    type: "prop",
    name,
    short,
    emoji,
    group,
    price,
    rent,
  });
  const SORTE = { type: "sorte", name: "Sorte", short: "Sorte", emoji: "🍀" };
  const REVES = { type: "reves", name: "Revés", short: "Revés", emoji: "🌧️" };

  const CLASSIC_LIST = [
    { type: "go", name: "Início", short: "Início", emoji: "🏁" },
    P("Quixadá", "Quixadá", "🪨", "sertao", 60, [2, 10, 30, 90, 160, 250]),
    REVES,
    P("Crateús", "Crateús", "🌵", "sertao", 60, [4, 20, 60, 180, 320, 450]),
    { type: "tax", name: "Imposto de Renda", short: "Imposto", emoji: "💸" },
    {
      type: "rail",
      name: "Aeroporto de Fortaleza",
      short: "Aeroporto",
      emoji: "✈️",
      price: 200,
    },
    P("Barbalha", "Barbalha", "💦", "cariri", 100, [6, 30, 90, 270, 400, 550]),
    SORTE,
    P("Crato", "Crato", "🌳", "cariri", 100, [6, 30, 90, 270, 400, 550]),
    P(
      "Juazeiro do Norte",
      "Juazeiro",
      "⛪",
      "cariri",
      120,
      [8, 40, 100, 300, 450, 600],
    ),
    {
      type: "jail",
      name: "Preso dentro de uma comunidade no Bom Jardim",
      short: "Prisão",
      emoji: "🚔",
    },
    P("Tianguá", "Tianguá", "⛰️", "serra", 140, [10, 50, 150, 450, 625, 750]),
    { type: "util", name: "Cagece", short: "Cagece", emoji: "🚰", price: 150 },
    P(
      "Guaramiranga",
      "Guaramiranga",
      "🎷",
      "serra",
      140,
      [10, 50, 150, 450, 625, 750],
    ),
    P("Pacoti", "Pacoti", "🌲", "serra", 160, [12, 60, 180, 500, 700, 900]),
    {
      type: "rail",
      name: "Porto do Pecém",
      short: "Pecém",
      emoji: "🚢",
      price: 200,
    },
    P("Paracuru", "Paracuru", "🏄", "oeste", 180, [14, 70, 200, 550, 750, 950]),
    REVES,
    P(
      "Icaraí de Amontada",
      "Icaraí",
      "🪁",
      "oeste",
      180,
      [14, 70, 200, 550, 750, 950],
    ),
    P("Cumbuco", "Cumbuco", "⚓", "oeste", 200, [16, 80, 220, 600, 800, 1000]),
    {
      type: "parking",
      name: "Parada Livre",
      short: "Parada Livre",
      emoji: "🍹",
    },
    P(
      "Morro Branco",
      "Morro Branco",
      "🏜️",
      "leste",
      220,
      [18, 90, 250, 700, 875, 1050],
    ),
    SORTE,
    P("Caponga", "Caponga", "🌴", "leste", 220, [18, 90, 250, 700, 875, 1050]),
    P("Fortim", "Fortim", "🦐", "leste", 240, [20, 100, 300, 750, 925, 1100]),
    {
      type: "rail",
      name: "Rodoviária",
      short: "Rodoviária",
      emoji: "🚌",
      price: 200,
    },
    P(
      "Jóquei Clube",
      "Jóquei",
      "🏇",
      "fortmed",
      260,
      [22, 110, 330, 800, 975, 1150],
    ),
    P("Centro", "Centro", "🏛️", "fortmed", 260, [22, 110, 330, 800, 975, 1150]),
    {
      type: "util",
      name: "Parque Eólico",
      short: "Eólico",
      emoji: "🌬️",
      price: 150,
    },
    P(
      "Henrique Jorge",
      "H. Jorge",
      "🎓",
      "fortmed",
      280,
      [24, 120, 360, 850, 1025, 1200],
    ),
    {
      type: "gotojail",
      name: "Vá para a prisão",
      short: "Vá preso",
      emoji: "👮",
    },
    P(
      "Aldeota",
      "Aldeota",
      "🏙️",
      "fortcaro",
      300,
      [26, 130, 390, 900, 1100, 1275],
    ),
    P(
      "Meireles",
      "Meireles",
      "🏨",
      "fortcaro",
      300,
      [26, 130, 390, 900, 1100, 1275],
    ),
    REVES,
    P("Cocó", "Cocó", "🌳", "fortcaro", 320, [28, 150, 450, 1000, 1200, 1400]),
    {
      type: "rail",
      name: "Metrô de Fortaleza",
      short: "Metrô",
      emoji: "🚇",
      price: 200,
    },
    SORTE,
    P(
      "Canoa Quebrada",
      "Canoa",
      "🏝️",
      "topo",
      350,
      [35, 175, 500, 1100, 1300, 1500],
    ),
    {
      type: "profit",
      name: "Lucros ou Dividendos",
      short: "Lucros",
      emoji: "🤑",
    },
    P(
      "Jericoacoara",
      "Jeri",
      "🌅",
      "topo",
      400,
      [50, 200, 600, 1400, 1700, 2000],
    ),
  ];

  // Monta um tabuleiro a partir da lista de casas. O tamanho precisa ser múltiplo de 4:
  // os cantos ficam em 0 (início), side (prisão), 2*side (parada livre) e 3*side (vá preso).
  function defineBoard(key, GROUPS, list) {
    const SPACES = list.map((s, i) => Object.assign({}, s, { i }));
    for (const s of SPACES)
      if (s.type === "prop") s.house = GROUPS[s.group].house;
    const size = SPACES.length;
    const side = size / 4;
    const OWNABLE = SPACES.filter((s) =>
      ["prop", "rail", "util"].includes(s.type),
    ).map((s) => s.i);
    const RAILS = SPACES.filter((s) => s.type === "rail").map((s) => s.i);
    const UTILS = SPACES.filter((s) => s.type === "util").map((s) => s.i);
    const groupSpaces = (g) =>
      SPACES.filter((s) => s.group === g).map((s) => s.i);
    const indexOf = (name) => SPACES.findIndex((s) => s.name === name);
    // [linha, coluna] na grade (side + 1 linhas e colunas), com o Início no canto inferior direito.
    const gridPos = (i) => {
      const n = side + 1;
      if (i === 0) return [n, n];
      if (i < side) return [n, n - i];
      if (i === side) return [n, 1];
      if (i < 2 * side) return [n - (i - side), 1];
      if (i === 2 * side) return [1, 1];
      if (i < 3 * side) return [1, 1 + (i - 2 * side)];
      if (i === 3 * side) return [1, n];
      return [1 + (i - 3 * side), n];
    };
    const sideOf = (i) => {
      if (i % side === 0) return "corner";
      if (i < side) return "b";
      if (i < 2 * side) return "l";
      if (i < 3 * side) return "t";
      return "r";
    };
    return {
      key,
      size,
      side,
      jail: side,
      SPACES,
      GROUPS,
      OWNABLE,
      RAILS,
      UTILS,
      groupSpaces,
      indexOf,
      gridPos,
      sideOf,
    };
  }

  const BOARDS = { classic: defineBoard("classic", CLASSIC_GROUPS, CLASSIC_LIST) };
  const boardFor = (key) => {
    if (!BOARDS[key]) throw new Error("Tabuleiro desconhecido: " + key);
    return BOARDS[key];
  };
  const { GROUPS, OWNABLE, RAILS, UTILS, groupSpaces } = BOARDS.classic;
  const CLASSIC_SPACES = BOARDS.classic.SPACES;

  // evenBuild: exige construção uniforme no grupo (no Rush fica desligada).
  const MODES = {
    rush: {
      board: "classic",
      label: "Rush",
      turn: 15,
      step: 90,
      dice: 550,
      card: 1300,
      pad: 200,
      durations: [15, 30],
      evenBuild: false,
    },
    normal: {
      board: "classic",
      label: "Normal",
      turn: 45,
      step: 170,
      dice: 850,
      card: 2200,
      pad: 250,
      durations: [60, 120],
      evenBuild: true,
    },
    endless: {
      board: "classic",
      label: "Endless",
      turn: null,
      step: 170,
      dice: 850,
      card: 2200,
      pad: 250,
      durations: [0],
      evenBuild: true,
    },
  };

  const PAWNS = [
    { emoji: "🐢", name: "Tartaruga-marinha" },
    { emoji: "🦀", name: "Caranguejo" },
    { emoji: "🐦", name: "Soldadinho-do-Araripe" },
    { emoji: "🐍", name: "Cascavel" },
    { emoji: "🐐", name: "Bode" },
    { emoji: "🦎", name: "Calango" },
  ];
  const PLAYER_COLORS = [
    "#ff6b6b",
    "#4dabf7",
    "#51cf66",
    "#fcc419",
    "#cc5de8",
    "#ff922b",
  ];
  const REACTIONS = ["😂", "🔥", "😭", "👏", "💸"];

  const money = (v) =>
    "R$ " +
    Math.round(v)
      .toString()
      .replace(/\B(?=(\d{3})+(?!\d))/g, ".");

  const BOARD = {
    GROUPS,
    SPACES: CLASSIC_SPACES,
    boardFor,
    OWNABLE,
    RAILS,
    UTILS,
    groupSpaces,
    MODES,
    PAWNS,
    PLAYER_COLORS,
    REACTIONS,
    money,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = BOARD;
  else root.BOARD = BOARD;
})(typeof window !== "undefined" ? window : globalThis);
