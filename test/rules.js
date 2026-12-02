'use strict';
process.env.SC_VOTE_SHOW_MS = '10';
process.env.SC_BOT_MIN_MS = '1';
process.env.SC_BOT_VAR_MS = '1';
const assert = require('assert');
const { Room, ROLE_TABLE } = require('../sc');

let seed = 1;
const rng = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const cards = (r) => { const g = r.g; return g.deck.length + g.discard.length + g.hand.length + g.blue + g.red + (g.peek ? 0 : 0); };

function botRoom(n) {
  const r = new Room('T', { rng });
  for (let i = 0; i < n; i++) r.addBot();
  return r;
}
function runToEnd(r, maxSteps) {
  let t = 1000;
  for (let s = 0; s < (maxSteps || 20000) && r.phase !== 'over'; s++) {
    t += 50;
    if (r.phase === 'reveal') r.beginRound(t);
    r.tick(t);
    assert.strictEqual(cards(r), 17, 'decree count must stay 17 (phase ' + r.phase + ')');
    if (r.phase === 'nominate') assert(r.p(r.g.mayorId).alive, 'mayor must be alive');
  }
  return r;
}

// 1) role counts + knowledge
for (let n = 5; n <= 10; n++) {
  const r = botRoom(n); r.start(1);
  const kp = r.players.filter((x) => x.role === 'kingpin').length;
  const ag = r.players.filter((x) => x.role === 'agent').length;
  const co = r.players.filter((x) => x.role === 'council').length;
  assert.deepStrictEqual([co, ag, kp], [...ROLE_TABLE[n], 1]);
  const king = r.players.find((x) => x.role === 'kingpin');
  const agent = r.players.find((x) => x.role === 'agent');
  const council = r.players.find((x) => x.role === 'council');
  assert.strictEqual(r.view(council.id).mates, undefined, 'council sees nobody');
  assert.strictEqual(r.view(agent.id).mates.length, ag, 'agent sees other agents + kingpin');
  assert.strictEqual(r.view(king.id).mates.length, n <= 6 ? ag : 0, 'kingpin knowledge depends on size');
  for (const x of r.players) {
    const v = r.view(x.id);
    assert(v.players.every((pl) => pl.role === undefined), 'roles hidden from everyone during the game');
  }
}
console.log('roles + knowledge ok');

// 2) many full bot games end with a winner, invariants hold
const wins = { council: 0, syndicate: 0 }; const reasons = {};
for (let k = 0; k < 300; k++) {
  const r = botRoom(5 + (k % 6)); r.start(1);
  runToEnd(r);
  assert.strictEqual(r.phase, 'over', 'game ' + k + ' should finish');
  wins[r.g.winner]++;
  const key = r.g.reason.replace(/ \(.*?\)/, '');
  reasons[key] = (reasons[key] || 0) + 1;
}
console.log('300 bot games:', JSON.stringify(wins));
console.log('win reasons:', JSON.stringify(reasons));

// 3) term limits
{
  const r = botRoom(7); r.start(1); r.beginRound(2);
  const g = r.g;
  g.lastMayorId = g.order[(g.rot + 1) % 7]; g.lastDeputyId = g.order[(g.rot + 2) % 7];
  const el = r.eligibleDeputies();
  assert(!el.includes(g.mayorId) && !el.includes(g.lastMayorId) && !el.includes(g.lastDeputyId));
  r.players.find((x) => x.id === g.order[(g.rot + 3) % 7]).alive = false;
  r.players.find((x) => x.id === g.order[(g.rot + 4) % 7]).alive = false;
  const el2 = r.eligibleDeputies();
  assert(el2.includes(g.lastMayorId), 'with 5 alive, last mayor becomes eligible');
  assert(!el2.includes(g.lastDeputyId));
  console.log('term limits ok');
}

// 4) human flow: nominate, vote, discard, enact; secrets only to the right people
{
  const r = new Room('H', { rng });
  const ids = [];
  for (let i = 0; i < 5; i++) ids.push(r.addHuman('P' + i, 'tok' + i).player.id);
  assert(r.act(ids[0], { t: 'start' }, 10));
  for (const id of ids) r.act(id, { t: 'ready' }, 11);
  assert.strictEqual(r.phase, 'nominate');
  const g = r.g; const mayor = g.mayorId;
  const dep = r.eligibleDeputies()[0];
  assert(!r.act(dep, { t: 'nominate', id: mayor }, 12), 'only mayor nominates');
  assert(r.act(mayor, { t: 'nominate', id: dep }, 12));
  for (const id of ids) r.act(id, { t: 'vote', v: true }, 13);
  assert.strictEqual(r.phase, 'voteResult');
  r.tick(10000);
  assert.strictEqual(r.phase, 'mayorDiscard');
  assert.strictEqual(r.view(mayor).hand.length, 3);
  assert.strictEqual(r.view(dep).hand, undefined, 'deputy cannot see mayor hand');
  assert(r.act(mayor, { t: 'discard', i: 0 }, 10001));
  assert.strictEqual(r.view(dep).hand.length, 2);
  assert.strictEqual(r.view(mayor).hand, undefined);
  const before = g.blue + g.red;
  assert(r.act(dep, { t: 'enact', i: 0 }, 10002));
  assert.strictEqual(g.blue + g.red, before + 1);
  assert.strictEqual(r.phase === 'nominate' || r.phase === 'power' || r.phase === 'powerResult', true);
  console.log('human legislative flow ok');
}

