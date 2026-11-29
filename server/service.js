import express from 'express';
import { createServer } from 'node:http';
import { randomUUID, randomInt } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import { addPlayer, advance, command, createRoom, getFilteredStateForPlayer, requireRule, RuleError } from './engine.js';

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const roomLifetime = 2 * 60 * 60 * 1000;

export function createService({ clock = Date.now } = {}) {
  const app = express();
  const http = createServer(app);
  const io = new Server(http, { maxHttpBufferSize: 16_384, serveClient: false });
  const rooms = new Map();
  app.get('/api/health', (_req, res) => res.set('Cache-Control', 'no-store').json({ ok: true }));
  app.use(express.static(fileURLToPath(new URL('../client/dist/', import.meta.url))));

  function publish(session) {
    for (const [id, socket] of session.connections) {
      const state = getFilteredStateForPlayer(session.room, id);
      const serialized = JSON.stringify(state);
      // Suppress even update traffic caused solely by someone else's secret action.
      if (serialized === socket.data.lastState) continue;
      socket.data.lastState = serialized;
      socket.emit('state', state);
    }
  }

  function publishPresence(session) {
    const absent = session.room.players.filter(p => !session.connections.has(p.id)).map(p => p.id);
    for (const socket of session.connections.values()) socket.emit('presence', absent);
  }

  function bind(session, playerId, socket) {
    const old = session.connections.get(playerId);
    if (old && old !== socket) {
      old.emit('replaced');
      session.connections.delete(playerId);
      old.disconnect(true);
    }
    socket.data.session = session;
    socket.data.playerId = playerId;
    session.connections.set(playerId, socket);
    publishPresence(session);
    session.lastActivity = clock();
  }

  function issue(session, id, socket) {
    const token = randomUUID();
    session.tokens.set(token, id);
    bind(session, id, socket);
    return { code: session.room.code, playerToken: token };
  }

  function expire(session) {
    rooms.delete(session.room.code);
    for (const socket of session.connections.values()) {
      socket.emit('expired');
      delete socket.data.session;
      delete socket.data.lastState;
    }
    session.connections.clear();
    session.tokens.clear();
  }

  function sync(session) {
    const now = clock();
    if (now - session.lastActivity >= roomLifetime) {
      expire(session);
      return false;
    }
    const g = session.room.game;
    if (g.deadline != null && g.deadline <= now) {
      advance(session.room, now);
      publish(session);
    }
    return true;
  }

  function tick() {
    for (const session of rooms.values()) sync(session);
  }
  const timer = setInterval(tick, 200);
  timer.unref();

  io.on('connection', socket => {
    function handle(event, action) {
      socket.on(event, (data, ack) => {
        if (typeof ack !== 'function') return;
        try {
          requireRule(data && typeof data === 'object' && !Array.isArray(data), 'Invalid request.');
          const result = action(data);
          ack({ ok: true, ...result });
          publish(socket.data.session);
        } catch (error) {
          if (!(error instanceof RuleError)) console.error(error);
          ack({ ok: false, error: error instanceof RuleError ? error.message : 'Request failed.' });
        }
      });
    }

    handle('create', data => {
      requireRule(!socket.data.session, 'Already in a room.');
      let code;
      do {
        code = Array.from({ length: 4 }, () => alphabet[randomInt(alphabet.length)]).join('');
      } while (rooms.has(code));
      const room = createRoom(code, data.name, data.mode);
      const session = { room, tokens: new Map(), connections: new Map(), lastActivity: clock() };
      rooms.set(code, session);
      return issue(session, room.hostId, socket);
    });

    function findSession(data) {
      requireRule(!socket.data.session, 'Already in a room.');
      const session = typeof data.code === 'string' && rooms.get(data.code.toUpperCase());
      requireRule(session && sync(session), 'Room unavailable.');
      return session;
    }
    handle('join', data => {
      const session = findSession(data);
      return issue(session, addPlayer(session.room, data.name), socket);
    });
    function rejoin(data) {
      const session = findSession(data);
      const id = session.tokens.get(data.playerToken);
      requireRule(id, 'Session unavailable.');
      bind(session, id, socket);
    }
    handle('resume', rejoin);
    handle('rejoin_room', data => rejoin({ code: data.roomCode, playerToken: data.playerToken }));
    handle('command', data => {
      const { session, playerId } = socket.data;
      requireRule(session && session.connections.get(playerId) === socket && sync(session), 'Session unavailable.');
      command(session.room, playerId, data, clock());
      session.lastActivity = clock();
    });
    socket.on('disconnect', () => {
      const { session, playerId } = socket.data;
      if (session?.connections.get(playerId) === socket) {
        session.connections.delete(playerId);
        publishPresence(session);
      }
    });
  });
  return { http, tick, close: () => {
    clearInterval(timer);
    return new Promise(resolve => io.close(resolve));
  } };
}
