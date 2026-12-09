# Fase (a): tabuleiro configurável e maior — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O tabuleiro passa a ser escolhido pelo modo; cartas e arte apontam casas por nome; Jeri e Canoa trocam de lugar; existe o modo "Objetivos" com tabuleiro de 56 casas (ainda jogando como o modo Normal).

**Architecture:** `public/shared/board.js` vira uma fábrica: `boardFor(chave)` devolve um objeto com casas, grupos, tamanho e funções de geometria (`gridPos`, `sideOf`). O motor (`src/game.js`) usa `this.board` em vez das constantes de módulo e do número 40 fixo. O cliente chama `useBoard(modo)` ao receber o estado. Os modos atuais continuam no tabuleiro "classic".

**Tech Stack:** Node, Express, Socket.IO, front em JS puro (sem build). Testes com `node:test` (Node 18 ou mais novo; conferir com `node --version`).

**Spec:** `docs/superpowers/specs/2026-12-09-modo-objetivos-design.md` (fase (a)).

O projeto não é um repositório git: onde um plano normal commitaria, aqui o passo é "Checkpoint" (rodar `npm test` e ver verde).

## Global Constraints

- Rush, Normal e Endless continuam jogando como hoje, no tabuleiro "classic" de 40 casas, exceto: Jeri/Canoa trocados, as casas Sorte e Revés viram Mistério e vale a trava safeLuck (decisão do usuário, depois da Task 6).
- Jeri e Canoa trocam de lugar nos dois tabuleiros: Canoa Quebrada fica na casa 37 (R$ 350, aluguéis `[35, 175, 500, 1100, 1300, 1500]`) e Jericoacoara na 39 (R$ 400, aluguéis `[50, 200, 600, 1400, 1700, 2000]`). A arte 3D e o emoji acompanham o nome.
- Tabuleiro novo: 56 casas (14 por lado), chave `grande`, modo `objetivos`.
- Cartas apontam casas por nome (`target: 'Aldeota'`), nunca por número.
- Partidas salvas de antes continuam retomando: os índices dos baralhos seguem sendo índices na lista completa de `src/cards.js`.
- Textos da interface em português do Brasil.

## Review Focus

- Trocar o modo no saguão (Normal → Objetivos → Normal): propriedades e baralhos são refeitos e nada do tabuleiro anterior sobra. Teste na Task 3.
- Carta "Avance até X" cujo X não existe no tabuleiro do modo: a carta nem entra no baralho, nunca vira `undefined`/`NaN`. Teste na Task 2.
- Cair exatamente no Início (`pos + passos === tamanho`) paga o salário uma vez; `moveTo` para a casa onde já está dá a volta inteira e paga. Teste na Task 3.
- Ir preso no tabuleiro grande leva o peão à casa 14, não à 10. Teste na Task 3.
- Tabuleiro de 15x15 no modo mini do celular: casas e peões continuam visíveis. Verificação manual na Task 5.

---

### Task 1: Tabuleiro como fábrica, geometria e a troca Jeri/Canoa

**Files:**

- Modify: `public/shared/board.js`, `package.json` (script `"test": "node --test tests/"`)
- Modify: `public/js/common.js` (só o `case 39` da arte, para `case 37`)
- Test: `tests/board.test.js` (criar)

**Interfaces:**

- Produces: `BOARD.boardFor(key: 'classic' | 'grande'): Board`, com
  `Board = { key, size, side, jail, SPACES, GROUPS, OWNABLE, RAILS, UTILS, groupSpaces(g): number[], indexOf(name: string): number /* -1 se não existe */, gridPos(i): [row, col], sideOf(i): 'corner'|'b'|'l'|'t'|'r' }`.
  `side = size / 4`; `jail = side`; os cantos ficam em `0, side, 2*side, 3*side`.
- Produces: `BOARD.MODES[x].board: string` (chave do tabuleiro; os três modos atuais valem `'classic'`).
- Mantém os exports atuais (`SPACES`, `GROUPS`, `OWNABLE`, `RAILS`, `UTILS`, `groupSpaces`) apontando para o tabuleiro classic, para o front antigo seguir funcionando até a Task 5.

- [ ] **Step 1: Escrever os testes em `tests/board.test.js`:** `classic` tem `size 40`, `side 10`, `jail 10`; `indexOf('Canoa Quebrada') === 37` com preço 350 e `rent[0] === 35`; `indexOf('Jericoacoara') === 39` com preço 400 e `rent[5] === 2000`; Jeri é a propriedade mais cara de `classic`; nomes de casas únicos; `gridPos` classic: `0→[11,11]`, `10→[11,1]`, `20→[1,1]`, `30→[1,11]`, `39→[10,11]`; `sideOf`: `5→'b'`, `15→'l'`, `25→'t'`, `35→'r'`, `10→'corner'`; `indexOf('Inexistente') === -1`.
- [ ] **Step 2:** `npm test`; esperado: falha (`boardFor` não existe).
- [ ] **Step 3:** Em `board.js`, transformar a lista atual em uma definição de tabuleiro e implementar `boardFor`. `gridPos` generaliza a fórmula atual de `common.js` trocando 10 por `side` e 11 por `side + 1`. Trocar os dados de Jeri e Canoa conforme as Global Constraints (nome, `short`, emoji acompanham o nome; preço e aluguel ficam com a casa). Em `common.js`, o `case 39` da arte vira `case 37`.
- [ ] **Step 4:** `npm test`; esperado: tudo verde. Abrir o jogo (`node server.js`, `/tv`) e conferir que o tabuleiro classic aparece igual, com Canoa na casa 37 e Jeri na 39.
- [ ] **Step 5: Checkpoint.**

