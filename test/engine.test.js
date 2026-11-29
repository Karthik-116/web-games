import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import map from '../map.json' with { type: 'json' };
import { createRoom, addPlayer, command, advance, scaling, getFilteredStateForPlayer as view,
  HONEST, CROOKED, THIEF, DEALER } from '../server/engine.js';

function act(r, id, type, fields = {}, now = 1000) {
  command(r, id, { type, version: r.version, ...fields }, now);
}
function game(count = 5, mode = 'AUTO') {
  const r = createRoom('TEST', 'Host', mode);
  while (r.players.length < count + Number(mode === 'MODERATOR')) addPlayer(r, 'Player ' + r.players.length);
  act(r, r.hostId, 'start');
  return r;
}
function players(r, role) { return Object.values(r.game.seats).filter(p => p.role === role); }
function reach(r, phase) {
  for (let i = 0; i < 8 && r.game.phase !== phase; i++) advance(r, 1000);
  assert.equal(r.game.phase, phase);
}
function copsTurn(count = 5) {
  const r = game(count);
  reach(r, 'COPS_DISCUSS_AND_MOVE');
  players(r, THIEF).forEach((p, i) => { p.node = i ? 'N7' : 'N2'; });
  for (const p of [...players(r, HONEST), ...players(r, CROOKED)]) p.node = 'N1';
  return r;
}
test('map matches the JSON in the unmodified specification', () => {
  const spec = readFileSync(new URL('../SPEC.md', import.meta.url), 'utf8');
  const embedded = spec.split('```json')[1].split('```')[0];
  assert.deepEqual(map, JSON.parse(embedded));
  assert.equal(map.nodes.length, 32);
  assert.equal(map.edges.length, 56);
});

const table = [[1,1,3,10,8,5],[1,1,4,10,8,5],[1,1,5,10,9,5],[1,2,5,10,10,6],
  [1,2,6,10,10,6],[1,2,7,10,10,6],[2,2,7,12,12,8],[2,2,8,12,12,8],[2,2,9,12,12,8],[2,2,10,12,12,8]];
for (const [index, row] of table.entries()) {
  test('role scaling and setup for ' + (index+5) + ' active players in both modes', () => {
    const [thieves,crooked,honest,rounds,pieces,target] = row;
    assert.deepEqual(scaling(index+5), { thieves,crooked,honest,rounds,pieces,target });
    for (const mode of ['AUTO','MODERATOR']) {
      const r = game(index+5, mode);
      for (const [role,count] of [[THIEF,thieves],[CROOKED,crooked],[HONEST,honest],[DEALER,Number(mode==='MODERATOR')]]) {
        assert.equal(players(r, role).length, count);
      }
      assert.equal(new Set(r.game.pieces).size, pieces);
      const stations = ['N1','N4','N29','N32'];
      assert.ok(r.game.pieces.every(n => !stations.includes(n)));
      assert.ok([...players(r,HONEST), ...players(r,CROOKED)].every(p => stations.includes(p.node)));
    }
  });
}

test('room limits, lobby settings and host authority', () => {
  for (const n of [4,15,5.5]) assert.throws(() => scaling(n));
  const r = createRoom('TEST','host');
  const guest = addPlayer(r,'guest');
  assert.throws(() => act(r,r.hostId,'start'));
  assert.throws(() => act(r,guest,'settings',{ rounds: 8, turnSeconds: 120 }));
  for (const data of [{ rounds: 16, turnSeconds: 60 }, { rounds: 10, turnSeconds: 29 }]) {
    assert.throws(() => act(r,r.hostId,'settings',data));
  }
  act(r,r.hostId,'settings',{ rounds: 8, turnSeconds: 120, mode: 'MODERATOR' });
  while (r.players.length < 15) addPlayer(r, 'guest');
  assert.throws(() => addPlayer(r,'guest'));
  act(r,r.hostId,'start');
  assert.equal(r.game.rules.rounds,8);
  reach(r,'COPS_DISCUSS_AND_MOVE');
  assert.equal(r.game.deadline,121000);
  assert.throws(() => addPlayer(r,'late'));
});

test('phase gates, private spawns, compulsory adjacent moves and silent collection', () => {
  const r = game(11);
  const [a,b] = players(r,THIEF);
  assert.throws(() => act(r,a.id,'move',{node:'N2'}));
  for (const p of r.players) act(r,p.id,'ready');
  assert.equal(r.game.phase,'THIEF_SPAWN');
  assert.throws(() => act(r,a.id,'spawn',{node:'N1'}));
  act(r,a.id,'spawn',{node:'N2'});
  assert.throws(() => act(r,b.id,'spawn',{node:'N2'}));
  act(r,b.id,'spawn',{node:'N3'});
  advance(r);
  for (const node of ['N1','N2','N3','N32']) assert.throws(() => act(r,a.id,'move',{node}));
  if (!r.game.pieces.includes('N6')) r.game.pieces[0] = 'N6';
  const honest = players(r,HONEST)[0];
  const before = view(r,honest.id);
  act(r,a.id,'move',{node:'N6'});
  assert.deepEqual(view(r,honest.id),before);
  assert.ok(!r.game.pieces.includes('N6'));
  assert.throws(() => act(r,a.id,'move',{node:'N10'}));
  assert.deepEqual(a.path,['N2','N6']);
  advance(r);
  assert.equal(r.game.phase,'CROOKED_PING');
});

