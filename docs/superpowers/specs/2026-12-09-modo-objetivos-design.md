# Banco Cabeção: modo "Objetivos" (design)

Data: 2026-12-09. Tamanho: projeto, em 4 fases jogáveis. Status: aguardando aprovação.

## Intenção e porquê

Expandir o jogo para além do Banco Imobiliário clássico, com identidade própria, e abrir a possibilidade de ele virar um jogo à parte no futuro. O modo novo mistura o motor atual (aluguel, prisão, cartas, falência) com a ideia do War: cada jogador recebe um objetivo secreto e a partida vira uma corrida, em vez de "sobrar sem falir" ou "maior patrimônio no relógio".

O motivo exato (o que falta ou enjoa no jogo atual) o usuário não detalhou. O modo foi descrito como "o jogo atual com tabuleiro maior, objetivos e algumas regras novas".

## Objetivos, não-objetivos, anti-objetivos

Objetivos:

- Novo modo de jogo ao lado de Rush, Normal e Endless, sem alterar o comportamento deles.
- Tabuleiro maior, com mais casas por grupo e grupos novos.
- Objetivo secreto por jogador; vence quem cumprir primeiro.
- Compra de terreno de outro jogador (preço fixo e negociação).
- Identidade visual própria.

Não-objetivos:

- Compra à distância de terreno livre (não existe).
- Separar o projeto em outro jogo agora.
- Mexer nos modos existentes além da correção Jeri/Canoa e do que for preciso para o tabuleiro ser configurável.

Anti-objetivos (seria fracasso mesmo que funcione):

- Qualquer vazamento do objetivo de um jogador para os outros (TV, estado enviado aos celulares, log, reconexão).
- Quebrar partidas salvas ou os modos atuais.
- Preço fixo ou negociação que travem a partida.

## Regras do modo novo

Mantido do jogo atual: aluguel, prisão, cartas de Sorte e Revés, falência, hipoteca, relógio dos modos com tempo, leilão, reconexão.

**Fim de jogo:** vence quem cumprir o objetivo primeiro. Nos modos com relógio, se ninguém cumprir, vence o maior patrimônio, como hoje.

**Objetivos:** sorteados na largada, cada jogador sorteia o seu sozinho, entre 7 tipos: ser dono de 10 propriedades; completar um grupo sorteado; completar 2 grupos de qualquer cor; chegar a R$ 4.000 de patrimônio; juntar R$ 3.500 em dinheiro; ter 8 construções (casas ou hotéis); ser dono de todos os transportes. Dois jogadores podem ter o mesmo objetivo (decisão do usuário, 2026-12-13). Se mais de um cumprir ao mesmo tempo, empatam. Na tela de fim aparecem os objetivos de todos. Secretos, como no War. Cada jogador vê só o próprio no celular. Sem barra de progresso, nem na TV nem no celular. A dificuldade é calibrada para a partida não se arrastar (ver "Deixado ao construtor").

**Casa Mistério (nos dois tabuleiros):** substitui as casas Sorte e Revés. Ao cair nela, sorteia-se (50/50) o baralho de Sorte ou o de Revés e tira-se uma carta dele. Em todos os modos, uma carta de Sorte nunca leva o jogador a uma propriedade de outro jogador (nem à companhia mais próxima de outro dono), porque isso cobraria aluguel e não é sorte: essa carta é pulada no sorteio. As cartas de Revés não têm essa trava. (Decisão do usuário: vale também para Rush, Normal e Endless.)

**Compra de terreno livre:** só ao cair nele, pelo preço normal. O leilão continua como hoje.

**Cair em terreno de outro:** o jogador sempre paga o aluguel. Depois, se quiser, ele pode comprar pelo preço fixo (se o dono ativou) ou abrir uma negociação.

**Preço fixo (opcional para o dono):**

- Terreno sem construção: 2x o preço original.
- Terreno com construção: 3x o valor total (terreno mais as construções). Exemplo: terreno 300 mais duas casas de 200 dá 700 de valor, então 2.100.
- O 3x é também o teto. Não há faixa livre: o dono só liga ou desliga a venda. (Leitura nossa, a confirmar com o usuário.)
- Se o dono não ligar o preço fixo, só cabe negociação.

**Negociação:**

- Uma oferta por vez por terreno.
- O comprador oferece dinheiro, uma propriedade dele, ou os dois.
- O valor oferecido tem de ser pelo menos o preço original do terreno.
- O dono aceita, recusa ou faz contraproposta. Na contraproposta ele escolhe uma propriedade do comprador, um valor, ou os dois, ou só um dos dois.

**Construção:** uma casa por terreno por rodada. O jogador pode construir em terrenos diferentes quando joga duas vezes. (Leitura nossa: "jogar duas vezes" é a dobrada nos dados. A confirmar.)

## Correção pedida: Jeri e Canoa Quebrada

