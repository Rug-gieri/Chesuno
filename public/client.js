// Cliente online: envia intenções (move, pass) e renderiza o estado recebido do servidor.
(function () {
  const SESSION_KEY = 'chesuno-session';
  const PIECE_GLYPHS = {
    w: { k: '\u2654', q: '\u2655', r: '\u2656', b: '\u2657', n: '\u2658', p: '\u2659' },
    b: { k: '\u265A', q: '\u265B', r: '\u265C', b: '\u265D', n: '\u265E', p: '\u265F' },
  };
  const COLOR_NAMES = { w: 'brancas', b: 'pretas' };
  const CARD_TEXT = { number: (c) => String(c.value), block: () => 'BLOQUEIA', invert: () => 'INVERTE' };

  const $ = (id) => document.getElementById(id);
  const els = {
    lobby: $('lobby'), game: $('game'), name: $('name'), code: $('code'),
    create: $('btn-create'), join: $('btn-join'), lobbyMsg: $('lobby-msg'),
    roomCode: $('room-code'), leave: $('btn-leave'),
    board: $('board'), topBar: $('top-bar'), bottomBar: $('bottom-bar'),
    pileCount: $('pile-count'), tableCard: $('table-card'), tableEffect: $('table-effect'),
    log: $('log'), status: $('status-msg'), pass: $('btn-pass'), rematch: $('btn-rematch'),
  };

  const socket = io();
  let session = null; // { code, sessionId, color }
  let room = null;    // último room_state recebido
  let selected = null;
  let targets = [];
  let reconnectNote = '';

  const saved = () => JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
  const saveSession = (s) => localStorage.setItem(SESSION_KEY, JSON.stringify(s));
  const clearSession = () => localStorage.removeItem(SESSION_KEY);

  const nameOr = (value, fallback) => (String(value || '').trim() || fallback);

  // Perspectiva: a cor de baixo é a minha, invertida quando o efeito "inverte" está ativo.
  function bottomColor() {
    const me = room.state ? room.state.color : session.color;
    const opp = me === 'w' ? 'b' : 'w';
    return room.state && room.state.boardFlipped ? opp : me;
  }

  function showGame(show) {
    els.lobby.classList.toggle('hidden', show);
    els.game.classList.toggle('hidden', !show);
    els.leave.classList.toggle('hidden', !show);
    els.roomCode.textContent = show && session ? `Sala ${session.code}` : '';
  }

  function setLobbyMsg(text) {
    els.lobbyMsg.textContent = text || '';
  }

  // ---------- Renderização ----------

  function renderPlayerBar(el, color, state, meColor) {
    const names = state.names;
    const active = !state.result && state.current === color;
    el.classList.toggle('active', active);
    el.innerHTML = '';
    const who = document.createElement('span');
    const suffix = color === meColor ? ' (você)' : '';
    who.textContent = `${names[color]} (${COLOR_NAMES[color]})${suffix}`;
    const info = document.createElement('span');
    info.className = 'moves';
    if (active) info.textContent = `● Vez · Jogadas restantes: ${state.movesLeft}`;
    else info.textContent = 'Aguardando';
    el.append(who, info);
  }

  function renderBoard(state) {
    const flipped = bottomColor() === 'b';
    const frag = document.createDocumentFragment();
    const isMyTurn = state.current === state.color && !state.result;
    for (let i = 0; i < 64; i++) {
      const sq = flipped ? 63 - i : i;
      const row = sq >> 3;
      const col = sq & 7;
      const cell = document.createElement('div');
      cell.className = 'sq ' + ((row + col) % 2 === 0 ? 'light' : 'dark');
      cell.dataset.sq = sq;
      if (state.lastMove && (sq === state.lastMove.from || sq === state.lastMove.to)) cell.classList.add('last');
      if (sq === selected) cell.classList.add('selected');
      if (targets.includes(sq)) cell.classList.add('target');
      if (isMyTurn && state.inCheck && state.board[sq] && state.board[sq].t === 'k' && state.board[sq].c === state.color) {
        cell.classList.add('check');
      }
      const piece = state.board[sq];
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

  function renderUno(state) {
    const card = state.card;
    els.pileCount.textContent = `Pilha: ${state.pileCount} cartas`;
    els.tableCard.className = 'card card-face';
    if (card) {
      els.tableCard.classList.add('card-' + card.kind, 'active');
      els.tableCard.textContent = CARD_TEXT[card.kind](card);
      els.tableEffect.textContent = describeEffect(card);
    } else {
      els.tableCard.textContent = '';
      els.tableEffect.textContent = '';
    }
  }

  function describeEffect(card) {
    if (card.kind === 'number') return `${card.value} jogada(s) no turno`;
    if (card.kind === 'block') return 'Bloqueia o turno do outro';
    return 'Inverte o tabuleiro';
  }

  function renderLog(state) {
    const frag = document.createDocumentFragment();
    for (const entry of state.log) {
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

  function renderStatus(state) {
    if (room.waiting) {
      els.status.textContent = `Aguardando adversário. Código: ${room.code}`;
    } else if (state.result) {
      els.status.textContent = state.result.winner
        ? `Fim: ${state.names[state.result.winner]} venceu por ${state.result.reason.toLowerCase()}.`
        : `Fim: empate (${state.result.reason.toLowerCase()}).`;
    } else if (state.current === state.color) {
      els.status.textContent = 'Sua vez' + (state.inCheck ? ' · XEQUE' : '');
    } else {
      els.status.textContent = `Vez de ${state.names[state.current]}` + (state.inCheck ? ' · XEQUE' : '');
    }
    if (reconnectNote) els.status.textContent += ` · ${reconnectNote}`;

    const ended = Boolean(state.result);
    els.pass.classList.toggle('hidden', ended);
    els.pass.disabled = !(state.current === state.color && !ended);
    els.rematch.classList.toggle('hidden', !ended);
    els.rematch.disabled = ended && room.rematchVotes > 0 && room.rematchMine;
    els.rematch.textContent = room.rematchVotes === 1 ? 'Jogar de novo (aguardando)' : 'Jogar de novo';
  }

  function render() {
    if (!room || !room.state) {
      showGame(Boolean(session));
      if (room && room.waiting) {
        els.topBar.innerHTML = '';
        els.bottomBar.innerHTML = '';
        els.board.replaceChildren();
        els.log.replaceChildren();
        els.status.textContent = `Aguardando adversário. Código: ${room.code}`;
      }
      return;
    }
    const state = room.state;
    const bottom = bottomColor();
    const top = bottom === 'w' ? 'b' : 'w';
    renderPlayerBar(els.topBar, top, state, state.color);
    renderPlayerBar(els.bottomBar, bottom, state, state.color);
    renderBoard(state);
    renderUno(state);
    renderLog(state);
    renderStatus(state);
  }

  // ---------- Interação ----------

  function sendMove(from, to) {
    socket.emit('move', { from, to });
  }

  els.board.addEventListener('click', (event) => {
    const cell = event.target.closest('[data-sq]');
    if (!cell || !room || !room.state) return;
    const state = room.state;
    if (state.current !== state.color || state.result || state.movesLeft <= 0) return;
    const sq = Number(cell.dataset.sq);

    if (selected !== null && targets.includes(sq)) {
      sendMove(selected, sq);
      selected = null;
      targets = [];
      render();
      return;
    }
    const legalFrom = state.legal.filter((m) => m.from === sq);
    if (legalFrom.length) {
      selected = sq;
      targets = [...new Set(legalFrom.map((m) => m.to))];
    } else {
      selected = null;
      targets = [];
    }
    render();
  });

  els.pass.addEventListener('click', () => socket.emit('pass'));
  els.rematch.addEventListener('click', () => {
    if (room) room.rematchMine = true;
    socket.emit('rematch');
    render();
  });

  els.create.addEventListener('click', () => {
    setLobbyMsg('');
    socket.emit('create_room', { name: nameOr(els.name.value, 'Jogador 1') });
  });

  els.join.addEventListener('click', () => {
    setLobbyMsg('');
    const code = els.code.value.trim().toUpperCase();
    if (!code) return setLobbyMsg('Digite o código da sala.');
    socket.emit('join_room', { code, name: nameOr(els.name.value, 'Jogador 2') });
  });

  els.leave.addEventListener('click', () => {
    socket.emit('leave_room');
    clearSession();
    session = null;
    room = null;
    showGame(false);
    setLobbyMsg('');
  });

  // ---------- Socket ----------

  socket.on('connect', () => {
    reconnectNote = '';
    const s = saved();
    if (s && s.code && s.sessionId && !session) {
      socket.emit('rejoin_room', { code: s.code, sessionId: s.sessionId });
    } else if (session) {
      socket.emit('rejoin_room', { code: session.code, sessionId: session.sessionId });
    }
  });

  socket.on('room_joined', (data) => {
    session = { code: data.code, sessionId: data.sessionId, color: data.color };
    saveSession({ code: data.code, sessionId: data.sessionId });
    showGame(true);
  });

  socket.on('room_state', (data) => {
    const previous = room;
    room = {
      code: data.code,
      waiting: data.waiting,
      state: data.state ? { ...data.state, color: data.color } : null,
      players: data.players,
      rematchVotes: data.rematchVotes,
      rematchMine: previous ? previous.rematchMine : false,
    };
    if (session) session.color = data.color;
    if (data.state && data.state.result) room.rematchMine = false;
    // Limpa seleção se o lance mudou o turno
    if (!data.state || data.state.current !== data.color) {
      selected = null;
      targets = [];
    }
    reconnectNote = '';
    render();
  });

  socket.on('room_error', (data) => {
    const msg = data && data.message ? data.message : 'Erro.';
    if (session) {
      // Erro durante a partida (ex.: lance inválido) só aparece no status
      if (/expirad|inválida|não encontrada/i.test(msg)) {
        clearSession();
        session = null;
        room = null;
        showGame(false);
        setLobbyMsg(msg);
        return;
      }
      els.status.textContent = msg;
      return;
    }
    setLobbyMsg(msg);
  });

  socket.on('opponent_reconnecting', () => {
    reconnectNote = 'Adversário reconectando...';
    render();
  });

  socket.on('opponent_left', () => {
    reconnectNote = '';
    clearSession();
    session = null;
    room = null;
    showGame(false);
    setLobbyMsg('O adversário saiu da sala.');
  });

  render();
})();