test('role-specific views reveal only authorized intel and publish district-only pulses', () => {
  const r = game(11,'MODERATOR');
  const [honest] = players(r,HONEST), [thief,partner] = players(r,THIEF), [crook,ally] = players(r,CROOKED);
  assert.throws(() => view(r,'stranger'));
  assert.deepEqual(view(r,thief.id).allies,[partner.id]);
  assert.deepEqual(view(r,crook.id).allies,[ally.id]);
  assert.deepEqual(view(r,thief.id).pieces,r.game.pieces);
  const dealer = view(r,r.hostId);
  assert.equal(dealer.reveal.length,12);
  assert.deepEqual(dealer.pieces,r.game.pieces);
  for (const phase of ['ROLE_REVEAL','THIEF_SPAWN','THIEF_MOVE','CROOKED_PING','COPS_DISCUSS_AND_MOVE','ROUND_SUMMARY']) {
    reach(r,phase);
    const h = view(r,honest.id), c = view(r,crook.id);
    assert.deepEqual(Object.keys(h).sort(), ['code','mode','phase','version','hostId','playerId','roster','settings','banner','round',
      'rules','deadline','paused','remainingMs','summary','winner','copNodes','self'].sort());
    assert.ok(h.roster.every(p => Object.keys(p).sort().join() === 'id,name'));
    assert.equal(h.self.role,HONEST);
    assert.ok(!('pieces' in c) && !('reveal' in c));
    if (phase === 'CROOKED_PING') assert.deepEqual(c.intel,[thief.node,partner.node]);
    else assert.ok(!('intel' in c));
    if (phase === 'COPS_DISCUSS_AND_MOVE') r.game.round = 3;
  }
  const summary = view(r,honest.id).summary;
  assert.equal(summary.districts.length,2);
  assert.ok(summary.districts.every(d => ['NORTH','SOUTH','EAST','WEST'].includes(d)));
  assert.equal(summary.remaining,r.game.pieces.length);
});

test('arrests resolve at destination, failed arrests block exactly the next round', () => {
  const r = copsTurn();
  const [cop,peer] = players(r,HONEST);
  act(r,cop.id,'cop',{ node:'N5', action:'ARREST' });
  assert.equal(cop.node,'N1');
  assert.throws(() => act(r,cop.id,'cop',{ node:'N2', action:'ARREST' }));
  advance(r);
  assert.equal(cop.node,'N5');
  assert.deepEqual(r.game.summary.arrests,['ARREST FAILED']);
  assert.equal(view(r,peer.id).self.clue.result,'CLUE FOUND (Thief within 1 hop)');
  assert.equal(view(r,cop.id).self.clue,null);
  assert.equal(cop.blockedRound,2);
  reach(r,'COPS_DISCUSS_AND_MOVE');
  assert.throws(() => act(r,cop.id,'cop',{node:'N5',action:'ARREST'}), /cooldown/);
  act(r,cop.id,'cop',{node:'N5',action:'INVESTIGATE'});
  advance(r);
  reach(r,'COPS_DISCUSS_AND_MOVE');
  act(r,cop.id,'cop',{node:'N5',action:'ARREST'});
  assert.equal(r.game.round,3);
});

test('simultaneous arrests and investigations use the same Thief positions', () => {
  const r = copsTurn(11), [one,two,near,far] = players(r,HONEST);
  far.node = 'N32';
  for (const p of [one,two]) act(r,p.id,'cop',{node:'N2',action:'ARREST'});
  advance(r);
  assert.equal(r.game.phase,'ROUND_SUMMARY');
  assert.deepEqual(r.game.summary.arrests,['THIEF CAPTURED','THIEF CAPTURED']);
  assert.equal(near.clue.result,'CLUE FOUND (Thief within 1 hop)');
  assert.equal(far.clue.result,'NO CLUE');
  assert.equal(players(r,THIEF).filter(t => t.captured).length,1);
  reach(r,'THIEF_MOVE');
  assert.deepEqual(view(r,players(r,THIEF).find(t => t.captured).id).self.choices,[]);
});

