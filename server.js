'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const { Room } = require('./sc');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon',
};
const rooms = new Map();
const sockets = new Map(); // ws -> { room, pid }

function genCode() {
  const L = 'ABCDEFGHJKMNPQRSTUVWXYZ';
  for (let t = 0; t < 50; t++) {
    let c = ''; for (let i = 0; i < 4; i++) c += L[Math.floor(Math.random() * L.length)];
    if (!rooms.has(c)) return c;
  }
  return 'R' + Date.now().toString(36).slice(-3).toUpperCase();
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/health') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('ok rooms=' + rooms.size); }
  let file = decodeURIComponent(url.pathname);
  if (file === '/') file = '/index.html';
  const full = path.normalize(path.join(PUBLIC, file));
  if (!full.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end('no'); }
  fs.readFile(full, (err, data) => {
    if (err) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('not found'); }
    const ext = path.extname(full);
    res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream', 'cache-control': ext === '.html' ? 'no-cache' : 'public, max-age=300', 'x-content-type-options': 'nosniff' });
    res.end(data);
  });
});

function sendState(room) {
  for (const [ws, link] of sockets) {
    if (link.room !== room) continue;
    if (!room.p(link.pid)) {
      sockets.delete(ws);
      if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'kicked' }));
      continue;
    }
    if (ws.readyState === 1) ws.send(JSON.stringify(room.view(link.pid)));
  }
}

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
wss.on('connection', (ws) => {
  ws.isAlive = true; ws.budget = 30;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', (raw) => {
    if (--ws.budget < 0) return;
    let m; try { m = JSON.parse(raw.toString()); } catch (e) { return; }
    if (!m || typeof m.t !== 'string') return;
    const now = Date.now();
    const link = sockets.get(ws);

    if (m.t === 'join') {
      if (link) return;
      let code = String(m.room || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
      const create = !code;
      if (create) code = genCode();
      let room = rooms.get(code);
      if (!room) {
        if (!create && !m.create) return ws.send(JSON.stringify({ t: 'error', msg: 'No room called ' + code + '. Check the code, or start a new room.' }));
        room = new Room(code); rooms.set(code, room);
      }
      const token = typeof m.token === 'string' && m.token.length >= 16 && m.token.length <= 64 ? m.token : null;
      let pl = token && room.players.find((x) => x.token === token);
      if (pl) {
        if (pl.ws && pl.ws !== ws) { try { sockets.delete(pl.ws); pl.ws.close(); } catch (e) {} }
        pl.ws = ws; pl.connected = true; pl.offlineSince = 0;
        sockets.set(ws, { room, pid: pl.id });
        ws.send(JSON.stringify({ t: 'joined', token, room: code }));
        return sendState(room);
      }
      const tok = crypto.randomBytes(16).toString('hex');
      const r = room.addHuman(m.name, tok);
      if (r.error) return ws.send(JSON.stringify({ t: 'error', msg: r.error }));
      r.player.ws = ws;
      sockets.set(ws, { room, pid: r.player.id });
      ws.send(JSON.stringify({ t: 'joined', token: tok, room: code }));
      return sendState(room);
    }
    if (!link) return;
    if (m.t === 'leave') {
      const { room, pid } = link;
      sockets.delete(ws);
      if (!room.removePlayer(pid)) { const pl = room.p(pid); if (pl) { pl.connected = false; pl.ws = null; pl.offlineSince = now; } }
      return sendState(room);
    }
    if (m.t === 'ping') return ws.send(JSON.stringify({ t: 'pong' }));
    if (link.room.act(link.pid, m, now)) sendState(link.room);
  });
  ws.on('close', () => {
    const link = sockets.get(ws);
    if (!link) return;
    sockets.delete(ws);
    const pl = link.room.p(link.pid);
    if (pl && pl.ws === ws) { pl.connected = false; pl.ws = null; pl.offlineSince = Date.now(); sendState(link.room); }
  });
  ws.on('error', () => {});
});

setInterval(() => { for (const ws of wss.clients) { ws.budget = 30; } }, 2000);
setInterval(() => {
  for (const ws of wss.clients) { if (!ws.isAlive) { ws.terminate(); continue; } ws.isAlive = false; ws.ping(); }
}, 25000);
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    let changed = false;
    // drop players who left the lobby for good
    if (room.phase === 'lobby' || room.phase === 'over') {
      for (const pl of room.players.slice()) if (!pl.isBot && !pl.connected && pl.offlineSince && now - pl.offlineSince > 45000) { room.removePlayer(pl.id); changed = true; }
    }
    if (room.humansConnected() === 0) {
      if (now - room.lastActive > 30 * 60 * 1000 || (room.players.every((x) => x.isBot))) rooms.delete(code);
      continue;
    }
    room.lastActive = Math.max(room.lastActive, now - 1);
    while (room.tick(now)) changed = true;
    if (changed) sendState(room);
  }
}, 200);

server.listen(PORT, () => console.log('Shadow Council listening on ' + PORT));
