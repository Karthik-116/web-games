'use strict';
/**
 * Neon Turf - authoritative game logic (no networking in here, so it is testable).
 * Grid game: move one cell per tick, leave a trail outside your turf, close the loop to
 * claim everything inside. Cross someone's trail and they are eliminated.
 */

const W = 60;
const H = 60;
const TICK_MS = 120;
const ROUND_MS = Number(process.env.NT_ROUND_MS) || 180000;

const RESULTS_MS = Number(process.env.NT_RESULTS_MS) || 10000;
const RESPAWN_MIN_MS = 1200;
const RESPAWN_AUTO_MS = 6000;
const BOT_RESPAWN_MS = 2500;
const MAX_HUMANS = 10;
const MIN_BOTS = 3;
const MAX_BOTS = 6;
const TARGET_TOTAL = 8;
const MAX_SLOT = 24;

const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];

const PALETTE = [
  '#00e5ff', '#ff3d81', '#b6ff3b', '#ffb020', '#a56bff', '#2dffb2',
  '#ff6a3d', '#4d7cff', '#ffe83d', '#ff4df0', '#3dff6a', '#ff3d3d',
  '#3dd5ff', '#c8ff8a', '#ff9ad5', '#9aa8ff',
];

const BOT_NAMES = [
  'Vex', 'Nova', 'Kilo', 'Zed', 'Pixel', 'Orbit', 'Blitz', 'Echo', 'Rogue', 'Jinx',
  'Comet', 'Volt', 'Sable', 'Rift', 'Moxie', 'Drift', 'Flux', 'Onyx', 'Tango', 'Wisp',
];

const rnd = (n) => Math.floor(Math.random() * n);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function cleanName(s) {
  s = String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>&"'`\\]/g, '').trim().slice(0, 14);
  return s || 'Player';
}

class Room {
  constructor(code) {
    this.code = code;
    this.grid = new Uint8Array(W * H);
    this.counts = new Int32Array(MAX_SLOT + 1);
    this.players = new Map();
    this.phase = 'play';
    this.roundNo = 1;
    this.roundEnd = 0;
    this.resultsEnd = 0;
    this.lastResults = null;
    this.tickN = 0;
    this.changes = [];
    this.events = [];
    this.rosterDirty = true;
    this.nextBotCheck = 0;
    this.lastHumanAt = Date.now();
    this.lastTickAt = 0;
    this.started = false;
  }

  // ---------- helpers ----------
  humans() {
    let n = 0;
    for (const p of this.players.values()) if (!p.isBot) n++;
    return n;
  }

  allocSlot() {
    for (let s = 1; s <= MAX_SLOT; s++) if (!this.players.has(s)) return s;
    return 0;
  }

  setOwner(idx, owner) {
    const old = this.grid[idx];
    if (old === owner) return false;
    this.counts[old]--;
    this.counts[owner]++;
    this.grid[idx] = owner;
    this.changes.push(idx, owner);
    return true;
  }

  pct(slot) {
    return (this.counts[slot] / (W * H)) * 100;
  }

  // ---------- players ----------
  addPlayer({ name, ws, isBot }) {
    const slot = this.allocSlot();
    if (!slot) return null;
    const p = {
      slot,
      name: cleanName(name),
      ws: ws || null,
      isBot: !!isBot,
      color: (slot - 1) % PALETTE.length,
      x: 0, y: 0, dir: 0,
      queue: [],
      trail: [],
      trailSet: new Set(),
      alive: false,
      diedAt: 0,
      wins: 0, kills: 0, deaths: 0,
      bot: isBot ? { mode: 'plan', tx: 0, ty: 0, steps: 0, hx: 0, hy: 0, homeAge: 99 } : null,
      msgBudget: 40,
    };
    this.players.set(slot, p);
    if (this.phase === 'play') this.spawn(p, Date.now());
    this.rosterDirty = true;
    return p;
  }

  removePlayer(p) {
    if (!this.players.has(p.slot)) return;
    this.freeTerritory(p.slot);
    this.players.delete(p.slot);
    this.rosterDirty = true;
    if (!p.isBot) this.lastHumanAt = Date.now();
  }

  freeTerritory(slot) {
    if (this.counts[slot] <= 0) return;
    for (let i = 0; i < W * H; i++) if (this.grid[i] === slot) this.setOwner(i, 0);
  }

