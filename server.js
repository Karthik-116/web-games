'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const { Room, TICK_MS, MAX_HUMANS, cleanName } = require('./game');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.json': 'application/json', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json',
};

const rooms = new Map();

function genCode() {
  const letters = 'ABCDEFGHJKMNPQRSTUVWXYZ';
  for (let t = 0; t < 50; t++) {
    let c = '';
    for (let i = 0; i < 4; i++) c += letters[Math.floor(Math.random() * letters.length)];
    if (!rooms.has(c)) return c;
  }
  return 'R' + Date.now().toString(36).slice(-3).toUpperCase();
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/health') {
    res.writeHead(200, { 'content-type': 'text/plain' });
    return res.end('ok rooms=' + rooms.size);
  }
  let file = decodeURIComponent(url.pathname);
  if (file === '/') file = '/index.html';
  const full = path.normalize(path.join(PUBLIC, file));
  if (!full.startsWith(PUBLIC + path.sep) && full !== PUBLIC) { res.writeHead(403); return res.end('no'); }
  fs.readFile(full, (err, data) => {
    if (err) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('not found'); }
    const ext = path.extname(full);
    res.writeHead(200, {
      'content-type': MIME[ext] || 'application/octet-stream',
      'cache-control': ext === '.html' ? 'no-cache' : 'public, max-age=300',
      'x-content-type-options': 'nosniff',
    });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 2048 });

wss.on('connection', (ws) => {
  let room = null;
  let player = null;
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', (raw) => {
    let m;
    try { m = JSON.parse(raw.toString()); } catch (e) { return; }
    if (!m || typeof m.t !== 'string') return;

    if (m.t === 'join') {
      if (player) return;
      let code = String(m.room || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
      if (!code) code = genCode();
      room = rooms.get(code);
      if (!room) { room = new Room(code); rooms.set(code, room); }
      if (room.humans() >= MAX_HUMANS) {
        ws.send(JSON.stringify({ t: 'error', msg: 'Room is full (max ' + MAX_HUMANS + ' players)' }));
        room = null;
        return;
      }
      player = room.addPlayer({ name: cleanName(m.name), ws });
      if (!player) { ws.send(JSON.stringify({ t: 'error', msg: 'Room is full' })); room = null; return; }
      ws.send(JSON.stringify(room.welcome(player)));
      return;
    }
    if (!player || !room) return;
    player.msgBudget--;
    if (player.msgBudget < 0) return;

    if (m.t === 'dir') room.handleDir(player, m.d);
    else if (m.t === 'respawn') room.handleRespawn(player, Date.now());
    else if (m.t === 'ping') ws.send(JSON.stringify({ t: 'pong', ts: m.ts }));
  });

  ws.on('close', () => {
    if (room && player) {
      room.removePlayer(player);
      room.broadcast({ t: 'roster', r: room.roster() });
    }
  });
  ws.on('error', () => {});
});

setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 25000);

setInterval(() => {
  for (const room of rooms.values()) for (const p of room.players.values()) p.msgBudget = 40;
}, 1000);

setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    if (room.humans() === 0) {
      if (now - room.lastHumanAt > 60000) rooms.delete(code);
      continue;
    }
    room.lastHumanAt = now;
    try { room.step(now); } catch (e) { console.error('room error', code, e); }
  }
}, TICK_MS);

server.listen(PORT, () => console.log('Neon Turf listening on ' + PORT));
