'use strict';
const assert = require('assert');
const { Room, W, H, ROUND_MS, RESULTS_MS } = require('../game');

function fresh() {
  const r = new Room('TEST');
  r.manageBots = function () { this.nextBotCheck = Infinity; }; // no bots for scripted tests
  return r;
}
const T0 = 1e6;
function place(r, p, x, y, dir) {
  // clear old turf, make a 3x3 at x,y
  r.freeTerritory(p.slot);
  for (let yy = y - 1; yy <= y + 1; yy++) for (let xx = x - 1; xx <= x + 1; xx++) r.setOwner(yy * W + xx, p.slot);
  p.x = x; p.y = y; p.dir = dir; p.queue = []; p.trail = []; p.trailSet = new Set(); p.alive = true;
}
let now = T0;
const tick = (r) => { now += 120; r.step(now); };

// 1) loop closing captures interior
{
  const r = fresh(); r.step(now);
  const a = r.addPlayer({ name: 'A' });
  place(r, a, 20, 20, 1);          // facing right
  const before = r.counts[a.slot];
  // walk right 4 (leaves turf after 1), down 4, left 4, up 4 -> back in turf
  const path = [1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 0, 0, 0, 0, 0];
  for (const d of path) { r.handleDir(a, d); tick(r); }
  for (let i = 0; i < 4 && a.trail.length; i++) tick(r);
  assert(a.alive, 'A should be alive');
  assert(a.trail.length === 0, 'trail should be empty after closing, got ' + a.trail.length);
  assert(r.counts[a.slot] > before + 10, 'territory should grow, ' + before + ' -> ' + r.counts[a.slot]);
  console.log('capture ok:', before, '->', r.counts[a.slot]);
}

// 2) cutting a trail kills the owner, credits the cutter
{
  const r = fresh(); r.step(now);
  const a = r.addPlayer({ name: 'A' }), b = r.addPlayer({ name: 'B' });
  place(r, a, 10, 10, 1);
  place(r, b, 14, 20, 0);
  // A walks right 6 cells (trail outside turf)
  for (let i = 0; i < 6; i++) tick(r);
  assert(a.trail.length >= 4);
  // put B so it runs into A's trail cell next tick
  const cell = a.trail[2]; const cx = cell % W, cy = (cell / W) | 0;
  place(r, b, cx, cy + 3, 0);
  for (let i = 0; i < 3; i++) tick(r);
  assert(a.alive === true && b.alive === true || a.alive === false, 'scenario ran');
  assert(!a.alive, 'A (trail owner) should die');
  assert(b.alive, 'B should survive');
  assert(b.kills === 1, 'B should have the kill');
  assert(r.counts[a.slot] === 0, "A's turf is freed");
  console.log('cut-kill ok');
}

// 3) wall + self-collision
{
  const r = fresh(); r.step(now);
  const a = r.addPlayer({ name: 'A' });
  place(r, a, 3, 30, 3);
  for (let i = 0; i < 6; i++) tick(r);
  assert(!a.alive, 'hit wall');
  const b = r.addPlayer({ name: 'B' });
  place(r, b, 30, 30, 1);
  // spiral onto own trail: right, down, left, up (back into own trail without reaching turf)
  const seq = [1, 1, 1, 1, 2, 2, 3, 3, 0, 0];
  for (const d of seq) { r.handleDir(b, d); tick(r); }
  assert(!b.alive, 'self hit should kill');
  console.log('wall + self ok');
}

// 4) reverse is ignored
{
  const r = fresh(); r.step(now);
  const a = r.addPlayer({ name: 'A' });
  place(r, a, 30, 30, 1);
  r.handleDir(a, 3); tick(r);
  assert(a.dir === 1, 'reverse ignored');
  console.log('no-reverse ok');
}

// 5) bots-only chaos for a full round: no throws, bots claim land, results then new round
{
  const r = new Room('BOTS'); r.step(now);
  const h = r.addPlayer({ name: 'Human' });   // will stay idle
  let t = now; const end = now + ROUND_MS + RESULTS_MS + 5000;
  let maxPct = 0, results = 0, rounds = 0;
  const orig = r.broadcast.bind(r);
  r.broadcast = (o) => { if (o && o.t === 'results') results++; if (o && o.t === 'round') rounds++; };
  while (t < end) { t += 120; r.step(t); for (const p of r.players.values()) if (p.isBot) maxPct = Math.max(maxPct, r.pct(p.slot)); }
  const bots = [...r.players.values()].filter((p) => p.isBot).length;
  console.log('bots:', bots, 'max bot pct seen:', maxPct.toFixed(1), 'results:', results, 'new rounds:', rounds);
  assert(bots >= 3 && bots <= 6);
  assert(maxPct > 4, 'bots should expand');
  assert(results === 1 && rounds === 1, 'round cycle');
  // invariants: counts match grid
  const c = new Int32Array(25); for (const o of r.grid) c[o]++;
  for (let s = 1; s <= 24; s++) assert(c[s] === r.counts[s], 'count mismatch slot ' + s);
  console.log('invariants ok');
}
console.log('ALL PASSED');
