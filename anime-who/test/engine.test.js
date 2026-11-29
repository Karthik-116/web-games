import test from 'node:test';
import assert from 'node:assert/strict';
import {createRoom,addPlayer,startGame,command,tickGame,leavePlayer,getFilteredStateForPlayer as view} from '../server/engine.js';
export const board=Array.from({length:24},(_,i)=>({id:i+1,name:'Character '+i,image:'https://example.com/'+i+'.jpg',animeTitle:'Show'}));
export function game(n=4,mode='BATTLE_ROYALE',pacing='TEXT') {
  const r=createRoom('TEST','Host');while(r.players.length<n)addPlayer(r,'P'+r.players.length);
  r.settings.mode=mode;r.settings.pacing=pacing;startGame(r,board);
  r.players.forEach(p=>act(r,p.id,'ready'));return r;
}
export function act(r,id,type,fields={}) {command(r,id,{version:r.version,type,...fields},1000);}
function guess(r,actor,target,correct=true) {
  const card=correct?target.secretCharacterId:board.find(c=>c.id!==target.secretCharacterId).id;
  act(r,actor.id,'guess',{targetId:target.id,characterId:card});tickGame(r,5000);
}
test('Royale correct guesses eliminate and grant a bonus turn with the final guess already spent',()=>{
  const r=game(),actor=r.players.find(p=>p.id===r.turnId);
  const target=r.players.find(p=>p!==actor);guess(r,actor,target);
  assert.equal(target.alive,false);assert.equal(r.turnId,actor.id);assert.equal(actor.guessUsed,true);
  const nextTarget=r.players.find(p=>p.alive&&p!==actor);
  assert.throws(()=>act(r,actor.id,'guess',{targetId:nextTarget.id,characterId:nextTarget.secretCharacterId}),/one final guess/);
  act(r,actor.id,'ask',{targetId:nextTarget.id,text:'Human?'});
  assert.equal(r.phase,'AWAITING_ANSWER');
});
test('Duel auto-selection, wrong guesses skip exactly the next turn',()=>{
  const r=game(2),a=r.players.find(p=>p.id===r.turnId),b=r.players.find(p=>p!==a);
  assert.equal(r.mode,'CLASSIC_DUEL');guess(r,a,b,false);
  assert.equal(r.turnId,b.id);assert.equal(a.skip,1);
  act(r,b.id,'end_turn');assert.equal(r.turnId,b.id);assert.equal(a.skip,0);
  act(r,b.id,'end_turn');assert.equal(r.turnId,a.id);
  assert.throws(()=>act(r,a.id,'guess',{targetId:b.id,characterId:b.secretCharacterId}),/one final guess/);
  act(r,a.id,'end_turn');guess(r,b,a);assert.equal(r.winnerId,b.id);
});
test('Ring inherits the eliminated target and resets private flips',()=>{
  const r=game(5,'TARGET_RING'),a=r.players.find(p=>p.id===r.turnId);
  const t=r.players.find(p=>p.id===r.ring[a.id]),next=r.ring[t.id];
  act(r,a.id,'sync_flips',{flips:{[t.id]:[1,2]}});
  guess(r,a,t);
  assert.equal(r.ring[a.id],next);assert.deepEqual(a.flips,{});
  assert.equal(new Set(Object.values(r.ring)).size,4);
  for(const p of r.players.filter(p=>p.alive))assert.notEqual(r.ring[p.id],p.id);
});
test('Ring restriction, lockout and alert avoid exposing hunter identity',()=>{
  const r=game(4,'TARGET_RING'),a=r.players.find(p=>p.id===r.turnId),t=r.players.find(p=>p.id===r.ring[a.id]);
  const other=r.players.find(p=>p!==a&&p!==t);
  assert.throws(()=>act(r,a.id,'ask',{targetId:other.id,text:'Has a hat?'}));
  guess(r,a,t,false);
  const v=view(r,t.id);assert.ok(v.self.alert);assert.deepEqual(v.events,[{type:'MISSED'}]);
  assert.equal(a.skip,1);
});
test('public and private state contains only authorized fields in every phase',()=>{
  const r=game(4,'TARGET_RING'),a=r.players.find(p=>p.id===r.turnId),t=r.players.find(p=>p.id===r.ring[a.id]);
  const v=view(r,a.id);
  assert.equal(v.self.secretCharacterId,a.secretCharacterId);
  assert.equal(v.currentTargetId,t.id);assert.ok(!('ring' in v));
  for(const p of v.players)assert.ok(!('secretCharacterId' in p));
  act(r,a.id,'ask',{targetId:t.id,text:'Has a hat?'});
  for(const p of r.players) {const v=view(r,p.id);assert.ok(!('actorId' in v.question));if(p!==a)assert.equal(v.turnId,null);}
  act(r,t.id,'answer',{answer:'YES'});
  for(const p of r.players)assert.ok(!('actorId' in view(r,p.id).history[0]));
  act(r,a.id,'guess',{targetId:t.id,characterId:board.find(c=>c.id!==t.secretCharacterId).id});
  for(const p of r.players) {
    const v=view(r,p.id);assert.ok(!('actorId' in v.showdown));assert.ok(!('targetId' in v.showdown));
    assert.ok(v.players.every(p=>!('secretCharacterId' in p)));
  }
  tickGame(r,5000);assert.ok(view(r,a.id).players.every(p=>!('secretCharacterId' in p)));
});
test('Text answers are restricted, saved and broadcast; Voice skips Q&A',()=>{
  const r=game(),a=r.players.find(p=>p.id===r.turnId),t=r.players.find(p=>p!==a);
  act(r,a.id,'ask',{targetId:t.id,text:'Is your character human?'});
  assert.throws(()=>act(r,a.id,'end_turn'));assert.throws(()=>act(r,a.id,'answer',{answer:'YES'}));
  act(r,t.id,'answer',{answer:'UNSURE'});
  assert.equal(r.history.length,1);
  assert.throws(()=>act(r,a.id,'ask',{targetId:t.id,text:'Another question?'}));
  act(r,a.id,'end_turn');assert.equal(view(r,a.id).history[0].answer,'UNSURE');
  const v=game(3,'BATTLE_ROYALE','VOICE');
  assert.throws(()=>act(v,v.turnId,'ask',{targetId:v.players.find(p=>p.id!==v.turnId).id,text:'Question?'}));
});
test('flips are private, validated, detached snapshots and restore independently for each target',()=>{
  const r=game(),a=r.players[0],others=r.players.slice(1);
  act(r,a.id,'sync_flips',{flips:{[others[0].id]:[1,2],[others[1].id]:[3]}});
  assert.deepEqual(view(r,a.id).self.flips,a.flips);
  assert.deepEqual(view(r,others[0].id).self.flips,{});
  assert.throws(()=>act(r,a.id,'sync_flips',{flips:{[a.id]:[1]}}));
  assert.throws(()=>act(r,a.id,'sync_flips',{flips:{[others[0].id]:[999]}}));
  const v=view(r,a.id);v.self.flips[others[0].id].push(24);assert.equal(a.flips[others[0].id].length,2);
  assert.throws(()=>view(r,'unknown'));
});