### Task 2: Cartas por nome

**Files:**

- Modify: `src/cards.js`
- Test: `tests/cards.test.js` (criar)

**Interfaces:**

- Consumes: `Board.indexOf`, `Board.SPACES`.
- Produces: em `module.exports`, além de `sorte` e `reves`: `deckIndexes(board: Board, deck: 'sorte' | 'reves'): number[]` (índices na lista completa das cartas jogáveis nesse tabuleiro) e `targetIndex(board: Board, card): number` (índice da casa de um `moveTo`).

- [ ] **Step 1: Escrever os testes:** (a) toda carta `moveTo` usa `target` string; (b) `deckIndexes(classic, 'sorte').length === sorte.length` e o mesmo para `reves`; (c) `targetIndex(classic, <carta de Jeri>) === 39`; (d) com um tabuleiro falso sem `'Aldeota'` (objeto com `indexOf` que devolve -1 para ela), a carta da Aldeota não aparece em `deckIndexes`.
- [ ] **Step 2:** `npm test`; esperado: falha.
- [ ] **Step 3:** Trocar os `target` numéricos por nomes de casa exatos (`'Início'`, `'Quixadá'`, `'Aeroporto de Fortaleza'`, `'Aldeota'`, `'Metrô de Fortaleza'`, `'Jericoacoara'`), atualizar o comentário do topo do arquivo e implementar as duas funções. Cartas que não são `moveTo` sempre entram.
- [ ] **Step 4:** `npm test`; esperado: verde.
- [ ] **Step 5: Checkpoint.**

### Task 3: Motor usa o tabuleiro do modo

**Files:**

- Modify: `src/game.js`
- Test: `tests/game-board.test.js` (criar)

**Interfaces:**

- Consumes: `boardFor`, `deckIndexes`, `targetIndex`, `MODES[x].board`.
- Produces: `Game#board` (getter, `boardFor(MODES[this.s.mode].board)`).

- [ ] **Step 1: Escrever os testes** com `new Game()` (sem `savePath`), sobrescrevendo `g.wait = (ms, fn) => fn()` e `g.resolveLanding = () => {}` para não disparar temporizadores. Cada teste cria jogadores com `g.newPlayer(nome, peão)` e chama `g.freshState`:
  - `freshState(players, 'objetivos', 60)`: as chaves de `s.props` são exatamente as de `boardFor('grande').OWNABLE`; os baralhos têm só índices de `deckIndexes`.
  - Comando de modo no saguão (`g.command` ou equivalente que chama o caso `'mode'`): Normal → Objetivos → Normal reconstrói `props` e `decks` (nenhuma chave do outro tabuleiro sobra).
  - `move` no grande: `pos 54 + 4 → pos 2` e `cash + 200`; cair exatamente no Início (`pos 52 + 4 → 0`) paga uma vez; no classic: `38 + 4 → 2`.
  - `moveTo` para a casa onde já está dá a volta (`steps === size`) e paga o salário.
  - `moveBack` com `pos 1`, `n 3` dá `size - 2` nos dois tabuleiros.
  - `goToJail`: `pos === 10` no classic e `=== 14` no grande.
  - Carta "Avance até Jericoacoara" no classic leva à casa 39.
- [ ] **Step 2:** `npm test`; esperado: falha.
- [ ] **Step 3:** Em `game.js`: remover a desestruturação de módulo de `SPACES/OWNABLE/RAILS/UTILS/groupSpaces` e usar `this.board.*` em todos os pontos (`freshState`, `netWorth`, `owned`, aluguel, construção, falência, leilão, cartas); trocar os `40` (`move`, `moveTo`, `moveBack`, `nearestUtil`) por `this.board.size` e o `10` de `goToJail` por `this.board.jail`; `moveTo` de carta resolve com `targetIndex`; `freshState` monta `props` e `decks` a partir do tabuleiro do modo (os baralhos usam `deckIndexes`, que já são índices na lista completa); o caso `'mode'` refaz `props` e `decks` quando a chave do tabuleiro muda. O construtor chama `freshState([], 'normal', 60)` antes de `this.s` existir: `freshState` recebe o modo como argumento e não pode depender de `this.board`.
- [ ] **Step 4:** `npm test`; esperado: verde. Jogar uma partida curta no Rush com 2 abas em `/jogar`, conferir que tudo funciona como antes.
- [ ] **Step 5: Checkpoint.**

### Task 4: Tabuleiro "grande" e o modo Objetivos

**Files:**

- Modify: `public/shared/board.js`, `LEIA-ME.txt`
- Test: `tests/board-grande.test.js` (criar)