test('all captures win even on the final cop turn and enable the full reveal and replay', () => {
  const r = copsTurn();
  r.game.round = r.game.rules.rounds;
  const cop = players(r,HONEST)[0];
  act(r,cop.id,'cop',{node:'N2',action:'ARREST'});
  advance(r);
  assert.deepEqual(r.game.winner,{team:'HONEST_COPS',reason:'CAPTURE'});
  assert.deepEqual(view(r,cop.id).reveal.find(p => p.role === THIEF).path,players(r,THIEF)[0].path);
  act(r,r.hostId,'again');
  assert.equal(r.game.phase,'LOBBY');
  assert.ok(!('reveal' in view(r,cop.id)));
  act(r,r.hostId,'start');
  assert.equal(r.game.round,0);
});

test('surviving the final round with one of two Thieves wins for Thieves and Crooked Cops', () => {
  const r = copsTurn(11);
  r.game.round = r.game.rules.rounds;
  act(r,players(r,HONEST)[0].id,'cop',{node:'N2',action:'ARREST'});
  advance(r);
  assert.equal(r.game.phase,'ROUND_SUMMARY');
  advance(r);
  assert.deepEqual(r.game.winner,{team:'THIEVES_AND_CROOKED',reason:'SURVIVAL'});
});

test('the combined piece target wins before cops move', () => {
  const r = game(11);
  reach(r,'THIEF_MOVE');
  const [a,b] = players(r,THIEF);
  a.node = 'N9'; b.node = 'N17';
  r.game.pieces = ['N10','N18','N15','N16','N23','N24'];
  act(r,a.id,'move',{node:'N10'});
  act(r,b.id,'move',{node:'N18'});
  assert.equal(r.game.phase,'GAME_OVER');
  assert.deepEqual(r.game.winner,{team:'THIEVES_AND_CROOKED',reason:'PIECES'});
});

test('timeouts keep a boxed-in Thief in place and never give cops a free capture', () => {
  const r = game();
  reach(r,'THIEF_MOVE');
  const [thief] = players(r,THIEF);
  thief.node = 'N1';
  const [first,second] = players(r,HONEST);
  first.node = 'N2';
  second.node = 'N5';
  assert.deepEqual(view(r,thief.id).self.choices,[]);
  assert.throws(() => act(r,thief.id,'move',{node:'N1'}));
  advance(r);
  assert.equal(thief.path.at(-1),'N1');
  assert.equal(thief.captured,false);
});

test('Auto-Dealer completes unattended games with legal positions through every round', () => {
  for (const count of [5,14]) {
    const r = game(count);
    for (let i = 0; r.game.phase !== 'GAME_OVER' && i < 100; i++) {
      const g = r.game;
      const previous = new Map(players(r,THIEF).map(p => [p.id,p.node]));
      const phase = g.phase;
      advance(r);
      if (phase === 'THIEF_MOVE') {
        const locations = players(r,THIEF).map(t => t.node);
        assert.equal(new Set(locations).size,locations.length);
        for (const t of players(r,THIEF)) {
          const from = previous.get(t.id);
          assert.ok(t.node === from || map.edges.some(edge => edge.includes(from) && edge.includes(t.node)));
          assert.ok(![...players(r,HONEST),...players(r,CROOKED)].some(p => p.node === t.node));
        }
      }
    }
    assert.equal(r.game.phase,'GAME_OVER');
    assert.ok(['PIECES','SURVIVAL'].includes(r.game.winner.reason));
  }
});

test('only the Moderator controls timers, announcements and phase rollback', () => {
  const r = game(5,'MODERATOR'), [t] = players(r,THIEF);
  const auto = game();
  for (const type of ['advance','pause','resume','undo','announce']) {
    assert.throws(() => act(auto,auto.hostId,type));
    assert.throws(() => act(r,t.id,type));
  }
  act(r,r.hostId,'pause',{},6000);
  assert.equal(r.game.remainingMs,10000);
  assert.throws(() => act(r,t.id,'ready'));
  act(r,r.hostId,'resume',{},90000);
  assert.equal(r.game.deadline,100000);
  act(r,r.hostId,'advance');
  act(r,t.id,'spawn',{node:'N2'});
  act(r,r.hostId,'advance');
  if (!r.game.pieces.includes('N6')) r.game.pieces[0]='N6';
  r.entry.pieces = [...r.game.pieces];
  const before = structuredClone(r.game);
  act(r,t.id,'move',{node:'N6'});
  act(r,r.hostId,'pause');
  act(r,r.hostId,'advance');
  const old = r.version;
  act(r,r.hostId,'undo');
  assert.equal(r.game.phase,'THIEF_MOVE');
  assert.deepEqual(r.game.seats,before.seats);
  assert.deepEqual(r.game.pieces,before.pieces);
  assert.deepEqual(r.game.orders,{});
  assert.ok(r.game.paused);
  assert.throws(() => act(r,r.hostId,'advance',{version:old}));
  act(r,r.hostId,'announce',{text:'Back in one minute'});
  assert.equal(view(r,t.id).banner,'Back in one minute');
});
