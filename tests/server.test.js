const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { io: connect } = require('socket.io-client');
const { server, io: serverIo, rooms } = require('../server');

let url;

before(() => new Promise((resolve) => {
  server.listen(0, '127.0.0.1', () => {
    url = `http://127.0.0.1:${server.address().port}`;
    resolve();
  });
}));

after(() => new Promise((resolve) => {
  for (const room of rooms.values()) room.seats.forEach((s) => s.timer && clearTimeout(s.timer));
  rooms.clear();
  const t = setTimeout(resolve, 1000);
  serverIo.close(() => { clearTimeout(t); resolve(); });
}));

function client() {
  const socket = connect(url, { transports: ['websocket'], forceNew: true });
  const inbox = [];
  socket.on('room_state', (d) => inbox.push({ type: 'state', d }));
  socket.on('room_joined', (d) => inbox.push({ type: 'joined', d }));
  socket.on('room_error', (d) => inbox.push({ type: 'error', d }));
  socket.on('opponent_left', () => inbox.push({ type: 'left' }));
  const next = (type, pred = () => true, timeout = 3000) => new Promise((resolve, reject) => {
    const started = Date.now();
    const tick = () => {
      const i = inbox.findIndex((m) => m.type === type && pred(m.d));
      if (i !== -1) return resolve(inbox.splice(i, 1)[0].d);
      if (Date.now() - started > timeout) return reject(new Error('timeout esperando ' + type));
      setTimeout(tick, 10);
    };
    tick();
  });
  const ready = () => new Promise((r) => socket.on('connect', r));
  return { socket, next, ready, inbox };
}

const sq = (n) => (8 - +n[1]) * 8 + 'abcdefgh'.indexOf(n[0]);

async function twoPlayers() {
  const a = client();
  const b = client();
  await Promise.all([a.ready(), b.ready()]);
  a.socket.emit('create_room', { name: 'Ana' });
  const created = await a.next('joined');
  b.socket.emit('join_room', { code: created.code, name: 'Bruno' });
  const joinedB = await b.next('joined');
  const live = (d) => !d.waiting;
  const stateA = await a.next('state', live);
  const stateB = await b.next('state', live);
  return { a, b, code: created.code, joinedB, stateA, stateB };
}

test('criar e entrar em sala; cada jogador recebe sua cor', async () => {
  const { a, b, stateA, stateB, joinedB } = await twoPlayers();
  assert.equal(stateA.color, 'w');
  assert.equal(joinedB.color, 'b');
  assert.equal(stateB.color, 'b');
  assert.equal(stateA.waiting, false);
  assert.equal(stateA.state.names.w, 'Ana');
  assert.equal(stateA.state.names.b, 'Bruno');
  a.socket.disconnect();
  b.socket.disconnect();
});

test('código inexistente e sala cheia retornam erro', async () => {
  const a = client();
  const c = client();
  await Promise.all([a.ready(), c.ready()]);
  a.socket.emit('join_room', { code: 'ZZZZZZ' });
  assert.match((await a.next('error')).message, /não encontrada/);

  const p = await twoPlayers();
  const late = client();
  await late.ready();
  late.socket.emit('join_room', { code: p.code });
  assert.match((await late.next('error')).message, /cheia/);
  [p.a, p.b, a, c, late].forEach((x) => x.socket.disconnect());
});

test('lance válido vai para os dois; jogada fora da vez é recusada', async () => {
  const p = await twoPlayers();
  p.b.socket.emit('move', { from: sq('e7'), to: sq('e5') });
  assert.match((await p.b.next('error')).message, /Não é sua vez/);

  p.a.socket.emit('move', { from: sq('e2'), to: sq('e4') });
  const sa = await p.a.next('state', (d) => d.state && d.state.board[sq('e4')]);
  const sb = await p.b.next('state', (d) => d.state && d.state.board[sq('e4')]);
  assert.equal(sa.state.board[sq('e4')].t, 'p');
  assert.equal(sb.state.board[sq('e4')].t, 'p');
  assert.ok(sa.state.log.some((l) => l.kind === 'move' && l.text.includes('e2-e4')));
  p.a.socket.disconnect();
  p.b.socket.disconnect();
});

test('reconexão com sessionId restaura a cor e o estado', async () => {
  const p = await twoPlayers();
  const { code } = p;
  const sessionId = p.joinedB.sessionId;
  p.b.socket.disconnect();
  await p.a.next('state', (d) => !d.players[1].connected);

  const again = client();
  await again.ready();
  again.socket.emit('rejoin_room', { code, sessionId });
  const joined = await again.next('joined');
  assert.equal(joined.color, 'b');
  const st = await again.next('state');
  assert.equal(st.state.color, 'b');
  p.a.socket.disconnect();
  again.socket.disconnect();
});

test('sair da sala avisa o adversário e destrói a sala', async () => {
  const p = await twoPlayers();
  p.b.socket.emit('leave_room');
  await p.a.next('left');
  assert.equal(rooms.has(p.code), false);
  p.a.socket.disconnect();
});