**Interfaces:**

- Consumes: `defineBoard` interno da Task 1.
- Produces: `boardFor('grande')` e `MODES.objetivos = { label: 'Objetivos', board: 'grande', turn: 45, step: 170, dice: 850, card: 2200, pad: 250, durations: [60, 120], evenBuild: true }`.

- [ ] **Step 1: Escrever os testes de invariantes:** `size === 56`, `side === 14`; tipos nos cantos: `0 go`, `14 jail`, `28 parking`, `42 gotojail`; nomes únicos; entre 11 e 12 grupos de propriedades, cada um com 3 ou 4 casas; 4 aeroportos/transportes (`rail`) e 2 companhias (`util`); no mínimo 6 casas de Sorte e 4 de Revés; exatamente 1 `tax` e 1 `profit`; o preço da primeira casa de cada grupo nunca diminui ao percorrer o tabuleiro; dentro de um grupo os preços não diminuem; cada grupo tem cor e custo de casa em `GROUPS`; se `Canoa Quebrada` e `Jericoacoara` existem, Canoa custa menos que Jeri; `indexOf` de todo nome citado nos `moveTo` do baralho existente OU a carta fica fora de `deckIndexes` (nada de `-1` em jogo). `MODES.objetivos.board === 'grande'` e `MODES.rush/normal/endless.board === 'classic'`.
- [ ] **Step 2:** `npm test`; esperado: falha.
- [ ] **Step 3:** Definir o tabuleiro grande: mais casas por grupo e grupos novos, com lugares do Ceará e a mesma progressão de preços e aluguéis do classic (começa em R$ 60 e passa de R$ 400 no topo; Jeri é a mais cara). Reaproveitar lugares e emojis do classic; os nomes novos ficam a seu critério. Registrar o modo em `MODES`. Acrescentar o modo e o tabuleiro grande ao `LEIA-ME.txt` (seção MODOS).
- [ ] **Step 4:** `npm test`; esperado: verde.
- [ ] **Step 5: Checkpoint.**

### Task 6: Casa Mistério e sorte sem aluguel (feita antes da Task 5)

Tipo de casa `mystery` (nome `Mistério`, só no tabuleiro grande, 10 casas no lugar de Sorte e Revés); `MODES.objetivos.safeLuck = true`; `drawCard` pula carta de Sorte que cobraria aluguel quando `safeLuck`. Testes em `tests/board-grande.test.js` e `tests/game-board.test.js`. O front (estilo e texto da casa) entra na Task 5.

### Task 5: Front desenha o tabuleiro do modo

**Files:**

- Modify: `public/js/common.js`, `public/css/style.css`, `public/js/tv.js` e `public/js/jogar.js` (só se precisarem do `useBoard`)

**Interfaces:**

- Consumes: `boardFor`, `Board.gridPos`, `Board.sideOf`.
- Produces: `useBoard(mode: string): void` em `common.js`, que reatribui `SPACES`, `GROUPS`, `OWNABLE`, `RAILS`, `UTILS`, `groupSpaces` e um `BOARD_NOW` (o `Board` atual); chamado no handler `socket.on('state', …)` antes de `App.onState`, só quando o tabuleiro do modo mudou. As constantes do topo de `common.js` viram `let`.

- [ ] **Step 1:** `gridPos`/`sideOf` de `common.js` passam a chamar `BOARD_NOW.gridPos/sideOf`; `buildBoard` usa `BOARD_NOW.size`; `animateMove` troca `+ 40) % 40` e o `guard` fixo de 45 por `BOARD_NOW.size`.
- [ ] **Step 2:** CSS: `.board` deixa de ter 9 e `12.2` fixos e passa a usar duas variáveis definidas por `buildBoard` no elemento: `--cols` (= `side - 1`) e `--span` (= `side - 1 + 3.2`). `grid-template-*` vira `repeat(var(--cols), var(--u))` e `width/height` usam `var(--span)`. A função `fit` troca o divisor `12.2` por `span`.
- [ ] **Step 3:** Arte 3D: `isoModel` troca `switch (sp.i)` por `switch (sp.name)` e cada `case N` vira o nome da casa que ocupa o N no tabuleiro classic atual (o `case 5` é `'Aeroporto de Fortaleza'`, o `37` é `'Canoa Quebrada'`, etc.; conferir cada um em `board.js`). Casas sem arte caem no emoji, como já acontece.
- [ ] **Step 4: Verificar no navegador** (Playwright ou à mão): subir `node server.js`; abrir `/tv` e duas abas de `/jogar`. Conferir: (a) Normal desenha o tabuleiro de 11x11 igual ao de antes, com a arte certa em Canoa e Jeri; (b) Objetivos desenha 15x15 com casas, peões e dados visíveis na TV (3D e plano) e no mini do celular; (c) trocar o modo no saguão de um para o outro e iniciar a partida não deixa o tabuleiro do outro modo na tela; (d) um peão dá a volta inteira sem travar; (e) uma carta "Avance até Jericoacoara" leva o peão à casa certa no Normal.
- [ ] **Step 5:** `npm test` verde. Checkpoint.
