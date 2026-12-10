// Servidor Chesuno: salas, reconexão e partida autoritativa (o cliente só envia intenções).
const express = require('express');
const http = require('http');
const crypto = require('crypto');
const path = require('path');
const { Server } = require('socket.io');
const ChesunoGame = require('./shared/game');

const RECONNECT_GRACE_MS = 45000;
const RATE_LIMIT_WINDOW_MS = 2000;
const RATE_LIMIT_MAX_EVENTS = 40;
const MAX_NAME = 18;
const COLORS = ['w', 'b']; // seat 0 = brancas, seat 1 = pretas

const rooms = new Map();

function createApp() {
  const app = express();
  const server = http.createServer(app);
  const io = new Server(server, {
    pingInterval: 10000,
    pingTimeout: 10000,
    connectionStateRecovery: { maxDisconnectionDuration: 60000 },
  });

  app.use(express.static(path.join(__dirname, 'public')));
  app.use('/shared', express.static(path.join(__dirname, 'shared')));
  app.get('/health', (req, res) => res.json({ ok: true }));

  return { app, server, io };
}

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function isRateLimited(socket) {
  const now = Date.now();
  const rl = socket.data.rateLimit;
  if (!rl || now > rl.resetAt) {
    socket.data.rateLimit = { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS };
    return false;
  }
  rl.count += 1;
  return rl.count > RATE_LIMIT_MAX_EVENTS;
}

function cleanName(value, fallback) {
  const name = String(value || '').trim().slice(0, MAX_NAME);
  return name || fallback;
}

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code;
  do {
    code = '';
    for (let i = 0; i < 6; i++) code += chars[crypto.randomInt(chars.length)];
  } while (rooms.has(code));
  return code;
}

function createRoom(code) {
  return {
    code,
    game: null,
    seats: [
      { name: 'Jogador 1', sessionId: null, socketId: null, connected: false, timer: null },
      { name: 'Jogador 2', sessionId: null, socketId: null, connected: false, timer: null },
    ],
    rematchVotes: new Set(),
  };
}

function seatOf(room, socketId) {
  return room.seats.findIndex((s) => s.socketId === socketId);
}

function destroyRoom(room) {
  room.seats.forEach((s) => {
    if (s.timer) clearTimeout(s.timer);
    s.timer = null;
  });
  rooms.delete(room.code);
}

function emitRoomState(io, room) {
  const names = room.seats.map((s) => s.name);
  room.seats.forEach((seat, idx) => {
    if (!seat.socketId || !seat.connected) return;
    const payload = {
      code: room.code,
      color: COLORS[idx],
      players: [
        { name: names[0], color: 'w', connected: room.seats[0].connected },
        { name: names[1], color: 'b', connected: room.seats[1].connected },
      ],
      waiting: !room.game,
      state: room.game ? room.game.viewFor(COLORS[idx]) : null,
      rematchVotes: room.rematchVotes.size,
    };
    io.to(seat.socketId).emit('room_state', payload);
  });
}

function startGame(room) {
  room.game = new ChesunoGame(Math.random, { w: room.seats[0].name, b: room.seats[1].name });
  room.rematchVotes = new Set();
}

function attachSocket(socket, room, idx, sessionId) {
  const seat = room.seats[idx];
  seat.socketId = socket.id;
  seat.sessionId = sessionId;
  seat.connected = true;
  if (seat.timer) {
    clearTimeout(seat.timer);
    seat.timer = null;
  }
  socket.join(room.code);
  socket.data.roomCode = room.code;
}

function detachSocket(socket) {
  const code = socket.data.roomCode;
  socket.data.roomCode = null;
  if (code) socket.leave(code);
  return code;
}

