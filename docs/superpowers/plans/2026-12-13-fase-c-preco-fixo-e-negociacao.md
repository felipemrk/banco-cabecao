# Fase (c): preço fixo e negociação — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** No modo Objetivos, quem cai em terreno de outro jogador paga o aluguel e depois pode comprar por preço fixo (se o dono ativou) ou fazer uma oferta que o dono aceita, recusa ou contrapropõe.

**Architecture:** Regras novas no `Game` ligadas só ao modo `objetivos` (flag `MODES.objetivos.trade`). Uma nova fase de turno, `trade`, segura o jogo enquanto o outro jogador responde, no mesmo estilo das fases `raise` e `auction`. O estado da negociação (`s.trade`) é público. A tela do celular ganha o interruptor "à venda", os botões de compra e oferta, e o cartão de resposta.

**Tech Stack:** Node, Express, Socket.IO, `node:test` (`npm test`).

**Spec:** `docs/superpowers/specs/2026-12-09-modo-objetivos-design.md` (seções "Compra de terreno livre", "Cair em terreno de outro", "Preço fixo", "Negociação"). Plano anterior: `docs/superpowers/plans/2026-12-13-fase-b-objetivos-secretos.md`.

## Global Constraints

- Só o modo `objetivos` tem preço fixo e negociação (`MODES.objetivos.trade = true`). Rush, Normal e Endless não mudam; ações novas nesses modos devolvem erro.
- O aluguel é sempre pago antes. Compra por preço fixo e oferta só existem depois que o aluguel daquela queda foi cobrado.
- Preço fixo: terreno sem construção custa 2x o preço original; com construção custa 3x o valor total (terreno mais construções). Exemplo: terreno 300 mais 2 casas de 200 vale 700, então 2.100. Sem faixa livre: o dono só liga ou desliga.
- Negociação: uma oferta por vez por terreno. O comprador oferece dinheiro, uma propriedade dele, ou os dois. O valor oferecido (dinheiro mais o valor da propriedade oferecida) tem de ser pelo menos o preço original do terreno. O dono aceita, recusa ou faz contraproposta; na contraproposta ele escolhe uma propriedade do comprador, um valor, ou os dois, ou só um dos dois.
- Preço fixo e negociação não podem travar a partida: a resposta tem tempo limite e a partida volta ao normal.
- Partidas salvas antigas (sem `forSale`, `lastRent` ou `trade`) continuam retomando sem erro.
- Textos em português do Brasil, sem travessão.

## Review Focus

- Comprar ou ofertar antes de pagar o aluguel, ou fora da queda que cobrou o aluguel (teste na Task 1 e na Task 2).
- Propriedade vendida, hipotecada ou trocada de dono entre a oferta e a resposta: a aceitação revalida tudo e cancela se mudou (teste na Task 2).
- Quem deve responder está desconectado ou não responde, inclusive no modo sem relógio de turno: a oferta é recusada sozinha e a partida segue (teste na Task 2).
- Pausar e retomar durante uma negociação: o tempo de resposta volta correto (teste na Task 2).
- Dupla nos dados: depois de pagar aluguel numa dupla, a fase volta para `roll` e a compra ou oferta ainda vale até o próximo lançamento (teste na Task 1 e na Task 2).
- Falência ou venda ao banco limpam o interruptor `forSale` da propriedade (teste na Task 1).
- Vitória por objetivo que acontece por causa de uma troca (teste na Task 2).

---

### Task 1: Preço fixo (interruptor, compra e queda com aluguel)

**Files:**

- Modify: `public/shared/board.js` (`MODES.objetivos.trade = true`)
- Modify: `src/game.js` (`resolveLanding`, `doRoll`, `beginTurn`, `manage`, `buy`, `closeAuction`, `bankrupt`/`liquidate`, `action`, novos métodos)
- Test: `tests/game-trade.test.js` (novo; mesmo `setup` de `tests/game-goals.test.js`)

**Interfaces:**

