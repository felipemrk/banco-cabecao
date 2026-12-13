# Fase (b): objetivos secretos — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** No modo Objetivos, cada jogador recebe um objetivo secreto sorteado (7 tipos, repetição entre jogadores permitida) e vence quem cumprir primeiro.

**Architecture:** Módulo puro novo `src/goals.js` (sorteio, texto, verificação). O `Game` guarda os objetivos em `s.goals` (id do jogador -> objetivo), nunca os coloca no `publicState()`, verifica a vitória a cada `changed()` e entrega cada objetivo só ao dono por um evento `goal` do socket. O celular mostra o objetivo em um modal; a TV não recebe nada.

**Tech Stack:** Node, Express, Socket.IO, `node:test` (`npm test`).

**Spec:** `docs/superpowers/specs/2026-12-09-modo-objetivos-design.md` (seção "Objetivos" e anti-objetivo de vazamento). Plano anterior: `docs/superpowers/plans/2026-12-09-fase-a-tabuleiro-configuravel.md`.

## Global Constraints

- Vence quem cumprir o objetivo primeiro; se dois ou mais cumprirem ao mesmo tempo, é empate entre eles; nos modos com relógio, se ninguém cumprir, vence o maior patrimônio, como hoje.
- Objetivos secretos: nenhum vazamento para a TV, para o estado enviado aos outros celulares, para o log nem na reconexão. Reconexão devolve só o objetivo do próprio jogador.
- Sem barra de progresso, nem na TV nem no celular.
- Pelo menos 6 tipos de objetivo; dois jogadores podem sortear o mesmo objetivo (decisão do usuário, 2026-12-13).
- Só o modo `objetivos` tem objetivos. Rush, Normal e Endless não mudam de comportamento.
- Partidas salvas antigas (sem `s.goals`) continuam retomando sem erro.
- Textos em português do Brasil, sem travessão.

## Review Focus

- Dois jogadores cumprem o objetivo no mesmo instante: é empate entre eles (decisão do usuário, 2026-12-13; teste na Task 2).
- Propriedade hipotecada não conta para nenhum objetivo (decisão do usuário, 2026-12-13; teste na Task 1).
- Objetivo cumprido no meio de uma dívida (`s.debt`) ou de um movimento: a vitória só vale quando a fase assenta (teste na Task 2).
- Jogador falido ou removido com objetivo cumprido não vence (teste na Task 2).
- Partida salva sem `s.goals` retoma no modo `objetivos` sem lançar erro (teste na Task 2).
- Atualizar a página (reconexão) devolve o objetivo certo e só ele (verificação manual na Task 3).

---

### Task 1: Módulo de objetivos (`src/goals.js`)

**Files:**

- Create: `src/goals.js`
- Test: `tests/goals.test.js`

**Interfaces:**

- Produces:
  - `TYPES: string[]` com exatamente: `'props'`, `'group'`, `'twoGroups'`, `'worth'`, `'cash'`, `'builds'`, `'rails'`.
  - `drawGoal(board, rnd = crypto.randomInt): { type: string, n?: number, group?: string }`. `rnd(max)` devolve inteiro em `[0, max)`.
  - `drawGoals(board, ids: string[], rnd?): { [id]: goal }`. Cada jogador sorteia sozinho; repetição é permitida.
  - `describe(goal, board): string`.
  - `isMet(goal, ctx): boolean` com `ctx = { board, props, id, cash, worth }` (`props` é `s.props`).
- Valores (decisão nossa, a calibrar jogando): `props` n=10; `worth` n=4000; `cash` n=2500; `builds` n=8; `twoGroups` n=2; `group` sorteia uma chave de `board.GROUPS`; `rails` usa `board.RAILS` inteiro.

- [ ] **Step 1: Escrever os testes em `tests/goals.test.js`** (usar `boardFor('grande')`; `rnd` falso que devolve `0` e outro que devolve `max - 1` para exercitar os extremos):
  - `TYPES.length >= 6` e todo tipo é sorteável: percorrer `rnd = k => i % k` para `i` de 0 a 50 e conferir que cada tipo aparece.
  - `drawGoals(board, ['a','b'], () => 0)` devolve dois objetivos iguais (repetição permitida) com `deepStrictEqual`.
  - `describe` devolve texto não vazio e sem `undefined` para cada tipo; `describe({type:'worth', n:4000}, board)` contém `'R$ 4.000'`; o do tipo `group` contém o nome do grupo.
  - `isMet` com `props` vazio e `cash: 1500, worth: 1500`: falso para todos os tipos sorteados (`drawGoal` com cada `rnd`).
  - `isMet` positivo, um por tipo: `props` com 10 casas do jogador; `group` com todas as casas do grupo; `twoGroups` com dois grupos completos; `worth: 4000`; `cash: 2500`; `builds` com `level` somando 8; `rails` com as 4 casas de `board.RAILS`.
  - `isMet` negativo: `props` com 10 casas das quais uma hipotecada (conta 9); `group` com uma casa do grupo hipotecada; `rails` com um transporte hipotecado; `props` com 9 casas; `group` com uma casa do grupo faltando ou de outro dono; `builds` somando 7; `rails` com 3 de 4.