function install(io) {
  io.on('connection', (socket) => {
    const fail = (message) => socket.emit('room_error', { message });

    socket.on('create_room', (payload) => {
      if (isRateLimited(socket)) return;
      const data = isPlainObject(payload) ? payload : {};
      detachSocket(socket);
      const code = generateRoomCode();
      const room = createRoom(code);
      room.seats[0].name = cleanName(data.name, 'Jogador 1');
      rooms.set(code, room);

      const sessionId = crypto.randomUUID();
      attachSocket(socket, room, 0, sessionId);
      socket.emit('room_joined', { code, sessionId, color: 'w' });
      emitRoomState(io, room);
    });

    socket.on('join_room', (payload) => {
      if (isRateLimited(socket)) return;
      if (!isPlainObject(payload)) return fail('Dados inválidos.');
      const code = String(payload.code || '').trim().toUpperCase();
      const room = rooms.get(code);
      if (!room) return fail('Sala não encontrada.');
      if (room.seats[1].sessionId) return fail('Esta sala já está cheia.');

      detachSocket(socket);
      room.seats[1].name = cleanName(payload.name, 'Jogador 2');
      const sessionId = crypto.randomUUID();
      attachSocket(socket, room, 1, sessionId);
      startGame(room);
      socket.emit('room_joined', { code, sessionId, color: 'b' });
      emitRoomState(io, room);
    });

    socket.on('rejoin_room', (payload) => {
      if (isRateLimited(socket)) return;
      if (!isPlainObject(payload)) return fail('Dados inválidos.');
      const code = String(payload.code || '').trim().toUpperCase();
      const sessionId = String(payload.sessionId || '');
      const room = rooms.get(code);
      const idx = room ? room.seats.findIndex((s) => s.sessionId === sessionId) : -1;
      if (idx === -1) return fail('Sessão expirada ou sala não encontrada.');

      detachSocket(socket);
      attachSocket(socket, room, idx, sessionId);
      socket.emit('room_joined', { code, sessionId, color: COLORS[idx] });
      emitRoomState(io, room);
    });

    socket.on('leave_room', () => {
      if (isRateLimited(socket)) return;
      const code = socket.data.roomCode;
      const room = rooms.get(code);
      detachSocket(socket);
      if (!room) return;
      socket.to(code).emit('opponent_left');
      destroyRoom(room);
    });

    socket.on('move', (payload) => {
      if (isRateLimited(socket)) return;
      if (!isPlainObject(payload)) return;
      const { from, to } = payload;
      if (!Number.isInteger(from) || !Number.isInteger(to)) return;
      if (from < 0 || from > 63 || to < 0 || to > 63) return;

      const room = rooms.get(socket.data.roomCode);
      if (!room || !room.game) return;
      const idx = seatOf(room, socket.id);
      if (idx === -1 || room.game.current !== COLORS[idx]) return fail('Não é sua vez.');
      if (!room.game.makeMove(from, to)) return fail('Lance inválido.');
      emitRoomState(io, room);
    });

    socket.on('pass', () => {
      if (isRateLimited(socket)) return;
      const room = rooms.get(socket.data.roomCode);
      if (!room || !room.game) return;
      const idx = seatOf(room, socket.id);
      if (idx === -1 || room.game.current !== COLORS[idx]) return fail('Não é sua vez.');
      room.game.passTurn();
      emitRoomState(io, room);
    });

    socket.on('rematch', () => {
      if (isRateLimited(socket)) return;
      const room = rooms.get(socket.data.roomCode);
      if (!room || !room.game || !room.game.result) return;
      const idx = seatOf(room, socket.id);
      if (idx === -1) return;
      room.rematchVotes.add(idx);
      if (room.rematchVotes.size === 2) {
        startGame(room);
      }
      emitRoomState(io, room);
    });

    socket.on('disconnect', () => {
      const code = socket.data.roomCode;
      const room = rooms.get(code);
      if (!room) return;
      const idx = seatOf(room, socket.id);
      if (idx === -1) return;

      const seat = room.seats[idx];
      seat.connected = false;
      seat.socketId = null;
      if (!room.seats[1 - idx].sessionId) {
        destroyRoom(room);
        return;
      }
      io.to(code).emit('opponent_reconnecting', { graceMs: RECONNECT_GRACE_MS });
      seat.timer = setTimeout(() => {
        if (!rooms.has(code)) return;
        io.to(code).emit('opponent_left');
        destroyRoom(room);
      }, RECONNECT_GRACE_MS);
      emitRoomState(io, room);
    });
  });
}

// Limite simples de rate por socket (aplicado via isRateLimited nos eventos).
const { app, server, io } = createApp();
install(io);

if (require.main === module) {
  const PORT = process.env.PORT || 3000;
  server.listen(PORT, () => {
    console.log(`Chesuno rodando na porta ${PORT}`);
  });
}

module.exports = { app, server, io, rooms };
