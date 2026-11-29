import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {io} from 'socket.io-client';
import {createService,ROOM_TTL} from '../server/service.js';
const board=Array.from({length:24},(_,i)=>({id:i+1,name:'C'+i,image:'https://example.com/'+i,animeTitle:'Show'}));
async function setup(t) {
  let now=1000;
  const service=createService({anilist:{roster:async()=>board,search:async()=>[]},clock:()=>now});
  service.http.listen(0,'127.0.0.1');await once(service.http,'listening');
  const url='http://127.0.0.1:'+service.http.address().port,clients=[];
  t.after(async()=>{clients.forEach(c=>c.socket.disconnect());await service.close();});
  async function client() {
    const socket=io(url,{autoConnect:false,transports:['websocket'],reconnection:false}),c={socket,state:null};
    c.send=(event,data)=>socket.timeout(2000).emitWithAck(event,data);
    socket.on('state',s=>c.state=s);clients.push(c);
    const connected=new Promise((resolve,reject)=>{socket.once('connect',resolve);socket.once('connect_error',reject);});socket.connect();await connected;return c;
  }
  return {url,client,advance(ms){now+=ms;service.tick();}};
}
async function until(fn){for(let i=0;i<100&&!fn();i++)await delay(10);assert.ok(fn());}
test('real sockets reconnect with UUID token and restore flips, question history and turn',async t=>{
  const e=await setup(t),a=await e.client(),b=await e.client();
  assert.deepEqual(await(await fetch(e.url+'/api/health')).json(),{ok:true});
  assert.equal((await fetch(e.url+'/api/anime/search?search=Naruto')).status,200);
  assert.equal(Object.keys(await(await fetch(e.url+'/api/anime/presets')).json()).length,5);
  const ticket=await a.send('create_room',{playerName:'A'}),other=await b.send('join_room',{roomCode:ticket.roomCode,playerName:'B'});
  assert.match(ticket.playerToken,/^[0-9a-f-]{36}$/);
  await until(()=>a.state?.players.length===2);
  assert.ok((await a.send('command',{type:'start',version:a.state.version})).ok);
  await until(()=>b.state?.phase==='CHARACTER_REVEAL');e.advance(15000);
  await until(()=>a.state.phase==='ACTIVE_TURN'&&b.state.phase==='ACTIVE_TURN');
  const actor=a.state.turnId===a.state.self.id?a:b,target=actor===a?b:a;
  assert.ok((await actor.send('command',{type:'ask',version:actor.state.version,targetId:target.state.self.id,text:'Human?'})).ok);
  await until(()=>target.state.phase==='AWAITING_ANSWER');
  assert.ok((await target.send('command',{type:'answer',version:target.state.version,answer:'YES'})).ok);
  await until(()=>actor.state.phase==='ACTIVE_TURN');
  assert.ok((await a.send('sync_flips',{version:a.state.version,flips:{[b.state.self.id]:[1,3,9]}})).ok);
  await until(()=>a.state.self.flips[b.state.self.id]?.length===3);
  const snapshot=structuredClone(a.state),id=a.state.self.id;
  a.socket.disconnect();
  await until(()=>b.state.players.find(p=>p.id===id).connected===false);
  const c=await e.client();
  assert.equal((await c.send('rejoin_room',{roomCode:ticket.roomCode,playerToken:id})).ok,false);
  assert.ok((await c.send('rejoin_room',ticket)).ok);
  await until(()=>c.state?.self.id===id);
  assert.deepEqual(c.state.self,snapshot.self);assert.deepEqual(c.state.history,snapshot.history);assert.equal(c.state.turnId,snapshot.turnId);
  assert.equal(c.state.players.length,2);assert.ok(!('secretCharacterId' in c.state.players.find(p=>p.id!==id)));
  assert.deepEqual(b.state.self.flips,{});
  e.advance(ROOM_TTL);
  await delay(20);assert.equal((await c.send('command',{type:'end_turn',version:c.state.version})).ok,false);
});

test('explicit leave revokes the seat and token, transfers host and allows a new room on the same socket',async t=>{
  const e=await setup(t),a=await e.client(),b=await e.client(),c=await e.client();
  const ticket=await a.send('create_room',{playerName:'Host'});
  await b.send('join_room',{roomCode:ticket.roomCode,playerName:'Guest'});
  await until(()=>a.state?.players.length===2);
  const id=a.state.self.id;
  assert.ok((await a.send('leave_room',{})).ok);
  await until(()=>b.state.players.length===1);
  assert.equal(b.state.hostId,b.state.self.id);
  assert.ok(!b.state.players.some(p=>p.id===id));
  assert.equal((await c.send('rejoin_room',ticket)).ok,false);
  assert.ok((await a.send('leave_room',{})).ok);
  const next=await a.send('create_room',{playerName:'New Host'});assert.ok(next.ok);
  assert.notEqual(next.playerToken,ticket.playerToken);
  assert.ok((await b.send('leave_room',{})).ok);
  assert.equal((await c.send('join_room',{roomCode:ticket.roomCode,playerName:'Late'})).ok,false);
});