// 5) failed elections x3 -> gridlock enacts top card and clears term limits
{
  const r = botRoom(5); r.start(1); r.beginRound(2);
  const g = r.g; g.lastMayorId = 1; g.lastDeputyId = 2;
  const total = () => g.blue + g.red;
  const t0 = total();
  g.tracker = 2;
  r.failElection(3);
  assert.strictEqual(total(), t0 + 1);
  assert.strictEqual(g.tracker, 0);
  assert.strictEqual(g.lastMayorId, null);
  console.log('gridlock ok');
}

// 6) kingpin elected deputy after 3 red -> syndicate wins
{
  const r = botRoom(6); r.start(1); r.beginRound(2);
  const g = r.g; g.red = 3;
  const kp = r.players.find((x) => x.role === 'kingpin');
  if (kp.id === g.mayorId) { g.rot = (g.rot + 1) % 6; r.beginRound(3); }
  g.lastMayorId = null; g.lastDeputyId = null;
  r.act(g.mayorId, { t: 'nominate', id: kp.id }, 4);
  for (const x of r.players) r.act(x.id, { t: 'vote', v: true }, 5);
  r.tick(99999);
  assert.strictEqual(r.phase, 'over'); assert.strictEqual(g.winner, 'syndicate');
  console.log('kingpin election win ok');
}

// 7) execute kingpin -> council wins; special election returns rotation
{
  const r = botRoom(7); r.start(1); r.beginRound(2);
  const g = r.g; g.power = 'execute'; r.phase = 'power';
  let kp = r.players.find((x) => x.role === 'kingpin');
  if (kp.id === g.mayorId) { g.rot = (g.rot + 1) % 7; r.beginRound(3); g.power = 'execute'; r.phase = 'power'; }
  assert(r.act(g.mayorId, { t: 'power', id: kp.id }, 4));
  assert.strictEqual(g.winner, 'council');

  const r2 = botRoom(7); r2.start(1); r2.beginRound(2);
  const g2 = r2.g; const callerRot = g2.rot; const caller = g2.mayorId;
  const target = g2.order[(callerRot + 4) % 7];
  g2.power = 'special'; r2.phase = 'power';
  assert(r2.act(caller, { t: 'power', id: target }, 3));
  assert.strictEqual(g2.mayorId, target, 'special election target is mayor');
  r2.advanceMayor(4);
  assert.strictEqual(g2.mayorId, g2.order[(callerRot + 1) % 7], 'rotation resumes after the caller');
  console.log('execute + special election ok');
}

// 8) veto
{
  const r = botRoom(5); r.start(1); r.beginRound(2);
  const g = r.g; g.red = 5; g.deputyId = r.eligibleDeputies()[0];
  g.hand = r.draw(2); r.phase = 'deputyEnact';
  const t0 = g.tracker; const c0 = cards(r);
  assert(r.act(g.deputyId, { t: 'veto' }, 3));
  assert.strictEqual(r.phase, 'vetoReply');
  assert(r.act(g.mayorId, { t: 'vetoReply', agree: true }, 4));
  assert(g.tracker === t0 + 1 || (t0 === 2 && g.tracker === 0));
  assert.strictEqual(cards(r), c0);
  console.log('veto ok');
}

// 9) hostile input is rejected
{
  const r = new Room('X', { rng });
  const a = r.addHuman('<script>', 't').player;
  assert(!a.name.includes('<'));
  for (let i = 0; i < 4; i++) r.addBot();
  assert(!r.act(a.id, { t: 'vote', v: true }, 1));
  assert(!r.act(a.id, { t: 'enact', i: 99 }, 1));
  assert(!r.act(a.id, null, 1));
  assert(r.act(a.id, { t: 'start' }, 1));
  assert(!r.act(a.id, { t: 'nominate', id: a.id }, 1));
  console.log('input validation ok');
}
console.log('ALL PASSED');