- [ ] **Step 2: Rodar** `npm test`; esperado: falha (`../src/goals` não existe).
- [ ] **Step 3: Implementar `src/goals.js`** conforme Interfaces. `props` conta casas de `board.OWNABLE` com `props[i].owner === id` e `!props[i].mortgaged` (hipotecada não conta em nenhum tipo); `group` e `twoGroups` usam `board.groupSpaces(key)` com todas as casas do mesmo dono; `builds` soma `props[i].level` das casas do jogador; `rails` exige todas as de `board.RAILS`. Textos: `props` "Seja dono de N propriedades"; `group` "Complete o grupo <nome>"; `twoGroups` "Complete 2 grupos de qualquer cor"; `worth` "Chegue a <money> de patrimônio"; `cash` "Junte <money> em dinheiro"; `builds` "Tenha N construções (casas ou hotéis) nas suas propriedades"; `rails` "Seja dono de todos os transportes (N)". Usar `money` de `public/shared/board.js`.
- [ ] **Step 4: Rodar** `npm test`; esperado: tudo verde.
- [ ] **Step 5: Commit** `git add src/goals.js tests/goals.test.js && git commit -m "feat: módulo de objetivos secretos com 7 tipos"`.

---

### Task 2: Motor: sorteio, vitória e privacidade

**Files:**

- Modify: `src/game.js` (`freshState`, `start`, `publicState`, `changed`, `finish`, novos métodos; `resume` se precisar)
- Modify: `public/shared/board.js` (`MODES.objetivos.goals = true`)
- Test: `tests/game-goals.test.js`

**Interfaces:**

- Consumes: `drawGoals`, `describe`, `isMet` da Task 1.
- Produces:
  - `MODES.objetivos.goals === true`; os outros modos não têm a chave.
  - `s.goals: { [playerId]: goal }`, criado vazio em `freshState` e preenchido em `start()` só se `this.mode().goals`.
  - `Game#privateGoal(id): { text: string } | null`.
  - `Game#checkGoals(): void`, chamado no início de `changed()` quando `s.status === 'playing'`. Não faz nada se o modo não tem `goals`, se `s.paused`, se `s.debt`, ou se `s.phase === 'moving'`. reúne todos os jogadores ativos com `isMet` verdadeiro; com um, ele vence; com dois ou mais, é empate entre eles. Chama `finish(reason, winnerIds)`.
  - `finish(reason, winnerIds?: string[])`: com `winnerIds`, os vencedores vão primeiro em `s.results` (os demais seguem por patrimônio), cada um com `won: true`. Com um vencedor o log diz `🏆 Vencedor: <peão> <nome> cumpriu o objetivo: <texto>`; com vários, `🤝 Empate: <nomes> cumpriram o objetivo ao mesmo tempo`. Sem `winnerId`, comportamento atual.
  - `s.results[i]` ganha `goal: string | null` (texto do objetivo do jogador; só preenchido com a partida em `over`).
  - `publicState()` nunca contém a chave `goals` enquanto `status === 'playing'`.

- [ ] **Step 1: Escrever os testes em `tests/game-goals.test.js`** (mesmo `setup` de `tests/game-board.test.js`: `g.wait = (ms, fn) => fn()`, `g.resolveLanding = () => {}`; criar 2 jogadores com `g.newPlayer`, `g.s = g.freshState([a, b], 'objetivos', 60)`, `g.s.order = [a.id, b.id]`, `g.s.status = 'playing'`, `g.s.goals = {...}` fixados à mão quando o teste precisa de objetivo conhecido). Casos:
  - `start()` no modo `objetivos` preenche `s.goals` com uma entrada por jogador; no modo `normal` fica `{}`.
  - **Privacidade:** com a partida `playing`, `JSON.stringify(g.publicState())` não contém `"goals"` nem o texto de nenhum objetivo; `s.feed` também não; `g.privateGoal(a.id).text` é o texto do objetivo de `a` e `privateGoal(b.id)` é o de `b`; `privateGoal('inexistente')` é `null`; no modo `normal` é `null`.
  - **Vitória:** `s.goals[a.id] = {type:'cash', n:2500}`, `a.cash = 2500`, chamar `g.changed()`: `s.status === 'over'`, `s.results[0].id === a.id` e `s.results[0].won === true`, log contém `cumpriu o objetivo`.
  - **Empate:** `a` e `b` cumprem ao mesmo tempo: `over`, `results[0].won` e `results[1].won` verdadeiros, log contém `Empate`. Com só `b` cumprindo, só `b` tem `won`.
  - **Dívida e movimento:** com `a` cumprindo e `s.debt = {debtor: a.id, amount: 1}`: segue `playing`; depois de `s.debt = null` e `g.changed()`: `over`. O mesmo com `s.phase = 'moving'`.
  - **Falido/removido:** `a.bankrupt = true` com objetivo cumprido: não vence. Idem `a.removed = true`.
  - **Fim por relógio sem objetivo cumprido:** `finish('Tempo esgotado')` mantém o vencedor por patrimônio (comportamento de hoje) e `results[i].goal` traz o texto do objetivo de cada um.
  - **Modo sem objetivos:** no modo `normal`, `a.cash = 99999` e `g.changed()` não encerra a partida.
  - **Save antigo:** estado com `delete g.s.goals` no modo `objetivos`: `g.changed()`, `g.privateGoal(a.id)` e `g.checkGoals()` não lançam erro.
