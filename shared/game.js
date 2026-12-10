// Lógica do jogo Chesuno (sem DOM): turnos, cartas de Uno, jogadas de xadrez e fim de partida.
// Regras:
//  - No início de cada turno, o jogador vira uma carta de Uno. O efeito vale só nesse turno:
//      número  -> N jogadas no turno
//      bloqueia -> 1 jogada, e o turno do adversário é pulado (quem virou joga de novo)
//      inverte  -> 1 jogada, e o tabuleiro inverte (troca os lados)
//  - O jogador faz as jogadas de xadrez até acabar o número de jogadas ou não ter lances legais.
//  - Xeque-mate ou afogamento encerram a partida.

// No navegador, ChessEngine/UnoDeck são globais (scripts). No Node, vêm do require.
const ChessRef = typeof ChessEngine !== 'undefined' ? ChessEngine : require('./chess');
const UnoRef = typeof UnoDeck !== 'undefined' ? UnoDeck : require('./uno');

const PLAYER_NAMES = { w: 'Jogador 1', b: 'Jogador 2' };
const COLOR_NAMES = { w: 'brancas', b: 'pretas' };

class ChesunoGame {
  constructor(rng = Math.random, names = null) {
    this.rng = rng;
    this.names = names; // { w: 'Ana', b: 'Bruno' } (opcional)
    this.reset();
  }

  reset() {
    this.chess = ChessRef.initialState();
    this.table = new UnoRef.UnoTable(this.rng);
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
    return ChessRef.other(this.bottomColor);
  }

  playerName(color) {
    const base = this.names && this.names[color] ? this.names[color] : PLAYER_NAMES[color];
    return `${base} (${COLOR_NAMES[color]})`;
  }

  // Estado visível para um jogador (cor 'w' ou 'b').
  // Não inclui a ordem da pilha de Uno: só a quantidade de cartas.
  viewFor(color) {
    const myTurn = !this.result && this.current === color;
    const legal = myTurn && this.movesLeft > 0
      ? this.legalMoves().map((m) => ({ from: m.from, to: m.to, promo: m.promo }))
      : [];
    return {
      color,
      board: this.chess.board.map((p) => (p ? { t: p.t, c: p.c } : null)),
      current: this.current,
      movesLeft: this.movesLeft,
      card: this.card,
      pileCount: this.table.pileCount,
      boardFlipped: this.boardFlipped,
      inCheck: ChessRef.inCheck(this.chess.board, this.current),
      lastMove: this.lastMove,
      legal,
      log: this.log.slice(-200),
      result: this.result,
      names: {
        w: this.names?.w || PLAYER_NAMES.w,
        b: this.names?.b || PLAYER_NAMES.b,
      },
    };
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
    const effect = UnoRef.effectOf(card);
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
    const st = ChessRef.status(this.chess, this.current);
    if (st === 'mate') {
      this.endGame(ChessRef.other(this.current), 'Xeque-mate');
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
    let next = ChessRef.other(this.current);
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
    return ChessRef.legalMoves(this.chess, color);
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
    if (this.result || this.movesLeft <= 0) return false;
    const candidates = this.legalMoves().filter((m) => m.from === from && m.to === to);
    if (candidates.length === 0) return false;
    const m = candidates[0]; // promoção já é automática para dama

    const text = ChessRef.moveToText(m, this.chess);
    this.chess = ChessRef.applyMove(this.chess, m);
    this.lastMove = { from, to };
    this.movesLeft--;
    this.selected = null;
    this.targets = [];

    const mover = this.current;
    this.addLog(`${this.playerName(mover)}: ${text}`, 'move');

    // Verifica a situação do adversário (xeque-mate / afogamento)
    const opp = ChessRef.other(mover);
    const oppStatus = ChessRef.status(this.chess, opp);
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
