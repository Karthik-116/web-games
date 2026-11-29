import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { io } from 'socket.io-client';
import { createService, roomLifetime } from '../server/service.js';

async function setup(t) {
  let now = 10000;
  const service = createService({ clock: () => now });
  service.http.listen(0,'127.0.0.1');
  await once(service.http,'listening');
  const url = 'http://127.0.0.1:' + service.http.address().port;
  const sockets = [];
  t.after(async () => {
    sockets.forEach(s => s.disconnect());
    await service.close();
  });
  async function connect() {
    const socket = io(url,{ transports: ['websocket'], forceNew: true, reconnection: false, autoConnect: false });
    sockets.push(socket);
    const client = { socket, views: [], send: (event,data) => socket.timeout(2000).emitWithAck(event,data),
      get state() { return this.views.at(-1); },
      act(type,fields) { return this.send('command',{type,version:this.state.version,...fields}); } };
    socket.on('state',s => client.views.push(s));
    const connected = new Promise((resolve, reject) => {
      socket.once('connect', resolve);
      socket.once('connect_error', reject);
    });
    socket.connect();
    await connected;
    return client;
  }
  return { url, connect, elapse(ms) { now += ms; service.tick(); } };
}

async function until(predicate) {
  const end = Date.now() + 2500;
  while (!predicate() && Date.now() < end) await delay(5);
  assert.ok(predicate(), 'Expected socket state did not arrive');
}

test('same-service health, seat ownership, secret traffic, deadlines, and authenticated reconnect', {timeout: 15000}, async t => {
  const env = await setup(t);
  const health = await fetch(env.url + '/api/health');
  assert.equal(health.status,200);
  assert.deepEqual(await health.json(),{ok:true});
  const host = await env.connect();
  const ticket = await host.send('create',{ name:'Host', mode:'MODERATOR' });
  assert.match(ticket.playerToken,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.match(ticket.code,/^[A-Z2-9]{4}$/);
  const participants = [];
  for (let i = 0; i < 5; i++) {
    const client = await env.connect();
    client.ticket = await client.send('join',{code:ticket.code,name:'P'+i});
    participants.push(client);
  }
  await until(() => host.state?.roster.length === 6);
  assert.equal((await host.act('start')).ok,true);
  await until(() => participants.every(c => c.state.phase === 'ROLE_REVEAL'));
  const thief = participants.find(c => c.state.self.role === 'THIEF');
  const crooked = participants.find(c => c.state.self.role === 'CROOKED_COP');
  const honest = participants.find(c => c.state.self.role === 'HONEST_COP');
  const id = honest.state.playerId;
  assert.equal((await honest.act('advance',{playerId:host.state.playerId})).ok,false);
  for (const client of participants) assert.equal((await client.act('ready')).ok,true);
  await until(() => participants.every(c => c.state.phase === 'THIEF_SPAWN'));
  const packets = honest.views.length;
  assert.equal((await thief.act('spawn',{node:'N12'})).ok,true);
  await until(() => host.state.reveal.find(p => p.id === thief.state.playerId).node === 'N12');
  assert.equal(honest.views.length,packets);
  env.elapse(30000);
  await until(() => thief.state.phase === 'THIEF_MOVE');
  assert.equal((await thief.act('move',{node:'N25'})).ok,true);
  env.elapse(30000);
  await until(() => participants.every(c => c.state.phase === 'CROOKED_PING'));
  assert.deepEqual(crooked.state.intel,['N25']);
  assert.ok(honest.views.every(v => !v.intel && !v.reveal && !v.pieces && !v.thiefNodes && !v.allies));
  assert.ok(!JSON.stringify(honest.state).includes('"N25"'));
  assert.ok(!JSON.stringify(honest.views).includes(ticket.playerToken));

  const reconnect = await env.connect();
  assert.equal((await reconnect.send('resume',{code:ticket.code,playerToken:id})).ok,false);
  const replaced = once(honest.socket,'replaced');
  assert.equal((await reconnect.send('resume',honest.ticket)).ok,true);
  await replaced;
  await until(() => reconnect.state?.playerId === id);
  assert.deepEqual(reconnect.state,honest.state);
  assert.equal((await host.act('pause')).ok,true);
  env.elapse(120000);
  assert.equal((await host.act('announce',{text:'Please wait'})).ok,true);
  await until(() => reconnect.state.banner === 'Please wait');
  assert.ok(reconnect.state.paused);
  assert.equal(reconnect.state.phase,'CROOKED_PING');
  assert.equal((await host.act('resume')).ok,true);
  env.elapse(5000);
  await until(() => reconnect.state.phase === 'COPS_DISCUSS_AND_MOVE');
  assert.equal((await reconnect.act('cop',{node:reconnect.state.self.node, action:'INVESTIGATE'})).ok,true);
  env.elapse(75000);
  await until(() => reconnect.state.phase === 'ROUND_SUMMARY');
  assert.ok(reconnect.state.self.clue);
  assert.ok(!crooked.state.intel);
  assert.deepEqual(crooked.state.latestPing,{ round:1, nodes:['N25'] });
  assert.ok(reconnect.views.every(v => !v.latestPing));
});

test('mobile rejoin restores the same filtered seat and clears its disconnected indicator', async t => {
  const env = await setup(t);
  const host = await env.connect(), guest = await env.connect();
  const { code } = await host.send('create',{ name:'Host' });
  const ticket = await guest.send('join',{ code, name:'Guest' });
  await until(() => guest.state?.roster.length === 2);
  const id = guest.state.playerId;
  const offline = once(host.socket,'presence');
  guest.socket.disconnect();
  assert.deepEqual(await offline,[[id]]);
  const other = await env.connect();
  const online = once(host.socket,'presence');
  assert.ok((await other.send('rejoin_room',{roomCode:code,playerToken:ticket.playerToken})).ok);
  assert.deepEqual(await online,[[]]);
  await until(() => other.state?.playerId === id);
  assert.equal(other.state.roster.length,2);
});

test('inactive rooms expire after two hours and their tokens cannot reclaim a seat', async t => {
  const env = await setup(t);
  const host = await env.connect();
  const ticket = await host.send('create',{name:'Host'});
  env.elapse(roomLifetime - 1);
  const guest = await env.connect();
  assert.ok((await guest.send('join',{code:ticket.code,name:'Guest'})).ok);
  env.elapse(roomLifetime - 1);
  const expired = once(host.socket,'expired');
  env.elapse(1);
  await expired;
  assert.equal((await host.send('resume',ticket)).ok,false);
  assert.ok((await host.send('create',{name:'New host'})).ok);
});
