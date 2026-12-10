const { test } = require('node:test');
const assert = require('node:assert/strict');
const ChesunoGame = require('../shared/game');
const UnoDeck = require('../shared/uno');

const sq = (n) => (8 - +n[1]) * 8 + 'abcdefgh'.indexOf(n[0]);

function gameWithCards(cards) {
  const g = new ChesunoGame(() => 0.5);
  g.table.pile = cards.slice();
  g.table.faceUp = null;
  g.table.discard = [];
  g.current = 'w';
  g.turnNumber = 0;
  g.startTurn();
  return g;
}

test('baralho tem 18 cartas e efeitos corretos', () => {
  assert.equal(UnoDeck.buildCards().length, 18);
  assert.deepEqual(UnoDeck.effectOf({ kind: 'number', value: 3 }),
    { moves: 3, skipOpponent: false, invertBoard: false });
  assert.deepEqual(UnoDeck.effectOf({ kind: 'block', value: 1 }),
    { moves: 1, skipOpponent: true, invertBoard: false });
  assert.deepEqual(UnoDeck.effectOf({ kind: 'invert', value: 1 }),
    { moves: 1, skipOpponent: false, invertBoard: true });
});

test('número define jogadas no turno e passar troca o turno', () => {
  const g = gameWithCards([{ id: 1, kind: 'number', value: 2, label: '2' }]);
  assert.equal(g.movesLeft, 2);
  assert.equal(g.makeMove(sq('e2'), sq('e4')), true);
  assert.equal(g.movesLeft, 1);
  assert.equal(g.current, 'w');
  g.passTurn();
  assert.equal(g.current, 'b');
});

test('bloqueia dá uma jogada e mantém o turno com o mesmo jogador', () => {
  const g = gameWithCards([{ id: 2, kind: 'block', value: 1, label: 'Bloqueia' }]);
  assert.equal(g.movesLeft, 1);
  g.makeMove(sq('e2'), sq('e4'));
  assert.equal(g.current, 'w');
});

test('inverte troca a perspectiva e dá uma jogada', () => {
  const g = gameWithCards([{ id: 3, kind: 'invert', value: 1, label: 'Inverte' }]);
  assert.equal(g.boardFlipped, true);
  assert.equal(g.movesLeft, 1);
});

test('lance ilegal ou fora da vez é recusado', () => {
  const g = gameWithCards([{ id: 1, kind: 'number', value: 2, label: '2' }]);
  assert.equal(g.makeMove(sq('e7'), sq('e5')), false); // peça preta na vez das brancas
  assert.equal(g.makeMove(sq('e2'), sq('e5')), false); // destino inválido
});

test('viewFor não expõe a ordem da pilha', () => {
  const g = gameWithCards([
    { id: 1, kind: 'number', value: 1, label: '1' },
    { id: 2, kind: 'block', value: 1, label: 'Bloqueia' },
  ]);
  const view = g.viewFor('w');
  assert.equal(view.pileCount, 1);
  assert.equal(JSON.stringify(view).includes('"pile"'), false);
  assert.equal(view.legal.length > 0, true);
  assert.equal(g.viewFor('b').legal.length, 0); // não é a vez das pretas
});

test('viewFor usa os nomes dos jogadores', () => {
  const g = new ChesunoGame(() => 0.5, { w: 'Ana', b: 'Bruno' });
  const view = g.viewFor('w');
  assert.equal(view.names.w, 'Ana');
  assert.equal(view.names.b, 'Bruno');
});
