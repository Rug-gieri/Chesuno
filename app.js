// Camada de interface: renderiza o estado de ChesunoGame e encaminha os cliques.

(function () {
  const PIECE_GLYPHS = {
    w: { k: '\u2654', q: '\u2655', r: '\u2656', b: '\u2657', n: '\u2658', p: '\u2659' },
    b: { k: '\u265A', q: '\u265B', r: '\u265C', b: '\u265D', n: '\u265E', p: '\u265F' },
  };

  const $ = (id) => document.getElementById(id);
  const els = {
    board: $('board'),
    topBar: $('top-bar'),
    bottomBar: $('bottom-bar'),
    pile: $('pile'),
    pileCount: $('pile-count'),
    tableCard: $('table-card'),
    tableEffect: $('table-effect'),
    log: $('log'),
    status: $('status-msg'),
    pass: $('btn-pass'),
    newGame: $('btn-new'),
  };

  let game = new ChesunoGame();

  const CARD_TEXT = {
    number: (c) => String(c.value),
    block: () => 'BLOQUEIA',
    invert: () => 'INVERTE',
  };

  function renderPlayerBar(el, color) {
    const active = !game.result && game.current === color;
    el.classList.toggle('active', active);
    const moves = active ? `Jogadas restantes: ${game.movesLeft}` : 'Aguardando';
    el.innerHTML = '';
    const name = document.createElement('span');
    name.textContent = `${game.playerName(color)}`;
    const info = document.createElement('span');
    info.className = 'moves';
    info.textContent = active ? `● Sua vez · ${moves}` : moves;
    el.append(name, info);
  }

  function renderBoard() {
    const board = game.chess.board;
    const flipped = game.bottomColor === 'b';
    const frag = document.createDocumentFragment();

    for (let i = 0; i < 64; i++) {
      // Inverte a visão: a casa exibida na posição i é a casa (63 - i) quando invertido.
      const sq = flipped ? 63 - i : i;
      const row = sq >> 3;
      const col = sq & 7;
      const cell = document.createElement('div');
      cell.className = 'sq ' + ((row + col) % 2 === 0 ? 'light' : 'dark');
      cell.dataset.sq = sq;

      if (game.lastMove && (sq === game.lastMove.from || sq === game.lastMove.to)) cell.classList.add('last');
      if (sq === game.selected) cell.classList.add('selected');
      if (game.targets.includes(sq)) cell.classList.add('target');

      const piece = board[sq];
      if (piece) {
        const span = document.createElement('span');
        span.className = 'piece ' + piece.c;
        span.textContent = PIECE_GLYPHS[piece.c][piece.t];
        cell.appendChild(span);
      }
      frag.appendChild(cell);
    }
    els.board.replaceChildren(frag);
  }

  function renderUno() {
    const card = game.card;
    els.pileCount.textContent = `Pilha: ${game.table.pileCount} cartas`;
    els.tableCard.className = 'card card-face';
    if (card) {
      els.tableCard.classList.add('card-' + card.kind, 'active');
      els.tableCard.textContent = CARD_TEXT[card.kind](card);
      els.tableEffect.textContent = describeEffect(card);
    }
  }

  function describeEffect(card) {
    if (card.kind === 'number') return `${card.value} jogada(s) no turno`;
    if (card.kind === 'block') return 'Bloqueia o turno do outro';
    return 'Inverte o tabuleiro';
  }

  function renderLog() {
    const frag = document.createDocumentFragment();
    for (const entry of game.log) {
      const li = document.createElement('li');
      li.className = 'log-' + entry.kind;
      const turn = document.createElement('span');
      turn.className = 'turn';
      turn.textContent = `T${entry.turn}`;
      li.append(turn, entry.text);
      frag.appendChild(li);
    }
    els.log.replaceChildren(frag);
    els.log.scrollTop = els.log.scrollHeight;
  }

  function renderStatus() {
    if (game.result) {
      els.status.textContent = game.result.winner
        ? `Fim: ${game.playerName(game.result.winner)} venceu!`
        : `Fim: empate`;
    } else {
      const who = game.playerName(game.current);
      const check = ChessEngine.inCheck(game.chess.board, game.current) ? ' · XEQUE' : '';
      els.status.textContent = `Vez de ${who}${check}`;
    }
    els.pass.disabled = Boolean(game.result);
  }

  function render() {
    renderPlayerBar(els.topBar, game.topColor);
    renderPlayerBar(els.bottomBar, game.bottomColor);
    renderBoard();
    renderUno();
    renderLog();
    renderStatus();
  }

  els.board.addEventListener('click', (event) => {
    const cell = event.target.closest('[data-sq]');
    if (!cell) return;
    game.clickSquare(Number(cell.dataset.sq));
    render();
  });

  els.pass.addEventListener('click', () => {
    game.passTurn();
    render();
  });

  els.newGame.addEventListener('click', () => {
    game = new ChesunoGame();
    render();
  });

  render();
})();
