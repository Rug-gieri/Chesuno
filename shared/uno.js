// Baralho e mesa de Uno.
// Cada carta tem um efeito que vale no turno em que é virada:
//  - number: quantidade de jogadas no turno (valor da carta)
//  - block:  dá 1 jogada e bloqueia o turno do adversário (quem virou joga de novo)
//  - invert: dá 1 jogada e inverte o tabuleiro (troca os lados)

const UnoDeck = (() => {
  // Composição do baralho: ajuste aqui para mudar as proporções.
  const COMPOSITION = [
    { kind: 'number', value: 1, copies: 4 },
    { kind: 'number', value: 2, copies: 4 },
    { kind: 'number', value: 3, copies: 4 },
    { kind: 'block', value: 1, copies: 3 },
    { kind: 'invert', value: 1, copies: 3 },
  ];

  const LABELS = { number: (c) => String(c.value), block: () => 'Bloqueia', invert: () => 'Inverte' };

  function buildCards() {
    const cards = [];
    let id = 0;
    for (const entry of COMPOSITION) {
      for (let i = 0; i < entry.copies; i++) {
        cards.push({ id: id++, kind: entry.kind, value: entry.value, label: LABELS[entry.kind](entry) });
      }
    }
    return cards;
  }

  function shuffle(list, rng = Math.random) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // Jogos de mesa: pilha virada para baixo, descarte e carta virada para cima.
  class UnoTable {
    constructor(rng = Math.random) {
      this.rng = rng;
      this.pile = shuffle(buildCards(), rng);
      this.discard = [];
      this.faceUp = null;
    }

    // Vira a próxima carta da pilha para a mesa. Recicla o descarte se a pilha acabar.
    flip() {
      if (this.faceUp) this.discard.push(this.faceUp);
      if (this.pile.length === 0) {
        this.pile = shuffle(this.discard, this.rng);
        this.discard = [];
      }
      this.faceUp = this.pile.pop() || null;
      return this.faceUp;
    }

    get pileCount() {
      return this.pile.length;
    }
  }

  // Efeito de uma carta em termos de jogo.
  function effectOf(card) {
    return {
      moves: card.kind === 'number' ? card.value : 1,
      skipOpponent: card.kind === 'block',
      invertBoard: card.kind === 'invert',
    };
  }

  return { UnoTable, effectOf, buildCards, shuffle };
})();

if (typeof module !== 'undefined') module.exports = UnoDeck;