  spawn(p, now) {
    let cx = -1, cy = -1;
    for (let tries = 0; tries < 80; tries++) {
      const x = 3 + rnd(W - 6);
      const y = 3 + rnd(H - 6);
      let ok = true;
      for (let yy = y - 2; yy <= y + 2 && ok; yy++) {
        for (let xx = x - 2; xx <= x + 2; xx++) {
          if (this.grid[yy * W + xx] !== 0) { ok = false; break; }
        }
      }
      if (ok) {
        for (const q of this.players.values()) {
          if (q !== p && q.alive && Math.abs(q.x - x) + Math.abs(q.y - y) < 8) { ok = false; break; }
        }
      }
      if (ok) { cx = x; cy = y; break; }
    }
    if (cx < 0) { cx = 3 + rnd(W - 6); cy = 3 + rnd(H - 6); }
    for (let yy = cy - 1; yy <= cy + 1; yy++) {
      for (let xx = cx - 1; xx <= cx + 1; xx++) this.setOwner(yy * W + xx, p.slot);
    }
    p.x = cx; p.y = cy;
    const mx = W / 2 - cx, my = H / 2 - cy;
    p.dir = Math.abs(mx) > Math.abs(my) ? (mx > 0 ? 1 : 3) : (my > 0 ? 2 : 0);
    p.queue = [];
    p.trail = [];
    p.trailSet = new Set();
    p.alive = true;
    p.spawnedAt = now;
    if (p.bot) { p.bot.mode = 'plan'; p.bot.steps = 0; }
    this.rosterDirty = true;
  }

  kill(p, byPlayer, why, now) {
    if (!p.alive) return;
    p.alive = false;
    p.diedAt = now;
    p.deaths++;
    p.queue = [];
    p.trail = [];
    p.trailSet = new Set();
    this.freeTerritory(p.slot);
    if (byPlayer && byPlayer !== p) byPlayer.kills++;
    this.events.push({ k: 'death', s: p.slot, x: p.x, y: p.y, by: byPlayer && byPlayer !== p ? byPlayer.slot : 0, why });
    this.rosterDirty = true;
  }