- Produces:
  - `MODES.objetivos.trade === true`; os outros modos não têm a chave.
  - `props[i].forSale?: boolean` (ausente vale falso). Volta a falso sempre que o dono muda (compra, leilão, venda ao banco, falência, troca) e quando a propriedade é hipotecada.
  - `Game#salePrice(i): number`: sem construção `2 * price`; com `level > 0`, `3 * (price + house * level)`.
  - `s.lastRent: { pid: string, space: number, turn: number, used: boolean } | null`. Criado em `resolveLanding` logo antes de `charge` do aluguel, só se `mode().trade` e a propriedade não está hipotecada. Zerado (`null`) em `doRoll` (início) e `beginTurn`.
  - `Game#canTrade(p, space): string | null`: devolve o motivo do erro ou `null` se `p` pode comprar ou ofertar agora. Regras: `mode().trade`; `p` é o jogador da vez; `s.phase` é `'roll'` ou `'end'`; `s.lastRent` existe com `pid === p.id`, `space` igual, `turn === (s.turnCount || 0)` e `!used`; a propriedade ainda tem dono diferente de `p`, não está hipotecada.
  - Ações em `action(pid, a)`: `{type:'setSale', space:number, on:boolean}` e `{type:'buyFixed', space:number}`.
    - `setSale`: só o dono; `mode().trade`; não hipotecada; jogo não pausado; vale em qualquer fase exceto `'moving'`. Erros em português.
    - `buyFixed`: exige `canTrade` nulo, `forSale` verdadeiro, `p.cash >= salePrice`. Passa dinheiro para o dono, a propriedade para `p` mantendo `level`, `forSale=false`, `since=s.turnCount`, `landed=-1`; `s.lastRent.used = true`; log `🏷️ <peão> <nome> comprou <emoji> <casa> de <dono> por <valor>` e `onFx({type:'buy', id, space})`; depois `changed()`.

- [ ] **Step 1: Escrever os testes em `tests/game-trade.test.js`** (modo `objetivos`, 2 jogadores, `props` montadas à mão, `g.wait = (ms, fn) => fn()`; para a queda real chamar `g.resolveLanding` com `p.pos` na casa e dinheiro suficiente):
  - `salePrice`: casa sem construção de R$ 300 devolve 600; casa de R$ 300 com 2 casas de R$ 200 devolve 2100; transporte de R$ 200 devolve 400.
  - Queda em terreno de outro com `mode().trade`: `s.lastRent` fica `{pid, space, turn, used:false}` e o aluguel foi cobrado; em modo `normal` fica `null`.
  - `buyFixed` antes de qualquer aluguel (sem `lastRent`) devolve erro e nada muda; com `forSale` falso devolve erro; com dinheiro insuficiente devolve erro.
  - `buyFixed` válido: dinheiro muda no valor de `salePrice`, dono troca, `level` e `forSale=false`, `lastRent.used=true`, e uma segunda compra no mesmo `lastRent` devolve erro.
  - `buyFixed` com `lastRent.turn` de turno anterior devolve erro. Com `s.phase = 'raise'` devolve erro.
  - Dupla: depois do aluguel, com `s.phase = 'roll'`, `buyFixed` ainda vale; depois de `doRoll` (que zera `lastRent`) não vale.
  - `setSale`: só o dono liga; estranho recebe erro; hipotecada recebe erro; hipotecar uma propriedade `forSale` zera o interruptor; `sellProp` ao banco e falência (`bankrupt`) zeram `forSale` das propriedades que mudam de dono; em modo `normal` devolve erro.
- [ ] **Step 2: Rodar** `npm test`; esperado: falha.
- [ ] **Step 3: Implementar** conforme Interfaces. Procurar todas as atribuições `.owner =` em `src/game.js` (`grep -n "\.owner =" src/game.js`) e zerar `forSale` em cada uma. Ler `s.lastRent` e `props[i].forSale` com tolerância a ausência (saves antigos). `freshState` inclui `lastRent: null`. Em `public/shared/board.js`, `trade: true` só em `MODES.objetivos`. Cuidado: um formatador roda depois de Edit/Write e pode reformatar o arquivo inteiro; confira `git diff --stat` e refaça com script se o diff ficar enorme.
- [ ] **Step 4: Rodar** `npm test`; esperado: tudo verde.
- [ ] **Step 5: Commit** `git add -A src public/shared tests && git commit -m "feat: preço fixo no modo Objetivos"`.

---

### Task 2: Negociação (fase `trade`)

**Files:**

- Modify: `src/game.js` (`action`, `actor`, `onTimeout`, `unpause`, `pause`/`resume` se precisar, novos métodos)
- Test: `tests/game-trade.test.js` (acrescentar)

**Interfaces:**