test('2–8 players receive unique secrets and only eliminated players are publicly revealed',()=>{
  for(let n=2;n<=8;n++) {
    const r=game(n),actor=r.players.find(p=>p.id===r.turnId),target=r.players.find(p=>p!==actor);
    assert.equal(new Set(r.players.map(p=>p.secretCharacterId)).size,n);
    act(r,actor.id,'guess',{targetId:target.id,characterId:target.secretCharacterId});
    tickGame(r,4999);
    assert.equal(r.phase,'SHOWDOWN');assert.equal(target.alive,true);
    tickGame(r,5000);
    assert.equal(target.alive,false);
    for(const p of view(r,actor.id).players) {
      if(!p.alive||r.phase==='GAME_OVER')assert.ok(Number.isInteger(p.secretCharacterId));
      else assert.ok(!('secretCharacterId' in p));
    }
  }
});

test('match awards use server guesses and session streaks survive a rematch',()=>{
  const r=game(2),actor=r.players.find(p=>p.id===r.turnId),target=r.players.find(p=>p!==actor);
  guess(r,actor,target);
  const awards=view(r,actor.id).awards;
  assert.equal(awards.sharpest,actor.id);
  assert.equal(awards.fastest,actor.id);
  assert.equal(awards.streaks.find(p=>p.id===actor.id).count,1);
  r.phase='LOBBY';
  startGame(r,board);
  assert.equal(actor.winStreak,1);
  assert.deepEqual(actor.stats,{guesses:0,hits:0,fastest:null});
  assert.equal(view(r,actor.id).awards,undefined);
});

