import { randomInt, randomUUID } from 'node:crypto';
import map from '../map.json' with { type: 'json' };

export const THIEF = 'THIEF', CROOKED = 'CROOKED_COP', HONEST = 'HONEST_COP', DEALER = 'DEALER';
export const nodes = new Map(map.nodes.map(n => [n.id, n]));
const precincts = map.nodes.filter(n => n.precinct).map(n => n.id);
const streets = map.nodes.filter(n => !n.precinct).map(n => n.id);
const neighbors = new Map(map.nodes.map(n => [n.id, []]));
for (const [a, b] of map.edges) {
  neighbors.get(a).push(b);
  neighbors.get(b).push(a);
}

export class RuleError extends Error {}
export function requireRule(condition, message) {
  if (!condition) throw new RuleError(message);
}
function shuffled(input) {
  const copy = [...input];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function scaling(count) {
  requireRule(Number.isInteger(count) && count >= 5 && count <= 14, 'A game needs 5–14 active players.');
  const thieves = count >= 11 ? 2 : 1;
  const crooked = count >= 8 ? 2 : 1;
  return { thieves, crooked, honest: count - thieves - crooked, rounds: count >= 11 ? 12 : 10,
    pieces: count >= 11 ? 12 : count >= 8 ? 10 : count === 7 ? 9 : 8,
    target: count >= 11 ? 8 : count >= 8 ? 6 : 5 };
}

export function createRoom(code, name, mode = 'AUTO') {
  requireRule(['AUTO', 'MODERATOR'].includes(mode), 'Choose a game mode.');
  const room = { code, mode, players: [], hostId: null, version: 0, previous: null, entry: null,
    settings: { rounds: null, turnSeconds: 75 }, banner: '', game: { phase: 'LOBBY' } };
  room.hostId = addPlayer(room, name);
  return room;
}

export function addPlayer(room, name) {
  requireRule(room.game.phase === 'LOBBY', 'This game has already started.');
  requireRule(typeof name === 'string' && name.trim().length > 0 && name.trim().length <= 24, 'Use a name of 1–24 characters.');
  requireRule(room.players.length < 14 + Number(room.mode === 'MODERATOR'), 'The room is full.');
  const id = randomUUID();
  room.players.push({ id, name: name.trim() });
  return id;
}

const seats = g => Object.values(g.seats);
const thieves = g => seats(g).filter(p => p.role === THIEF && !p.captured);
const cops = g => seats(g).filter(p => p.role === HONEST || p.role === CROOKED);
const active = g => seats(g).filter(p => p.role !== DEALER);

function start(room, now) {
  const dealer = room.mode === 'MODERATOR';
  const rules = scaling(room.players.length - Number(dealer));
  rules.rounds = room.settings.rounds ?? rules.rounds;
  const roles = shuffled([...Array(rules.thieves).fill(THIEF), ...Array(rules.crooked).fill(CROOKED),
    ...Array(rules.honest).fill(HONEST)]);
  const stations = shuffled(precincts);
  let copCount = 0;
  room.entry = dealer ? { phase: 'LOBBY' } : null;
  room.game = { phase: 'LOBBY', rules, seats: {}, pieces: shuffled(streets).slice(0, rules.pieces),
    round: 0, arrests: [], summary: null, winner: null, paused: false };
  for (const { id } of room.players) {
    const role = dealer && id === room.hostId ? DEALER : roles.pop();
    const node = [CROOKED, HONEST].includes(role) ? stations[copCount++ % stations.length] : null;
    room.game.seats[id] = { id, role, node, captured: false, path: node ? [node] : [],
      blockedRound: null, clue: null };
  }
  enter(room, 'ROLE_REVEAL', now);
}

function enter(room, phase, now) {
  const g = room.game;
  const durations = { ROLE_REVEAL: 15, THIEF_SPAWN: 30, THIEF_MOVE: 30, CROOKED_PING: 5,
    COPS_DISCUSS_AND_MOVE: room.settings.turnSeconds, ROUND_SUMMARY: 10 };
  // A public post-game reveal ends the hidden-information game permanently.
  room.previous = phase === 'GAME_OVER' ? null : room.entry;
  room.version++;
  g.phase = phase;
  if (phase === 'CROOKED_PING') g.latestPing = { round: g.round, nodes: thieves(g).map(t => t.node) };
  g.orders = {};
  g.ready = [];
  g.remainingMs = durations[phase] * 1000 || 0;
  if (phase === 'GAME_OVER') g.paused = false;
  g.deadline = g.paused || !g.remainingMs ? null : now + g.remainingMs;
  room.entry = room.mode === 'MODERATOR' ? structuredClone(g) : null;
}

function legalNodes(g, p) {
  if (p.role === THIEF && !p.captured && ['THIEF_MOVE', 'THIEF_SPAWN'].includes(g.phase)) {
    const choices = g.phase === 'THIEF_SPAWN' ? streets : neighbors.get(p.node);
    const occupied = new Set([...cops(g), ...thieves(g)].map(other => other.node));
    return choices.filter(id => !occupied.has(id));
  }
  if (g.phase === 'COPS_DISCUSS_AND_MOVE' && [CROOKED, HONEST].includes(p.role)) {
    return [p.node, ...neighbors.get(p.node)];
  }
  return [];
}

function moveThief(g, p, node) {
  const moving = g.phase === 'THIEF_MOVE';
  p.node = node;
  p.path.push(node);
  g.orders[p.id] = { node };
  if (moving) g.pieces = g.pieces.filter(piece => piece !== node);
}

function collectedTarget(g) {
  return g.rules.pieces - g.pieces.length >= g.rules.target;
}

function resolveCops(g) {
  const officers = cops(g);
  const suspects = thieves(g);
  g.arrests = [];
  for (const p of officers) {
    const order = g.orders[p.id] ?? { node: p.node, action: 'INVESTIGATE' };
    p.node = order.node;
    p.path.push(p.node);
    if (order.action === 'INVESTIGATE') {
      const found = suspects.some(t => t.node === p.node || neighbors.get(p.node).includes(t.node));
      p.clue = { round: g.round, result: found ? 'CLUE FOUND (Thief within 1 hop)' : 'NO CLUE' };
    } else {
      const caught = suspects.find(t => t.node === p.node);
      if (caught) caught.captured = true;
      else p.blockedRound = g.round + 1;
      g.arrests.push(caught ? 'THIEF CAPTURED' : 'ARREST FAILED');
    }
  }
  g.summary = { round: g.round, remaining: g.pieces.length, arrests: [...g.arrests],
    districts: g.round % 3 === 0 ? thieves(g).map(p => nodes.get(p.node).district).sort() : [] };
}

function finish(room, winner, reason, now) {
  room.game.winner = { team: winner, reason };
  enter(room, 'GAME_OVER', now);
}

export function advance(room, now = Date.now()) {
  const g = room.game;
  switch (g.phase) {
    case 'ROLE_REVEAL': return enter(room, 'THIEF_SPAWN', now);
    case 'THIEF_SPAWN':
    case 'THIEF_MOVE': {
      for (const p of thieves(g)) {
        if (g.orders[p.id]) continue;
        const choices = legalNodes(g, p);
        if (choices.length) moveThief(g, p, choices[randomInt(choices.length)]);
        else p.path.push(p.node); // Boxed in by occupied neighbors for this turn.
        if (collectedTarget(g)) return finish(room, 'THIEVES_AND_CROOKED', 'PIECES', now);
      }
      if (g.phase === 'THIEF_SPAWN') {
        g.round = 1;
        return enter(room, 'THIEF_MOVE', now);
      }
      return enter(room, 'CROOKED_PING', now);
    }
    case 'CROOKED_PING': return enter(room, 'COPS_DISCUSS_AND_MOVE', now);
    case 'COPS_DISCUSS_AND_MOVE':
      resolveCops(g);
      if (!thieves(g).length) return finish(room, 'HONEST_COPS', 'CAPTURE', now);
      return enter(room, 'ROUND_SUMMARY', now);
    case 'ROUND_SUMMARY':
      if (g.round === g.rules.rounds) return finish(room, 'THIEVES_AND_CROOKED', 'SURVIVAL', now);
      g.round++;
      return enter(room, 'THIEF_MOVE', now);
    default: throw new RuleError('No phase to advance.');
  }
}

function configure(room, data) {
  const { rounds, turnSeconds } = data;
  requireRule(rounds === null || (Number.isInteger(rounds) && rounds >= 8 && rounds <= 15), 'Choose 8–15 rounds.');
  requireRule(Number.isInteger(turnSeconds) && turnSeconds >= 30 && turnSeconds <= 120, 'Choose a 30–120 second cop timer.');
  const mode = data.mode ?? room.mode;
  requireRule(['AUTO', 'MODERATOR'].includes(mode) && (mode === 'MODERATOR' || room.players.length <= 14), 'Invalid game mode for this room.');
  room.mode = mode;
  room.settings = { rounds, turnSeconds };
}

function moderate(room, type, data, now) {
  const g = room.game;
  if (type === 'announce') {
    requireRule(typeof data.text === 'string' && data.text.length <= 200, 'Use up to 200 characters.');
    room.banner = data.text.trim();
    return;
  }
  if (type === 'undo') {
    requireRule(room.previous, 'No earlier phase to restore.');
    const restored = structuredClone(room.previous);
    if (restored.phase !== 'LOBBY') {
      restored.paused = g.paused;
      restored.deadline = restored.paused ? null : now + restored.remainingMs;
    }
    room.game = restored;
    room.entry = structuredClone(restored);
    room.previous = null;
    room.version++;
    return;
  }
  requireRule(!['LOBBY', 'GAME_OVER'].includes(g.phase), 'No active timer.');
  if (type === 'advance') return advance(room, now);
  if (type === 'pause') {
    requireRule(!g.paused, 'Already paused.');
    g.remainingMs = Math.max(0, g.deadline - now);
    g.deadline = null;
    g.paused = true;
  } else {
    requireRule(g.paused, 'Already running.');
    g.deadline = now + g.remainingMs;
    g.paused = false;
  }
}

export function command(room, playerId, data, now = Date.now()) {
  requireRule(room.players.some(p => p.id === playerId), 'Unknown player.');
  requireRule(data && data.version === room.version, 'Phase changed. Use the current screen.');
  const g = room.game, host = room.hostId === playerId;
  const { type } = data;
  if (type === 'start' || type === 'settings') {
    requireRule(host && g.phase === 'LOBBY', 'Only the lobby host can do that.');
    return type === 'start' ? start(room, now) : configure(room, data);
  }
  if (type === 'again') {
    requireRule(host && g.phase === 'GAME_OVER', 'Only the host can restart a finished game.');
    room.game = { phase: 'LOBBY' };
    room.entry = room.previous = null;
    room.banner = '';
    room.version++;
    return;
  }
  if (['pause', 'resume', 'advance', 'undo', 'announce'].includes(type)) {
    requireRule(host && room.mode === 'MODERATOR', 'Dealer control only.');
    return moderate(room, type, data, now);
  }
  requireRule(!g.paused, 'Game paused.');
  const p = g.seats?.[playerId];
  requireRule(p && p.role !== DEALER, 'Active players only.');
  if (type === 'ready') {
    requireRule(g.phase === 'ROLE_REVEAL', 'Role reveal has ended.');
    if (!g.ready.includes(playerId)) g.ready.push(playerId);
    if (g.ready.length === active(g).length) advance(room, now);
    return;
  }
  if (type === 'continue') {
    requireRule(g.phase === 'ROUND_SUMMARY', 'Wait for the round summary.');
    return advance(room, now);
  }
  requireRule(!g.orders[playerId], 'Your choice is already locked.');
  const valid = legalNodes(g, p).includes(data.node);
  if (type === 'spawn' || type === 'move') {
    requireRule(p.role === THIEF && g.phase === (type === 'spawn' ? 'THIEF_SPAWN' : 'THIEF_MOVE') && valid, 'Invalid Thief move.');
    moveThief(g, p, data.node);
    if (collectedTarget(g)) finish(room, 'THIEVES_AND_CROOKED', 'PIECES', now);
    return;
  }
  requireRule(type === 'cop' && g.phase === 'COPS_DISCUSS_AND_MOVE' && [HONEST, CROOKED].includes(p.role) && valid, 'Invalid cop move.');
  requireRule(['ARREST', 'INVESTIGATE'].includes(data.action), 'Choose a cop action.');
  requireRule(data.action !== 'ARREST' || p.blockedRound !== g.round, 'Arrest is on cooldown.');
  g.orders[playerId] = { node: data.node, action: data.action };
  if (cops(g).every(cop => g.orders[cop.id])) advance(room, now);
}

export function getFilteredStateForPlayer(room, playerId) {
  requireRule(room.players.some(p => p.id === playerId), 'Unknown player.');
  const g = room.game;
  const view = { code: room.code, mode: room.mode, phase: g.phase, version: room.version,
    hostId: room.hostId, playerId, roster: room.players.map(({ id, name }) => ({ id, name })),
    settings: { ...room.settings }, banner: room.banner };
  if (g.phase === 'LOBBY') return view;
  const p = g.seats[playerId];
  Object.assign(view, { round: g.round, rules: { ...g.rules }, deadline: g.deadline, paused: g.paused,
    remainingMs: g.paused ? g.remainingMs : null, summary: g.summary, winner: g.winner,
    copNodes: cops(g).map(c => c.node).sort(),
    self: { role: p.role, node: p.node, captured: p.captured, clue: p.clue, arrestBlocked: p.blockedRound === g.round,
      ready: g.ready.includes(playerId), locked: Boolean(g.orders[playerId]), choices: legalNodes(g, p) } });
  if ([THIEF, CROOKED].includes(p.role)) view.allies = seats(g).filter(s => s.id !== p.id && s.role === p.role).map(s => s.id);
  if (p.role === THIEF || p.role === DEALER) view.pieces = [...g.pieces];
  if (p.role === THIEF) view.thiefNodes = thieves(g).map(s => s.node).filter(Boolean);
  if (p.role === CROOKED && g.phase === 'CROOKED_PING') view.intel = thieves(g).map(t => t.node);
  if (p.role === CROOKED && g.latestPing) view.latestPing = structuredClone(g.latestPing);
  if (p.role === DEALER) view.canUndo = Boolean(room.previous);
  if (p.role === DEALER || g.phase === 'GAME_OVER') {
    view.reveal = seats(g).map(({ id, role, node, path, captured }) => ({ id, role, node, path: [...path], captured }));
  }
  return view;
}
