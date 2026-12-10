const { test } = require('node:test');
const assert = require('node:assert/strict');
const CE = require('../shared/chess');

function perft(st, color, depth) {
  if (depth === 0) return 1;
  let n = 0;
  for (const m of CE.legalMoves(st, color)) {
    n += perft(CE.applyMove(st, m), CE.other(color), depth - 1);
  }
  return n;
}

function fromFen(fen) {
  const [pl, , castle, ep] = fen.split(' ');
  const board = Array(64).fill(null);
  pl.split('/').forEach((row, r) => {
    let c = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) { c += +ch; continue; }
      board[r * 8 + c] = { t: ch.toLowerCase(), c: ch === ch.toUpperCase() ? 'w' : 'b' };
      c++;
    }
  });
  const castling = {
    w: { k: castle.includes('K'), q: castle.includes('Q') },
    b: { k: castle.includes('k'), q: castle.includes('q') },
  };
  const epSq = ep === '-' ? null : (8 - +ep[1]) * 8 + 'abcdefgh'.indexOf(ep[0]);
  return { board, castling, ep: epSq };
}

const sq = (n) => (8 - +n[1]) * 8 + 'abcdefgh'.indexOf(n[0]);

test('perft posição inicial', () => {
  const init = CE.initialState();
  assert.equal(perft(init, 'w', 1), 20);
  assert.equal(perft(init, 'w', 2), 400);
  assert.equal(perft(init, 'w', 3), 8902);
});

test('perft Kiwipete (roque, en passant, promoção)', () => {
  const st = fromFen('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq -');
  assert.equal(perft(st, 'w', 1), 48);
  assert.equal(perft(st, 'w', 2), 2039);
});

test('perft posição 3 (en passant e xeque)', () => {
  const st = fromFen('8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - -');
  assert.equal(perft(st, 'w', 1), 14);
  assert.equal(perft(st, 'w', 2), 191);
  assert.equal(perft(st, 'w', 3), 2812);
});

test('mate do pastor é detectado', () => {
  let st = CE.initialState();
  const play = (from, to) => {
    const m = CE.legalMoves(st, st.board[from].c).find((x) => x.from === from && x.to === to);
    assert.ok(m, `lance ilegal ${from}->${to}`);
    st = CE.applyMove(st, m);
  };
  play(sq('e2'), sq('e4')); play(sq('e7'), sq('e5'));
  play(sq('f1'), sq('c4')); play(sq('b8'), sq('c6'));
  play(sq('d1'), sq('h5')); play(sq('g8'), sq('f6'));
  play(sq('h5'), sq('f7'));
  assert.equal(CE.status(st, 'b'), 'mate');
});