- Consumes: `canTrade`, `salePrice`, `s.lastRent` da Task 1.
- Produces:
  - Constante `TRADE_SECS = 30`.
  - `s.trade: null | { buyer: string, owner: string, space: number, stage: 'offer' | 'counter', terms: { cash: number, prop: number | null }, back: 'roll' | 'end' }`. `terms` é o que o comprador entrega ao dono se for aceito. Em `stage:'offer'` quem propôs foi o comprador e quem responde é o dono; em `stage:'counter'` quem propôs foi o dono e quem responde é o comprador.
  - Fase `'trade'`: `setPhase('trade', TRADE_SECS)`, mesmo com `turn` nulo (modo sem relógio de turno). `actor()` devolve quem deve responder. `canManage` continua falso nessa fase. Em `onTimeout`, `case 'trade'` equivale a recusar. Em `unpause` (e na retomada de `resume`), a fase `trade` volta com `TRADE_SECS` (ou `AWAY_SECS` se o respondedor está desconectado).
  - `Game#valueOf(i): number`: `price + house * level` da casa (terreno mais construções), usado para medir a propriedade oferecida.
  - Ações em `action(pid, a)`:
    - `{type:'offer', space:number, cash:number, prop:number|null}`: exige `canTrade` nulo. `cash` inteiro entre 0 e `p.cash`; `prop` nulo ou uma propriedade de `p`, não hipotecada, diferente de `space`; ao menos um dos dois preenchido; `cash + (prop == null ? 0 : valueOf(prop)) >= SPACES[space].price`. Cria `s.trade` (stage `offer`, `back = s.phase`), `s.lastRent.used = true`, log da proposta, `setPhase('trade', TRADE_SECS)`.
    - `{type:'tradeAnswer', answer:'accept'|'reject'|'counter', cash?:number, prop?:number|null}`: só o respondedor. `counter` só vale em `stage:'offer'` (o dono); exige ao menos um dos dois (`cash > 0` ou `prop` de propriedade do comprador não hipotecada) com `cash <= buyer.cash`; troca `terms`, `stage='counter'`, `setPhase('trade', TRADE_SECS)`. Em `stage:'counter'` o respondedor (comprador) só pode `accept` ou `reject`.
  - `accept` revalida tudo: o dono do terreno continua sendo `trade.owner` e ele não está hipotecado; o comprador tem o dinheiro de `terms.cash`; `terms.prop`, se houver, ainda é do comprador e não está hipotecada. Se algo mudou, cancela com o log `Negociação cancelada: algo mudou` (nenhuma troca). Se está tudo certo: dinheiro do comprador para o dono, `terms.prop` do comprador para o dono, terreno para o comprador mantendo `level`, `forSale=false` nas propriedades que mudaram de dono, `since=s.turnCount`, `landed=-1`, log, `onFx({type:'buy', ...})`. Em todos os desfechos: `s.trade = null`, `setPhase(trade.back)`.
  - Toda troca que muda dono passa por `changed()`, então `checkGoals` vale.

- [ ] **Step 1: Escrever os testes** (mesmo `setup`; para a fase `trade` usar `g.setPhase` real e conferir `g.s.phase`):
  - `offer`: antes do aluguel, fora da queda, com valor menor que o preço original, sem dinheiro, com propriedade que não é do comprador, com propriedade hipotecada, com `cash=0` e `prop=null`: todos devolvem erro e `s.trade` continua `null`.
  - `offer` válida só com dinheiro igual ao preço original, só com propriedade, e com os dois: cria `s.trade` com `stage:'offer'`, `s.phase === 'trade'`, `lastRent.used`; uma segunda oferta na mesma queda devolve erro.
  - `tradeAnswer accept` pelo dono: troca de dinheiro e propriedades confere, `level` do terreno é mantido, `forSale` zerado, `s.phase` volta para `back`, `s.trade` nulo. Quem não é o respondedor recebe erro.
  - `reject`: nada muda, fase volta, `s.trade` nulo.
  - `counter`: dono pede só dinheiro, só propriedade do comprador, e os dois; vira `stage:'counter'`, o comprador responde com `accept` (troca com os novos `terms`) e com `reject`; `counter` em `stage:'counter'` devolve erro; `counter` pedindo propriedade que não é do comprador devolve erro.
  - **Revalidação:** entre a oferta e a resposta, hipotecar o terreno, vender ao banco, ou tirar dinheiro do comprador: `accept` cancela sem trocar nada e volta a fase.
  - **Tempo:** `g.onTimeout()` na fase `trade` equivale a recusar e volta a fase; com modo sem relógio de turno (`MODES.objetivos.turn` nulo em um modo de teste, ou forçando `turnSecs`), o `setPhase('trade')` ainda arma o temporizador (`g.s.deadline` não nulo).
  - **Pausa:** `pause()` durante `trade` e `unpause()` restauram o prazo da fase com `TRADE_SECS`.
  - **Dupla:** com `back === 'roll'` (dupla), a fase volta para `roll`.
  - **Objetivo:** troca que faz o comprador cumprir um objetivo `rails` encerra a partida com ele vencedor.
  - Em modo `normal`, `offer` e `tradeAnswer` devolvem erro.