- [ ] **Step 2: Rodar** `npm test`; esperado: falha.
- [ ] **Step 3: Implementar** em `src/game.js`: `freshState` inclui `goals: {}`; `start()` chama `drawGoals(this.board, s.order, ...)` depois de definir `s.order` e antes de `beginTurn()`, só com `mode().goals`; `publicState()` remove `goals` (`goals: undefined`); `checkGoals`, `privateGoal` e a mudança em `finish` conforme Interfaces; ler `s.goals || {}` em todo acesso para tolerar saves antigos. Nenhum `this.log` pode mencionar objetivo antes do fim. Em `board.js`, `goals: true` só em `MODES.objetivos`.
- [ ] **Step 4: Rodar** `npm test`; esperado: tudo verde, inclusive os testes das fases anteriores.
- [ ] **Step 5: Commit** `git add -A src public/shared tests && git commit -m "feat: objetivos secretos no motor, vitória por objetivo e privacidade"`.

---

### Task 3: Entrega ao celular, telas e documentação

**Files:**

- Modify: `server.js` (`broadcast`, `bind`, helper `sendGoal`)
- Modify: `public/js/common.js` (receber `goal`, guardar em `App.goal`)
- Modify: `public/js/jogar.js` (botão e modal "Meu objetivo", tela de fim com objetivos)
- Modify: `public/js/tv.js` (tela de fim mostra o objetivo de cada jogador)
- Modify: `public/css/style.css` (estilo do botão e da carta, se preciso)
- Modify: `LEIA-ME.txt` (seção MODOS), `docs/superpowers/specs/2026-12-09-modo-objetivos-design.md` (lista dos 7 tipos e a regra de repetição)

**Interfaces:**

- Consumes: `Game#privateGoal(id)` e `s.results[i].goal` da Task 2.
- Produces: evento de socket `goal` com `{ text } | null`, enviado só ao socket cujo `socket.data.pid` é o dono. `App.goal` no front.

- [ ] **Step 1: Implementar `sendGoal(socket)` em `server.js`:** calcula `JSON.stringify(game.privateGoal(socket.data.pid))` (ou `null` sem `pid`), compara com `socket.data.lastGoal` e só emite `'goal'` se mudou. Chamar em `broadcast()` para cada socket (depois de `io.emit('state', ...)`) e ao fim de `bind()`. A TV não tem `pid`, então nunca recebe objetivo.
- [ ] **Step 2: Front do celular.** Em `common.js`, `socket.on('goal', g => { App.goal = g; App.onGoal?.forEach(f => f(g)); })`. Em `jogar.js`: botão "🎯 Meu objetivo" visível durante a partida (`s.status === 'playing'`, modo com objetivo e `App.goal` não nulo) que abre `modal(...)` com o texto; abrir o modal sozinho uma vez, quando `App.goal` chega pela primeira vez na partida. Sem barra de progresso. Em `renderOver`, mostrar abaixo de cada jogador o `goal` de `s.results`.
- [ ] **Step 3: TV.** Em `tv.js`, na tela de fim, mostrar o `goal` de cada jogador em `s.results`; durante a partida, nada de objetivo.
- [ ] **Step 4: Rodar** `npm test`; esperado: verde.
- [ ] **Step 5: Verificar no navegador** (`node server.js`, `/tv` e duas abas de `/jogar`, modo Objetivos, 2 jogadores): (a) cada celular mostra o próprio objetivo e a TV não mostra nenhum; (b) abrir DevTools > Network > WS nas duas abas e na TV e conferir que o texto do objetivo do outro jogador nunca aparece nos frames; (c) recarregar a aba de um jogador e confirmar que volta o objetivo dele; (d) reiniciar o servidor e retomar a partida salva: cada jogador recebe o próprio objetivo; (e) forçar a vitória (por exemplo, jogador com objetivo `cash`) e ver a tela de fim com os objetivos de todos; (f) iniciar uma partida Normal e confirmar que não há botão de objetivo.
- [ ] **Step 6: Documentação:** acrescentar os 7 tipos e "dois jogadores podem ter o mesmo objetivo" ao `LEIA-ME.txt`; no design, trocar a lista de tipos da seção "Objetivos" pelos 7 e marcar a fase (b) como feita.
- [ ] **Step 7: Commit** `git add -A server.js public LEIA-ME.txt docs && git commit -m "feat: entrega do objetivo secreto ao celular e telas de fim"`.
