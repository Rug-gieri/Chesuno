// Lógica do jogo Chesuno (sem DOM): turnos, cartas de Uno, jogadas de xadrez e fim de partida.
// Regras:
//  - No início de cada turno, o jogador vira uma carta de Uno. O efeito vale só nesse turno:
//      número  -> N jogadas no turno
//      bloqueia -> 1 jogada, e o turno do adversário é pulado (quem virou joga de novo)
//      inverte  -> 1 jogada, e o tabuleiro inverte (troca os lados)
//  - O jogador faz as jogadas de xadrez até acabar o número de jogadas ou não ter lances legais.
//  - Xeque-mate ou afogamento encerram a partida.

const PLAYER_NAMES = { w: 'Jogador 1', b: 'Jogador 2' };
const COLOR_NAMES = { w: 'brancas', b: 'pretas' };

class ChesunoGame {
  constructor(rng = Math.random) {
    this.rng = rng;
    this.reset();
  }

  reset() {
    this.chess = ChessEngine.initialState();
    this.table = new UnoDeck.UnoTable(this.rng);
    this.turnNumber = 0;
    this.current = 'w';
    this.movesLeft = 0;
    this.card = null;
    this.skipNext = false;
    this.boardFlipped = false;
    this.selected = null;
    this.targets = [];
    this.lastMove = null;
    this.result = null;
    this.log = [];
    this.startTurn();
  }

  // Cor do jogador que fica embaixo no tabuleiro (inverte quando a carta "inverte" vale).
  get bottomColor() {
    return this.boardFlipped ? 'b' : 'w';
  }

  get topColor() {
    return ChessEngine.other(this.bottomColor);
  }

  playerName(color) {
    return `${PLAYER_NAMES[color]} (${COLOR_NAMES[color]})`;
  }

  addLog(text, kind = 'info') {
    this.log.push({ turn: this.turnNumber, text, kind });
  }

  startTurn() {
    this.turnNumber++;
    this.selected = null;
    this.targets = [];

    const card = this.table.flip();
    this.card = card;
    const effect = UnoDeck.effectOf(card);
    this.movesLeft = effect.moves;
    this.skipNext = effect.skipOpponent;

    const who = this.playerName(this.current);
    const desc = effect.skipOpponent
      ? `1 jogada e turno do adversário bloqueado`
      : effect.invertBoard
        ? `1 jogada e tabuleiro invertido`
        : `${effect.moves} jogada(s) neste turno`;
    this.addLog(`${who} virou a carta ${card.label}: ${desc}.`, 'card');

    if (effect.invertBoard) this.boardFlipped = !this.boardFlipped;

    this.checkSituation();
  }

  // Verifica xeque-mate / afogamento / material insuficiente para quem vai jogar.
  checkSituation() {
    if (this.result) return;
    const st = ChessEngine.status(this.chess, this.current);
    if (st === 'mate') {
      this.endGame(ChessEngine.other(this.current), 'Xeque-mate');
    } else if (st === 'stalemate') {
      this.endGame(null, 'Afogamento (empate)');
    } else if (st === 'insufficient') {
      this.endGame(null, 'Material insuficiente (empate)');
    } else if (st === 'check') {
      this.addLog(`${this.playerName(this.current)} está em xeque!`, 'check');
    }
  }

  endTurn() {
    if (this.result) return;
    let next = ChessEngine.other(this.current);
    if (this.skipNext) {
      this.addLog(`Turno de ${this.playerName(next)} bloqueado.`, 'block');
      next = this.current;
    }
    this.skipNext = false;
    this.current = next;
    this.startTurn();
  }

  passTurn() {
    if (this.result) return;
    this.addLog(`${this.playerName(this.current)} encerrou o turno.`, 'info');
    this.movesLeft = 0;
    this.endTurn();
  }

  legalMoves(color = this.current) {
    return ChessEngine.legalMoves(this.chess, color);
  }

  // Clique em uma casa do tabuleiro (índice 0..63 do estado do xadrez).
  clickSquare(sq) {
    if (this.result || this.movesLeft <= 0) return false;

    if (this.selected !== null && this.targets.includes(sq)) {
      return this.makeMove(this.selected, sq);
    }

    const piece = this.chess.board[sq];
    if (piece && piece.c === this.current) {
      this.selected = sq;
      const targets = this.legalMoves()
        .filter((m) => m.from === sq)
        .map((m) => m.to);
      this.targets = [...new Set(targets)];
      return true;
    }

    this.selected = null;
    this.targets = [];
    return false;
  }

  makeMove(from, to) {
    const candidates = this.legalMoves().filter((m) => m.from === from && m.to === to);
    if (candidates.length === 0) return false;
    const m = candidates[0]; // promoção já é automática para dama

    const text = ChessEngine.moveToText(m, this.chess);
    this.chess = ChessEngine.applyMove(this.chess, m);
    this.lastMove = { from, to };
    this.movesLeft--;
    this.selected = null;
    this.targets = [];

    const mover = this.current;
    this.addLog(`${this.playerName(mover)}: ${text}`, 'move');

    // Verifica a situação do adversário (xeque-mate / afogamento)
    const opp = ChessEngine.other(mover);
    const oppStatus = ChessEngine.status(this.chess, opp);
    if (oppStatus === 'mate') {
      this.endGame(mover, 'Xeque-mate');
      return true;
    }
    if (oppStatus === 'stalemate') {
      this.endGame(null, 'Afogamento (empate)');
      return true;
    }
    if (oppStatus === 'insufficient') {
      this.endGame(null, 'Material insuficiente (empate)');
      return true;
    }
    if (oppStatus === 'check') {
      this.addLog(`${this.playerName(opp)} está em xeque!`, 'check');
    }

    if (this.movesLeft <= 0) {
      this.endTurn();
    } else if (this.legalMoves(mover).length === 0) {
      this.addLog(`${this.playerName(mover)} não tem mais lances legais neste turno.`, 'info');
      this.movesLeft = 0;
      this.endTurn();
    }
    return true;
  }

  endGame(winner, reason) {
    this.result = { winner, reason };
    this.movesLeft = 0;
    this.selected = null;
    this.targets = [];
    const msg = winner
      ? `Fim de jogo: ${this.playerName(winner)} venceu por ${reason.toLowerCase()}.`
      : `Fim de jogo: empate (${reason.toLowerCase()}).`;
    this.addLog(msg, 'end');
  }
}

if (typeof module !== 'undefined') module.exports = ChesunoGame;