test('leaving repairs the Ring, resets its hunter board and transfers the host',()=>{
  const r=game(4,'TARGET_RING'),id=r.hostId;
  const hunterId=Object.keys(r.ring).find(p=>r.ring[p]===id),next=r.ring[id];
  r.players.find(p=>p.id===hunterId).flips={[id]:[1,2]};
  leavePlayer(r,id);
  assert.equal(r.players.length,3);assert.ok(!r.players.some(p=>p.id===id));
  assert.notEqual(r.hostId,id);assert.equal(r.ring[hunterId],next);
  assert.deepEqual(r.players.find(p=>p.id===hunterId).flips,{});
  assert.equal(Object.keys(r.ring).length,3);
  assert.ok(!Object.values(r.ring).includes(id));
});
test('leaving cancels questions and showdowns involving the departed target',()=>{
  for(const type of ['ask','guess']){
    const r=game(3),actor=r.players.find(p=>p.id===r.turnId),target=r.players.find(p=>p!==actor);
    act(r,actor.id,type,{targetId:target.id,text:'Human?',characterId:1});
    leavePlayer(r,target.id);
    assert.equal(r.phase,'ACTIVE_TURN');assert.equal(r.turnId,actor.id);
    assert.equal(r.question,null);assert.equal(r.showdown,null);assert.equal(r.deadline,null);
    tickGame(r,100000);assert.equal(r.phase,'ACTIVE_TURN');
  }
});
test('departing active players advance the turn, and a departing duelist forfeits',()=>{
  const r=game(3),id=r.turnId;leavePlayer(r,id);
  assert.equal(r.phase,'ACTIVE_TURN');assert.notEqual(r.turnId,id);
  const duel=game(2),leaver=duel.players[0],winner=duel.players[1];
  leavePlayer(duel,leaver.id);assert.equal(duel.phase,'GAME_OVER');
  assert.equal(duel.winnerId,winner.id);assert.equal(view(duel,winner.id).winnerName,winner.name);
});
test('character reveal still waits for remaining players when its selected first player leaves',()=>{
  const r=createRoom('TEST','Host');
  addPlayer(r,'A');addPlayer(r,'B');startGame(r,board);
  leavePlayer(r,r.turnId);assert.equal(r.phase,'CHARACTER_REVEAL');
  r.players.forEach(p=>act(r,p.id,'ready'));assert.equal(r.phase,'ACTIVE_TURN');
});
test('completed match winner name survives their departure',()=>{
  const r=game(2),actor=r.players.find(p=>p.id===r.turnId),target=r.players.find(p=>p!==actor);
  guess(r,actor,target);leavePlayer(r,actor.id);
  assert.equal(view(r,target.id).winnerName,actor.name);
  assert.equal(r.players.length,1);
});
test('final guess is consumed at submission, rejects replay, remains private and resets for rematches',()=>{
  for(const mode of ['BATTLE_ROYALE','TARGET_RING']){
    const r=game(3,mode),actor=r.players.find(p=>p.id===r.turnId);
    const target=r.players.find(p=>p.id===(mode==='TARGET_RING'?r.ring[actor.id]:r.players.find(p=>p!==actor).id));
    const fields={targetId:target.id,characterId:target.secretCharacterId};
    act(r,actor.id,'guess',fields);
    assert.equal(view(r,actor.id).self.guessUsed,true);
    assert.ok(view(r,target.id).players.every(p=>!('guessUsed' in p)));
    assert.throws(()=>act(r,actor.id,'guess',fields));
    tickGame(r,5000);assert.equal(r.lastResult.correct,true);
    r.phase='LOBBY';startGame(r,board);
    assert.equal(actor.guessUsed,false);
  }
});
test('every surviving player spending their only guess ends a match in a draw',()=>{
  for(const mode of ['BATTLE_ROYALE','TARGET_RING']){
    const r=game(3,mode);
    for(let n=0;n<3;n++){
      const actor=r.players.find(p=>p.id===r.turnId),target=r.players.find(p=>p.id===(mode==='TARGET_RING'?r.ring[actor.id]:r.players.find(p=>p!==actor).id));
      guess(r,actor,target,false);
      assert.equal(r.lastResult.correct,false);
    }
    assert.equal(r.phase,'GAME_OVER');assert.equal(r.draw,true);assert.equal(r.winnerId,null);
    assert.equal(view(r,r.players[0].id).draw,true);
  }
});
