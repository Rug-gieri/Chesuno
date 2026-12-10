// Motor de xadrez: regras completas (legalidade, xeque, mate, afogamento,
// roque, en passant, promoção automática para dama).
// Tabuleiro: array de 64 posições. índice = linha * 8 + coluna.
// Linha 0 = 8ª fileira (pretas), linha 7 = 1ª fileira (brancas).
// Peça: { t: 'p'|'n'|'b'|'r'|'q'|'k', c: 'w'|'b' } ou null.

const ChessEngine = (() => {
  const FILES = 'abcdefgh';

  const KNIGHT_STEPS = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
  const KING_STEPS = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
  const DIAG = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  const ORTHO = [[-1, 0], [1, 0], [0, -1], [0, 1]];

  const other = (c) => (c === 'w' ? 'b' : 'w');
  const rowOf = (s) => s >> 3;
  const colOf = (s) => s & 7;
  const idx = (r, c) => r * 8 + c;
  const inside = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;
  const squareName = (s) => FILES[colOf(s)] + (8 - rowOf(s));

  function initialState() {
    const back = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'];
    const board = Array(64).fill(null);
    for (let c = 0; c < 8; c++) {
      board[idx(0, c)] = { t: back[c], c: 'b' };
      board[idx(1, c)] = { t: 'p', c: 'b' };
      board[idx(6, c)] = { t: 'p', c: 'w' };
      board[idx(7, c)] = { t: back[c], c: 'w' };
    }
    return {
      board,
      castling: { w: { k: true, q: true }, b: { k: true, q: true } },
      ep: null, // casa que pode ser capturada en passant
    };
  }

  function cloneState(st) {
    return {
      board: st.board.map((p) => (p ? { ...p } : null)),
      castling: { w: { ...st.castling.w }, b: { ...st.castling.b } },
      ep: st.ep,
    };
  }

  function pieceAt(board, r, c) {
    return inside(r, c) ? board[idx(r, c)] : null;
  }

  // A casa s está sendo atacada por alguma peça da cor `by`?
  function isAttacked(board, s, by) {
    const r = rowOf(s);
    const c = colOf(s);

    // Peões: um peão branco ataca "para cima" (linha - 1)
    const pawnRow = by === 'w' ? r + 1 : r - 1;
    for (const dc of [-1, 1]) {
      const p = pieceAt(board, pawnRow, c + dc);
      if (p && p.c === by && p.t === 'p') return true;
    }
    for (const [dr, dc] of KNIGHT_STEPS) {
      const p = pieceAt(board, r + dr, c + dc);
      if (p && p.c === by && p.t === 'n') return true;
    }
    for (const [dr, dc] of KING_STEPS) {
      const p = pieceAt(board, r + dr, c + dc);
      if (p && p.c === by && p.t === 'k') return true;
    }
    const slide = (steps, types) => {
      for (const [dr, dc] of steps) {
        let rr = r + dr;
        let cc = c + dc;
        while (inside(rr, cc)) {
          const p = board[idx(rr, cc)];
          if (p) {
            if (p.c === by && types.includes(p.t)) return true;
            break;
          }
          rr += dr;
          cc += dc;
        }
      }
      return false;
    };
    return slide(DIAG, ['b', 'q']) || slide(ORTHO, ['r', 'q']);
  }

  function findKing(board, color) {
    for (let s = 0; s < 64; s++) {
      const p = board[s];
      if (p && p.c === color && p.t === 'k') return s;
    }
    return -1;
  }

  function inCheck(board, color) {
    const k = findKing(board, color);
    return k !== -1 && isAttacked(board, k, other(color));
  }

  // Aplica um lance sem validar legalidade. Retorna novo estado.
  function applyMove(st, m) {
    const n = cloneState(st);
    const piece = n.board[m.from];
    const color = piece.c;

    n.board[m.from] = null;
    if (m.ep) n.board[m.to + (color === 'w' ? 8 : -8)] = null; // remove peão capturado
    n.board[m.to] = m.promo ? { t: m.promo, c: color } : piece;
    if (m.castle) {
      n.board[m.castle.to] = n.board[m.castle.from];
      n.board[m.castle.from] = null;
    }

    // Casa para en passant
    n.ep = piece.t === 'p' && Math.abs(m.to - m.from) === 16 ? (m.from + m.to) / 2 : null;

    // Direitos de roque
    if (piece.t === 'k') n.castling[color] = { k: false, q: false };
    const rookSquares = { 0: ['b', 'q'], 7: ['b', 'k'], 56: ['w', 'q'], 63: ['w', 'k'] };
    for (const sq of [m.from, m.to]) {
      const rule = rookSquares[sq];
      if (rule) n.castling[rule[0]][rule[1]] = false;
    }
    return n;
  }

  // Lances pseudo-legais (podem deixar o próprio rei em xeque).
  function pseudoMoves(st, color) {
    const { board } = st;
    const moves = [];

    for (let s = 0; s < 64; s++) {
      const p = board[s];
      if (!p || p.c !== color) continue;
      const r = rowOf(s);
      const c = colOf(s);

      if (p.t === 'p') {
        const dir = color === 'w' ? -1 : 1;
        const startRow = color === 'w' ? 6 : 1;
        const promoRow = color === 'w' ? 0 : 7;
        const push = (to, extra = {}) => {
          const promo = rowOf(to) === promoRow ? 'q' : null;
          moves.push({ from: s, to, promo, ...extra });
        };

        if (inside(r + dir, c) && !board[idx(r + dir, c)]) {
          push(idx(r + dir, c));
          if (r === startRow && !board[idx(r + 2 * dir, c)]) {
            push(idx(r + 2 * dir, c));
          }
        }
        for (const dc of [-1, 1]) {
          if (!inside(r + dir, c + dc)) continue;
          const to = idx(r + dir, c + dc);
          const target = board[to];
          if (target && target.c !== color) push(to);
          else if (!target && st.ep === to) push(to, { ep: true });
        }
      } else if (p.t === 'n' || p.t === 'k') {
        const steps = p.t === 'n' ? KNIGHT_STEPS : KING_STEPS;
        for (const [dr, dc] of steps) {
          if (!inside(r + dr, c + dc)) continue;
          const to = idx(r + dr, c + dc);
          if (!board[to] || board[to].c !== color) moves.push({ from: s, to, promo: null });
        }
        if (p.t === 'k') addCastling(st, s, color, moves);
      } else {
        const steps = p.t === 'b' ? DIAG : p.t === 'r' ? ORTHO : [...DIAG, ...ORTHO];
        for (const [dr, dc] of steps) {
          let rr = r + dr;
          let cc = c + dc;
          while (inside(rr, cc)) {
            const to = idx(rr, cc);
            const target = board[to];
            if (!target) {
              moves.push({ from: s, to, promo: null });
            } else {
              if (target.c !== color) moves.push({ from: s, to, promo: null });
              break;
            }
            rr += dr;
            cc += dc;
          }
        }
      }
    }
    return moves;
  }

  function addCastling(st, s, color, moves) {
    const { board, castling } = st;
    const home = color === 'w' ? 60 : 4;
    if (s !== home) return;
    const enemy = other(color);
    if (isAttacked(board, s, enemy)) return;
    const isOwnRook = (sq) => board[sq] && board[sq].c === color && board[sq].t === 'r';

    if (castling[color].k && !board[s + 1] && !board[s + 2] && isOwnRook(s + 3)
      && !isAttacked(board, s + 1, enemy) && !isAttacked(board, s + 2, enemy)) {
      moves.push({ from: s, to: s + 2, promo: null, castle: { from: s + 3, to: s + 1 } });
    }
    if (castling[color].q && !board[s - 1] && !board[s - 2] && !board[s - 3] && isOwnRook(s - 4)
      && !isAttacked(board, s - 1, enemy) && !isAttacked(board, s - 2, enemy)) {
      moves.push({ from: s, to: s - 2, promo: null, castle: { from: s - 4, to: s - 1 } });
    }
  }

  // Lances legais: não deixam o próprio rei em xeque.
  function legalMoves(st, color) {
    return pseudoMoves(st, color).filter((m) => {
      const next = applyMove(st, m);
      return !inCheck(next.board, color);
    });
  }

  // Situação para o lado `color` jogar: 'playing' | 'check' | 'mate' | 'stalemate' | 'insufficient'
  function status(st, color) {
    const moves = legalMoves(st, color);
    const check = inCheck(st.board, color);
    if (moves.length === 0) return check ? 'mate' : 'stalemate';
    if (isInsufficientMaterial(st.board)) return 'insufficient';
    return check ? 'check' : 'playing';
  }

  // Material insuficiente: K x K, K+B x K, K+N x K (e K+B x K+B com bispos da mesma cor não tratado).
  function isInsufficientMaterial(board) {
    const minors = [];
    for (let s = 0; s < 64; s++) {
      const p = board[s];
      if (!p || p.t === 'k') continue;
      if (p.t === 'b' || p.t === 'n') minors.push(p);
      else return false;
    }
    return minors.length <= 1;
  }

  // Notação simples para o log: ex. "e2-e4", "Nf3" não é gerado; usamos origem-destino.
  function moveToText(m, st) {
    const piece = st.board[m.from];
    if (m.castle) return m.to > m.from ? 'Roque curto (O-O)' : 'Roque longo (O-O-O)';
    const captured = Boolean(st.board[m.to] || m.ep);
    let text = (piece.t === 'p' ? '' : pieceLetter(piece.t))
      + squareName(m.from) + (captured ? 'x' : '-') + squareName(m.to);
    if (m.promo) text += '=D';
    return text;
  }

  // Letras em português: C=cavalo, B=bispo, T=torre, D=dama, R=rei
  function pieceLetter(t) {
    return { n: 'C', b: 'B', r: 'T', q: 'D', k: 'R' }[t] || '';
  }

  return {
    initialState,
    cloneState,
    applyMove,
    legalMoves,
    inCheck,
    status,
    moveToText,
    squareName,
    other,
    pseudoMoves,
    isAttacked,
  };
})();

if (typeof module !== 'undefined') module.exports = ChessEngine;