  capture(p) {
    const grid = this.grid;
    for (const idx of p.trail) this.setOwner(idx, p.slot);
    p.trail = [];
    p.trailSet = new Set();

    const visited = new Uint8Array(W * H);
    const stack = [];
    const push = (i) => {
      if (!visited[i] && grid[i] !== p.slot) { visited[i] = 1; stack.push(i); }
    };
    for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x); }
    for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1); }
    while (stack.length) {
      const i = stack.pop();
      const x = i % W, y = (i / W) | 0;
      if (x > 0) push(i - 1);
      if (x < W - 1) push(i + 1);
      if (y > 0) push(i - W);
      if (y < H - 1) push(i + W);
    }
    let gained = 0, sx = 0, sy = 0;
    for (let i = 0; i < W * H; i++) {
      if (!visited[i] && grid[i] !== p.slot) {
        this.setOwner(i, p.slot);
        gained++; sx += i % W; sy += (i / W) | 0;
      }
    }
    // also count the trail cells that were converted
    if (gained > 0) {
      this.events.push({ k: 'cap', s: p.slot, g: gained, x: sx / gained, y: sy / gained });
    } else {
      this.events.push({ k: 'cap', s: p.slot, g: 0, x: p.x, y: p.y });
    }
    this.rosterDirty = true;
  }

  // ---------- input ----------
  handleDir(p, d) {
    if (!p.alive || !(d >= 0 && d <= 3) || (d | 0) !== d) return;
    const last = p.queue.length ? p.queue[p.queue.length - 1] : p.dir;
    if (d === last || d === (last + 2) % 4) return;
    if (p.queue.length < 2) p.queue.push(d);
  }

  handleRespawn(p, now) {
    if (this.phase !== 'play' || p.alive) return;
    if (now - p.diedAt < RESPAWN_MIN_MS) return;
    this.spawn(p, now);
  }

  // ---------- bots ----------
  botThink(p) {
    const b = p.bot;
    const grid = this.grid;
    const idx = p.y * W + p.x;
    const inside = grid[idx] === p.slot;

    if (inside && p.trail.length === 0 && b.mode !== 'out') {
      const a = 3 + rnd(8), c = 3 + rnd(8);
      const d = rnd(4);
      const perp = (d + (rnd(2) ? 1 : 3)) % 4;
      b.tx = clamp(p.x + DX[d] * a + DX[perp] * c, 1, W - 2);
      b.ty = clamp(p.y + DY[d] * a + DY[perp] * c, 1, H - 2);
      b.mode = 'out';
      b.steps = 0;
    }
    if (b.mode === 'out') {
      b.steps++;
      if ((p.x === b.tx && p.y === b.ty) || b.steps > 50) { b.mode = 'home'; b.homeAge = 99; }
    }
    if (b.mode === 'home') {
      if (inside && p.trail.length === 0) { b.mode = 'plan'; }
      else if (b.homeAge++ >= 5) {
        b.homeAge = 0;
        let best = 1e9, hx = W >> 1, hy = H >> 1;
        for (let i = 0; i < W * H; i++) {
          if (grid[i] === p.slot) {
            const x = i % W, y = (i / W) | 0;
            const d = Math.abs(x - p.x) + Math.abs(y - p.y);
            if (d < best) { best = d; hx = x; hy = y; }
          }
        }
        b.hx = hx; b.hy = hy;
      }
    }
    const tx = b.mode === 'home' ? b.hx : b.tx;
    const ty = b.mode === 'home' ? b.hy : b.ty;

    let bestD = -1, bestScore = -1e9;
    for (let d = 0; d < 4; d++) {
      if (d === (p.dir + 2) % 4) continue;
      const nx = p.x + DX[d], ny = p.y + DY[d];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const nidx = ny * W + nx;
      if (p.trailSet.has(nidx)) continue;
      let score = -(Math.abs(nx - tx) + Math.abs(ny - ty)) + Math.random() * 0.6;
      if (d === p.dir) score += 0.35;
      if (nx === 0 || ny === 0 || nx === W - 1 || ny === H - 1) score -= 1.5;
      for (const q of this.players.values()) {
        if (q === p || !q.alive) continue;
        if (q.trailSet.has(nidx)) score += 9;
        else if (Math.abs(q.x - nx) + Math.abs(q.y - ny) <= 1 && !inside) score -= 4;
      }
      if (score > bestScore) { bestScore = score; bestD = d; }
    }
    if (bestD >= 0) p.queue = [bestD];
  }

  manageBots(now) {
    this.nextBotCheck = now + 1000;
    const humans = this.humans();
    if (humans === 0) {
      for (const p of [...this.players.values()]) if (p.isBot) this.removePlayer(p);
      return;
    }
    const want = clamp(TARGET_TOTAL - humans, MIN_BOTS, MAX_BOTS);
    const bots = [...this.players.values()].filter((p) => p.isBot);
    if (bots.length < want) {
      const used = new Set(bots.map((b) => b.name));
      for (let i = bots.length; i < want; i++) {
        let name = BOT_NAMES[rnd(BOT_NAMES.length)];
        for (let t = 0; t < 10 && used.has(name); t++) name = BOT_NAMES[rnd(BOT_NAMES.length)];
        used.add(name);
        this.addPlayer({ name, isBot: true });
      }
    } else if (bots.length > want) {
      for (let i = 0; i < bots.length - want; i++) this.removePlayer(bots[i]);
    }
  }

  // ---------- rounds ----------
  startRound(now) {
    this.phase = 'play';
    this.roundNo++;
    this.grid.fill(0);
    this.counts.fill(0);
    this.changes = [];
    this.events = [];
    this.roundEnd = now + ROUND_MS;
    for (const p of this.players.values()) {
      p.kills = 0; p.deaths = 0; p.alive = false;
      p.trail = []; p.trailSet = new Set(); p.queue = [];
    }
    for (const p of this.players.values()) this.spawn(p, now);
    this.rosterDirty = true;
    this.broadcast({ t: 'round', no: this.roundNo, grid: Buffer.from(this.grid).toString('base64'), left: ROUND_MS, roster: this.roster() });
  }

  endRound(now) {
    const list = [...this.players.values()].map((p) => ({
      s: p.slot, n: p.name, c: p.color, b: p.isBot ? 1 : 0,
      pc: this.pct(p.slot), k: p.kills, d: p.deaths,
    }));
    list.sort((a, b) => b.pc - a.pc || b.k - a.k);
    if (list.length && list[0].pc > 0) {
      const w = this.players.get(list[0].s);
      if (w) w.wins++;
      list[0].win = 1;
    }
    this.phase = 'results';
    this.resultsEnd = now + RESULTS_MS;
    this.lastResults = { standings: list, no: this.roundNo };
    for (const p of this.players.values()) { p.alive = false; p.queue = []; }
    this.rosterDirty = true;
    this.broadcast({ t: 'results', standings: list, nextIn: RESULTS_MS, no: this.roundNo });
  }

  // ---------- main tick ----------
  step(now) {
    if (!this.started) {
      this.started = true;
      this.roundEnd = now + ROUND_MS;
    }
    if (this.phase === 'results') {
      if (now >= this.resultsEnd) this.startRound(now);
      return;
    }
    if (now >= this.roundEnd) { this.endRound(now); return; }
    if (now >= this.nextBotCheck) this.manageBots(now);
    this.tickN++;

    const alive = [];
    for (const p of this.players.values()) {
      if (p.alive) alive.push(p);
      else if (p.isBot && now - p.diedAt >= BOT_RESPAWN_MS) this.spawn(p, now);
      else if (!p.isBot && p.diedAt && now - p.diedAt >= RESPAWN_AUTO_MS) this.spawn(p, now);
    }

    for (const p of alive) if (p.isBot) this.botThink(p);

    for (const p of alive) {
      while (p.queue.length) {
        const d = p.queue.shift();
        if (d !== (p.dir + 2) % 4) { p.dir = d; break; }
      }
      p.nx = p.x + DX[p.dir];
      p.ny = p.y + DY[p.dir];
    }

    const dead = new Map();
    const cellMap = new Map();
    for (const p of alive) {
      if (p.nx < 0 || p.ny < 0 || p.nx >= W || p.ny >= H) { dead.set(p.slot, { by: null, why: 'wall' }); continue; }
      p.nidx = p.ny * W + p.nx;
      const l = cellMap.get(p.nidx);
      if (l) l.push(p); else cellMap.set(p.nidx, [p]);
    }
    for (const l of cellMap.values()) {
      if (l.length > 1) for (const p of l) if (!dead.has(p.slot)) dead.set(p.slot, { by: null, why: 'head' });
    }
    for (const p of alive) {
      if (dead.has(p.slot) && dead.get(p.slot).why === 'wall') continue;
      for (const q of alive) {
        if (!q.trailSet.has(p.nidx)) continue;
        if (q === p) { if (!dead.has(p.slot)) dead.set(p.slot, { by: null, why: 'self' }); }
        else if (!dead.has(q.slot)) dead.set(q.slot, { by: p, why: 'cut' });
      }
    }
    for (const p of alive) {
      const d = dead.get(p.slot);
      if (d) this.kill(p, d.by, d.why, now);
    }
    for (const p of alive) {
      if (dead.has(p.slot)) continue;
      p.x = p.nx; p.y = p.ny;
      const idx = p.nidx;
      if (this.grid[idx] === p.slot) {
        if (p.trail.length) this.capture(p);
      } else {
        p.trail.push(idx);
        p.trailSet.add(idx);
      }
    }
    this.broadcastSnapshot(now);
  }

  // ---------- networking ----------
  roster() {
    const out = [];
    for (const p of this.players.values()) {
      out.push({ s: p.slot, n: p.name, c: p.color, b: p.isBot ? 1 : 0, w: p.wins, k: p.kills, cnt: this.counts[p.slot] });
    }
    return out;
  }

  broadcast(obj) {
    const msg = typeof obj === 'string' ? obj : JSON.stringify(obj);
    for (const p of this.players.values()) {
      if (p.ws && p.ws.readyState === 1 && p.ws.bufferedAmount < 1e6) p.ws.send(msg);
    }
  }

  broadcastSnapshot(now) {
    const pl = [];
    const tr = {};
    for (const p of this.players.values()) {
      pl.push([p.slot, p.x, p.y, p.dir, p.alive ? 1 : 0]);
      if (p.alive && p.trail.length) tr[p.slot] = p.trail;
    }
    const snap = {
      t: 's', n: this.tickN, left: Math.max(0, this.roundEnd - now),
      p: pl, tr, ch: this.changes, ev: this.events,
    };
    if (this.rosterDirty || this.tickN % 8 === 0) {
      snap.r = this.roster();
      this.rosterDirty = false;
    }
    this.changes = [];
    this.events = [];
    this.broadcast(snap);
  }

  welcome(p) {
    return {
      t: 'welcome', you: p.slot, room: this.code, w: W, h: H, tick: TICK_MS,
      palette: PALETTE, grid: Buffer.from(this.grid).toString('base64'),
      roster: this.roster(), phase: this.phase, no: this.roundNo,
      left: Math.max(0, this.roundEnd - Date.now()),
      results: this.phase === 'results' ? this.lastResults : null,
      nextIn: this.phase === 'results' ? Math.max(0, this.resultsEnd - Date.now()) : 0,
    };
  }
}

module.exports = {
  Room, W, H, TICK_MS, ROUND_MS, RESULTS_MS, MAX_HUMANS, PALETTE, DX, DY, cleanName,
};