Canoa Quebrada não pode ser mais cara que Jericoacoara. A troca vale para o tabuleiro atual e para o novo. As posições, preços e aluguéis das duas casas se trocam: Jeri passa a ocupar a casa mais cara do grupo "topo" (R$ 400, aluguel base 50) e Canoa a de R$ 350 (aluguel base 35). A arte 3D de cada uma acompanha o nome. As cartas que citam Jeri passam a achar a casa pelo nome.

## Restrições e achados no código

- O tabuleiro tem 40 casas fixas em `public/shared/board.js`, usado pelo servidor e pelo navegador.
- O número 40 está fixo em `src/game.js` (movimento, passar pelo Início, voltar casas) e em `public/js/common.js`.
- As cartas em `src/cards.js` apontam para casas por número (0, 1, 5, 31, 35, 37). Com um tabuleiro de outro tamanho elas quebram.
- A arte 3D de cada casa em `public/js/common.js` é escolhida por número da casa (por exemplo, o 39 é a praia de Canoa).
- O estado da partida é salvo a cada jogada e retomado depois; o formato salvo precisa continuar válido para os modos atuais.
- O jogo roda em Windows com Node, Express e Socket.IO, e os jogadores entram por celular.

## Abordagens consideradas

1. **Modo dentro do motor atual (escolhida).** O tabuleiro passa a ser escolhido por modo, as cartas e a arte apontam casas por nome (não por número) e as regras novas ficam ligadas só nesse modo. Uma base só; os modos atuais continuam como estão. Custo: mexer com cuidado num `game.js` grande.
2. **Cópia separada do jogo.** Mais livre para virar outro jogo, mas duplica o código e toda correção precisa ser feita duas vezes.
3. **Refatorar o motor em regras plugáveis antes.** Mais limpo, mas demora para ter algo jogável.

Escolhida pelo usuário: a 1. Se um dia virar outro jogo, a separação é feita a partir dela.

## Fases (cada uma jogável)

**(a) Tabuleiro configurável e maior.** Tabuleiro por modo; cartas e arte por nome; o tamanho deixa de ser 40 fixo. Troca de Jeri e Canoa. Tabuleiro novo de 56 casas (14 por lado), 11 a 12 grupos de 3 a 4 casas, em proposta nossa a ser calibrada com o dinheiro inicial. Cartas que citam casas inexistentes no tabuleiro novo são trocadas ou removidas do baralho do modo.

**(b) Objetivos secretos.** Feita (2026-12-13). Sorteio na largada, verificação de vitória, e o objetivo enviado só ao dono. Nada na TV, no log nem no estado enviado aos outros jogadores. Reconexão devolve só o objetivo do próprio jogador.

**(c) Preço fixo e negociação.** Feita (2026-12-13). Como descrito acima, com o aluguel sempre pago antes. Regras fechadas na fase:

- Só no modo Objetivos; Rush, Normal e Endless não mudam.
- Preço fixo: o dono liga ou desliga a venda de cada propriedade a qualquer hora (menos com o peão andando). Sem construção, 2x o preço original; com construção, 3x o valor total. Hipotecar desliga a venda.
- A compra ou a oferta vale só logo depois de pagar o aluguel daquela casa, na própria vez (também antes de rolar de novo numa dupla), e uma vez por aluguel pago.
- Oferta: dinheiro, uma propriedade do comprador ou os dois. O valor oferecido (dinheiro mais terreno e construções da propriedade) tem de ser pelo menos o preço original do terreno.
- O dono responde em 30 s: aceita, recusa ou faz uma única contraproposta (dinheiro, uma propriedade do comprador ou os dois, sem mínimo). Na contraproposta o comprador só aceita ou recusa, também em 30 s. Tempo esgotado vale como recusa e a vez continua.
- Propriedade hipotecada não é comprada, oferecida nem pedida. Ao aceitar, o servidor confere tudo de novo; se algo mudou, a negociação é cancelada.
- Construções vão junto com a propriedade. Na TV, uma faixa mostra a negociação em andamento; o desfecho fica no log.

**(d) Construção nova e visual próprio.** Uma casa por terreno por rodada, em terrenos diferentes quando joga duas vezes; identidade visual própria do modo (a direção visual será decidida na fase, com mockups).

## Deixado ao construtor

- Tamanho exato e lista final de casas e grupos do tabuleiro novo, preços e aluguéis.
- Tipos finais de objetivo e as metas numéricas, calibradas para uma duração de partida razoável.
- Tempo limite para o dono responder uma negociação (no Rush o relógio importa).
- Detalhes de interface do preço fixo e da negociação nos celulares.

## Confirmado pelo usuário (2026-12-09)

- Preço fixo é exatamente 2x e 3x do total, sem faixa.
- "Jogar duas vezes" é a dobrada nos dados.
- Cartas por nome (e não por número) é decisão nossa: uma lista de cartas serve aos dois tabuleiros. O usuário ponderou que bastaria trocar o número do target; fica por nome por custar pouco, e o usuário pode pedir o contrário.