- [ ] **Step 2: Rodar** `npm test`; esperado: falha.
- [ ] **Step 3: Implementar** conforme Interfaces. Revisar todos os pontos que listam fases (`canManage`, `actor`, `onTimeout`, `unpause`, `resume`, `checkGoals` não precisa mudar). Cuidado com o formatador (conferir `git diff --stat`).
- [ ] **Step 4: Rodar** `npm test`; esperado: tudo verde.
- [ ] **Step 5: Commit** `git add -A src tests && git commit -m "feat: negociação de terrenos no modo Objetivos"`.

---

### Task 3: Telas do celular e da TV, e documentação

**Files:**

- Modify: `public/js/jogar.js` (interruptor "À venda", botões depois do aluguel, cartão de resposta, formulário de oferta e de contraproposta)
- Modify: `public/js/tv.js` (faixa com a negociação em andamento)
- Modify: `public/js/common.js` e `public/css/style.css` (se precisar)
- Modify: `LEIA-ME.txt` (seção MODOS), `docs/superpowers/specs/2026-12-09-modo-objetivos-design.md` (marcar a fase (c) como feita e registrar as regras fechadas)

**Interfaces:**

- Consumes: `s.trade`, `s.lastRent`, `props[i].forSale`, `salePrice(i)` (calcular igual no cliente a partir de `board.SPACES[i].price/house` e `level`, ou o servidor expõe `salePrice` por propriedade em `publicState`; escolher o mais simples e testar), e as ações `setSale`, `buyFixed`, `offer`, `tradeAnswer`.
- Produces: nada que outras tarefas usem.

- [ ] **Step 1: Interruptor do dono.** Na tela de detalhe da propriedade (a que já tem construir e hipotecar), mostrar para o dono, só no modo com `trade`, o interruptor "Vender por R$ X" ligado a `setSale`. X é o preço fixo (2x ou 3x). Escondido quando hipotecada.
- [ ] **Step 2: Depois do aluguel.** Para o jogador da vez, quando `s.lastRent` aponta para ele, não está usado e a fase é `roll` ou `end`, mostrar dois botões na barra de ações: "Comprar por R$ X" (só se o terreno está à venda e ele tem o dinheiro) e "Fazer oferta". "Fazer oferta" abre um formulário: valor em dinheiro, e lista das propriedades dele (não hipotecadas) para escolher uma ou nenhuma, com o aviso "valor mínimo: R$ <preço original>" e botão desabilitado enquanto o valor total é menor que o mínimo.
- [ ] **Step 3: Resposta.** Para quem deve responder (`s.trade` e `actor`), mostrar um cartão com a proposta em português ("Ana oferece R$ 300 e Crato por Quixadá") e, para o dono, os botões Aceitar, Recusar e Contraproposta (formulário com valor em dinheiro e lista das propriedades do comprador, ambos opcionais, ao menos um); para o comprador numa contraproposta, só Aceitar e Recusar. Mostrar o tempo que falta (`s.deadline`), como nas outras fases. Quem não participa vê só uma linha de status.
- [ ] **Step 4: TV.** Uma faixa discreta com "Ana negocia Quixadá com Beto" enquanto `s.trade` existe, e o desfecho aparece pelo log que já existe.
- [ ] **Step 5: Rodar** `npm test`; esperado: verde.
- [ ] **Step 6: Verificar no navegador** (`NO_TUNNEL=1 NO_BROWSER=1 node server.js` com `PORT` e `SAVE_PATH` temporários, TV e 2 celulares no modo Objetivos): (a) dono liga "Vender", outro jogador cai, paga aluguel, vê "Comprar por R$ X" com o valor certo (2x ou 3x) e compra; (b) outra queda, "Fazer oferta" com valor abaixo do mínimo fica bloqueado, com valor certo o dono vê o cartão; aceitar troca os donos; (c) recusar e contraproposta pedindo propriedade; o comprador aceita ou recusa; (d) deixar o tempo acabar: a oferta é recusada e o turno continua; (e) em Normal nenhum botão novo aparece. Registrar o que NÃO foi possível verificar.
- [ ] **Step 7: Documentação e commit:** seção MODOS do `LEIA-ME.txt` com as regras de preço fixo e negociação; no design, marcar a fase (c) como feita. `git add -A public LEIA-ME.txt docs && git commit -m "feat: telas de preço fixo e negociação"`.
