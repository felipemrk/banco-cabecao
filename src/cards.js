// Cartas de Sorte e Revés. Efeitos do jogo original, textos cearenses.
// As cartas de movimento apontam a casa pelo NOME (o mesmo de board.js), não pelo número:
// assim a mesma carta serve a qualquer tabuleiro. Carta cujo destino não existe no
// tabuleiro do modo não entra no baralho (ver deckIndexes).
const sorte = [
  { text: 'O Fortal chegou: vá direto ao Início!', desc: 'Avance até o Início e receba R$ 200', e: { type: 'moveTo', target: 'Início' } },
  { text: 'Convite para o réveillon em Jeri!', desc: 'Avance até Jericoacoara', e: { type: 'moveTo', target: 'Jericoacoara' } },
  { text: 'Seu primo te chamou para morar na Aldeota.', desc: 'Avance até Aldeota', e: { type: 'moveTo', target: 'Aldeota' } },
  { text: 'Voo promocional saindo de Fortaleza!', desc: 'Avance até o Aeroporto', e: { type: 'moveTo', target: 'Aeroporto de Fortaleza' } },
  { text: 'Bora de metrô, que o trânsito está parado.', desc: 'Avance até o Metrô', e: { type: 'moveTo', target: 'Metrô de Fortaleza' } },
  { text: 'Ligação de água cortada, hora de resolver.', desc: 'Avance até a companhia mais próxima. Se tiver dono, pague 10x os dados', e: { type: 'nearestUtil' } },
  { text: 'A jangada voltou cheia de lagosta!', desc: 'Receba R$ 100', e: { type: 'money', amount: 100 } },
  { text: 'Seu cajueiro deu safra recorde.', desc: 'Receba R$ 50', e: { type: 'money', amount: 50 } },
  { text: 'Herança de um tio do interior.', desc: 'Receba R$ 100', e: { type: 'money', amount: 100 } },
  { text: 'Venda de renda de bilro na feira.', desc: 'Receba R$ 45', e: { type: 'money', amount: 45 } },
  { text: 'O governo devolveu seu imposto.', desc: 'Receba R$ 20', e: { type: 'money', amount: 20 } },
  { text: 'Seguro vencido, hora de receber.', desc: 'Receba R$ 100', e: { type: 'money', amount: 100 } },
  { text: 'É seu aniversário!', desc: 'Receba R$ 10 de cada jogador', e: { type: 'fromEach', amount: 10 } },
  { text: 'Festival de quadrilhas juninas!', desc: 'Receba R$ 50 de cada jogador', e: { type: 'fromEach', amount: 50 } },
  { text: 'Você saiu de um aperto com o jeitinho cearense.', desc: 'Saia livre da prisão (guarde a carta)', e: { type: 'jailFree' } },
  { text: 'Venceu o concurso de forró!', desc: 'Receba R$ 25', e: { type: 'money', amount: 25 } },
];

const reves = [
  { text: 'Blitz fechou a avenida.', desc: 'Vá direto para a prisão, sem passar pelo Início', e: { type: 'gotoJail' } },
  { text: 'Engarrafamento na BR-222.', desc: 'Volte 3 casas', e: { type: 'back', n: 3 } },
  { text: 'A chuva alagou a casa.', desc: 'Pague R$ 25 por casa e R$ 100 por hotel', e: { type: 'repairs', house: 25, hotel: 100 } },
  { text: 'O IPTU chegou.', desc: 'Pague R$ 40 por casa e R$ 115 por hotel', e: { type: 'repairs', house: 40, hotel: 115 } },
  { text: 'Você pagou o carnaval de todo mundo.', desc: 'Pague R$ 50 a cada jogador', e: { type: 'toEach', amount: 50 } },
  { text: 'Multa por excesso de velocidade na CE-085.', desc: 'Pague R$ 15', e: { type: 'money', amount: -15 } },
  { text: 'Taxa da escola do filho.', desc: 'Pague R$ 150', e: { type: 'money', amount: -150 } },
  { text: 'Conserto da jangada.', desc: 'Pague R$ 50', e: { type: 'money', amount: -50 } },
  { text: 'Plano de saúde reajustou.', desc: 'Pague R$ 50', e: { type: 'money', amount: -50 } },
  { text: 'A seca bateu no sertão.', desc: 'Pague R$ 100', e: { type: 'money', amount: -100 } },
  { text: 'O ingresso do show saiu caro.', desc: 'Pague R$ 50', e: { type: 'money', amount: -50 } },
  { text: 'A conta de luz estourou.', desc: 'Pague R$ 100', e: { type: 'money', amount: -100 } },
  { text: 'Perdeu o ônibus na Rodoviária.', desc: 'Vá até Quixadá. Se passar pelo Início, receba R$ 200', e: { type: 'moveTo', target: 'Quixadá' } },
  { text: 'A feira te levou o salário.', desc: 'Pague R$ 20', e: { type: 'money', amount: -20 } },
  { text: 'Festa em casa e a vizinhança reclamou.', desc: 'Pague R$ 10 a cada jogador', e: { type: 'toEach', amount: 10 } },
  { text: 'O jeitinho te salvou de novo.', desc: 'Saia livre da prisão (guarde a carta)', e: { type: 'jailFree' } },
];

// Índice da casa de destino de uma carta moveTo no tabuleiro dado (-1 se não existe).
const targetIndex = (board, card) => board.indexOf(card.e.target);

// Índices (na lista completa de cartas do baralho) das cartas jogáveis neste tabuleiro.
// Os baralhos salvos guardam índices dessa lista completa, por isso ela nunca é reordenada.
function deckIndexes(board, deck) {
  const list = deck === 'sorte' ? sorte : reves;
  return list.flatMap((c, i) => (c.e.type !== 'moveTo' || targetIndex(board, c) >= 0 ? [i] : []));
}

module.exports = { sorte, reves, targetIndex, deckIndexes };
