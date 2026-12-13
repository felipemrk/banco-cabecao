'use strict';
const crypto = require('crypto');
const { money } = require('../public/shared/board');

const TYPES = ['props', 'group', 'twoGroups', 'worth', 'cash', 'builds', 'rails'];
const VALUES = { props: 10, worth: 4000, cash: 2500, builds: 8, twoGroups: 2 };

function drawGoal(board, rnd = crypto.randomInt) {
  const type = TYPES[rnd(TYPES.length)];
  if (type === 'group') {
    const keys = Object.keys(board.GROUPS);
    return { type, group: keys[rnd(keys.length)] };
  }
  if (type === 'rails') return { type, n: board.RAILS.length };
  return { type, n: VALUES[type] };
}

function drawGoals(board, ids, rnd = crypto.randomInt) {
  const out = {};
  for (const id of ids) out[id] = drawGoal(board, rnd);
  return out;
}

function describe(goal, board) {
  switch (goal.type) {
    case 'props': return `Seja dono de ${goal.n} propriedades`;
    case 'group': return `Complete o grupo ${board.GROUPS[goal.group].name}`;
    case 'twoGroups': return `Complete ${goal.n} grupos de qualquer cor`;
    case 'worth': return `Chegue a ${money(goal.n)} de patrimônio`;
    case 'cash': return `Junte ${money(goal.n)} em dinheiro`;
    case 'builds': return `Tenha ${goal.n} construções (casas ou hotéis) nas suas propriedades`;
    case 'rails': return `Seja dono de todos os transportes (${goal.n})`;
    default: return '';
  }
}

// Casa do jogador e não hipotecada (hipotecada não conta para nenhum objetivo).
const counts = (props, id, i) => !!props[i] && props[i].owner === id && !props[i].mortgaged;
const completeGroup = (board, props, id, key) => {
  const sp = board.groupSpaces(key);
  return sp.length > 0 && sp.every(i => counts(props, id, i));
};

function isMet(goal, { board, props, id, cash, worth }) {
  switch (goal.type) {
    case 'props':
      return board.OWNABLE.filter(i => counts(props, id, i)).length >= goal.n;
    case 'group':
      return completeGroup(board, props, id, goal.group);
    case 'twoGroups':
      return Object.keys(board.GROUPS).filter(k => completeGroup(board, props, id, k)).length >= goal.n;
    case 'worth': return worth >= goal.n;
    case 'cash': return cash >= goal.n;
    case 'builds':
      return board.OWNABLE.reduce((s, i) => s + (counts(props, id, i) ? (props[i].level || 0) : 0), 0) >= goal.n;
    case 'rails':
      return board.RAILS.every(i => counts(props, id, i));
    default: return false;
  }
}

module.exports = { TYPES, drawGoal, drawGoals, describe, isMet };
