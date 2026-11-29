import {randomInt,randomUUID} from 'node:crypto';
export class RuleError extends Error {}
export function check(condition,message) {if(!condition)throw new RuleError(message);}
const shuffle=input=>{const a=[...input];for(let i=a.length-1;i>0;i--){const j=randomInt(i+1);[a[i],a[j]]=[a[j],a[i]];}return a;};
export function addPlayer(room,name) {
  check(room.phase==='LOBBY','Game already started.');
  check(typeof name==='string'&&name.trim().length>0&&name.trim().length<=24,'Use a name of 1–24 characters.');
  check(room.players.length<8,'Room is full.');
  const p={id:randomUUID(),name:name.trim(),alive:true,secretCharacterId:null,flips:{},skip:0,guessUsed:false};
  room.players.push(p);return p.id;
}
export function createRoom(code,name) {
  const room={code,phase:'LOBBY',version:0,players:[],hostId:null,settings:{mode:'BATTLE_ROYALE',pacing:'TEXT',roster:{preset:'shonen-legends'}},
    board:[],history:[],events:[],ring:{},turnId:null,question:null,showdown:null,deadline:null,ready:[],winnerId:null};
  room.hostId=addPlayer(room,name);return room;
}
const living=r=>r.players.filter(p=>p.alive);
function phase(r,value){r.phase=value;r.version++;}
function targets(r,p) {
  if(!p.alive)return [];
  return r.mode==='TARGET_RING'?[r.ring[p.id]].filter(Boolean):living(r).filter(t=>t.id!==p.id).map(t=>t.id);
}
export function validBoard(board) {
  return Array.isArray(board)&&board.length===24&&new Set(board.map(c=>c.id)).size===24&&board.every(c=>
    Number.isInteger(c.id)&&typeof c.name==='string'&&c.name.trim()&&typeof c.animeTitle==='string'&&c.animeTitle.trim()&&
    typeof c.image==='string'&&c.image.startsWith('https://'));
}
export function startGame(r,board,now=Date.now()) {
  check(r.phase==='LOBBY','Game already started.');
  check(r.players.length>=2&&r.players.length<=8,'A game needs 2–8 players.');
  check(validBoard(board),'A board must contain exactly 24 unique eligible characters.');
  r.board=structuredClone(board);r.mode=r.players.length===2?'CLASSIC_DUEL':r.settings.mode;
  check(['CLASSIC_DUEL','BATTLE_ROYALE','TARGET_RING'].includes(r.mode),'Invalid player mode.');
  const cards=shuffle(board),order=shuffle(r.players.map(p=>p.id));
  r.players.forEach(p=>Object.assign(p,{alive:true,secretCharacterId:cards.pop().id,flips:{},skip:0,alert:null,guessUsed:false,
    stats:{guesses:0,hits:0,fastest:null},winStreak:p.winStreak??0}));
  r.ring={};if(r.mode==='TARGET_RING')order.forEach((id,i)=>{r.ring[id]=order[(i+1)%order.length];});
  r.turnId=order[0];r.history=[];r.events=[];r.question=null;r.showdown=null;r.winnerId=null;r.ready=[];r.deadline=null;
  r.startedAt=now;r.lastResult=null;r.winnerName=null;r.draw=false;
  phase(r,'CHARACTER_REVEAL');
}
function nextTurn(r) {
  let i=r.players.findIndex(p=>p.id===r.turnId);
  // Each living player can owe at most one skipped turn.
  for(let n=0;n<r.players.length*2;n++) {
    i=(i+1)%r.players.length;const p=r.players[i];
    if(!p.alive)continue;
    if(p.skip){p.skip--;continue;}
    r.turnId=p.id;r.question=null;phase(r,'ACTIVE_TURN');return;
  }
  throw new RuleError('No eligible player.');
}
function gameOver(r) {
  const alive=living(r);
  if(alive.length>1&&!alive.every(p=>p.guessUsed))return false;
  if(!alive.length)return false;
  if(alive.length>1) {
    r.draw=true;r.winnerId=null;r.winnerName=null;
    r.turnId=null;r.ring={};phase(r,'GAME_OVER');return true;
  }
  r.winnerId=alive[0].id;
  r.winnerName=alive[0].name;
  for(const p of r.players)p.winStreak=p.id===r.winnerId?(p.winStreak??0)+1:0;
  r.turnId=null;r.ring={};phase(r,'GAME_OVER');return true;
}
export function leavePlayer(r,id) {
  const player=r.players.find(p=>p.id===id);
  check(player,'Unknown player.');
  const active=!['LOBBY','GAME_OVER'].includes(r.phase);
  player.alive=false;
  if(r.mode==='TARGET_RING'&&r.ring[id]) {
    const hunterId=Object.keys(r.ring).find(key=>r.ring[key]===id);
    if(hunterId&&hunterId!==id) {
      r.ring[hunterId]=r.ring[id];
      r.players.find(p=>p.id===hunterId).flips={};
    }
    delete r.ring[id];
  }
  for(const p of r.players)delete p.flips[id];
  r.ready=r.ready.filter(readyId=>readyId!==id);
  if(active) {
    if(living(r).length===1) {
      r.question=null;r.showdown=null;r.deadline=null;
      gameOver(r);
    } else if(living(r).length>1) {
      if(r.turnId===id) {
        if(r.phase==='CHARACTER_REVEAL')r.turnId=living(r)[0].id;
        else {
          r.showdown=null;r.deadline=null;
          nextTurn(r);
        }
      } else if(r.question?.targetId===id||r.showdown?.targetId===id) {
        r.question=null;r.showdown=null;r.deadline=null;
        phase(r,'ACTIVE_TURN');
      }
    }
  }
  r.players=r.players.filter(p=>p.id!==id);
  if(r.hostId===id)r.hostId=(living(r)[0]??r.players[0])?.id??null;
  if(r.phase==='CHARACTER_REVEAL'&&r.players.length>1&&r.ready.length===r.players.length) {
    r.deadline=null;phase(r,'ACTIVE_TURN');
  }
  if(active&&r.phase!=='GAME_OVER'&&living(r).length>1&&living(r).every(p=>p.guessUsed)) {
    r.question=null;r.showdown=null;r.deadline=null;gameOver(r);
  }
  r.version++;
}
export function tickGame(r,now=Date.now()) {
  if(r.phase==='CHARACTER_REVEAL'&&r.deadline<=now) {r.deadline=null;phase(r,'ACTIVE_TURN');}
  if(r.phase!=='SHOWDOWN'||r.deadline>now)return;
  const {actorId,targetId,characterId}=r.showdown,actor=r.players.find(p=>p.id===actorId),target=r.players.find(p=>p.id===targetId);
  const correct=characterId===target.secretCharacterId;
  actor.stats.guesses++;
  if(correct) {
    actor.stats.hits++;
    const elapsed=Math.max(0,now-r.startedAt);
    actor.stats.fastest=actor.stats.fastest===null?elapsed:Math.min(actor.stats.fastest,elapsed);
  }
  r.lastResult={id:r.version,correct,characterId,...(correct?{targetId}:{}),
    ...(r.mode==='TARGET_RING'?{}:{actorId})};
  r.events.push(correct?{type:'ELIMINATED',playerId:targetId,characterId}:{type:'MISSED',playerId:actorId});
  if(correct) {
    target.alive=false;
    if(r.mode==='TARGET_RING') {
      r.ring[actorId]=r.ring[targetId];delete r.ring[targetId];
      actor.flips={};
    }
    for(const p of r.players)delete p.flips[targetId];
  } else {
    actor.skip=1;
    if(r.mode==='TARGET_RING')target.alert='A guess against you missed.';
  }
  r.showdown=null;r.deadline=null;
  if(gameOver(r))return;
  if(correct&&r.mode==='BATTLE_ROYALE'){r.question=null;phase(r,'ACTIVE_TURN');}
  else nextTurn(r);
}
export function command(r,id,data,now=Date.now()) {
  const p=r.players.find(p=>p.id===id);check(p,'Unknown player.');
  check(data&&typeof data==='object'&&data.version===r.version,'Use the current game screen.');
  const {type}=data;
  if(type==='settings') {
    check(id===r.hostId&&r.phase==='LOBBY'&&!r.loading,'Lobby host only.');
    check(['BATTLE_ROYALE','TARGET_RING'].includes(data.mode)&&['TEXT','VOICE'].includes(data.pacing),'Invalid settings.');
    check(data.roster&&typeof data.roster==='object','Choose a roster.');
    r.settings={mode:data.mode,pacing:data.pacing,roster:structuredClone(data.roster)};return;
  }
  if(type==='sync_flips') {
    check(p.alive&&!['LOBBY','GAME_OVER'].includes(r.phase),'No active board.');
    const flips=data.flips;
    check(flips&&typeof flips==='object'&&!Array.isArray(flips),'Invalid card flips.');
    const allowed=targets(r,p),ids=new Set(r.board.map(c=>c.id));
    check(Object.entries(flips).every(([opponent,cards])=>allowed.includes(opponent)&&Array.isArray(cards)&&cards.length<=24&&
      new Set(cards).size===cards.length&&cards.every(c=>ids.has(c))),'Invalid opponent or character.');
    p.flips=structuredClone(flips);return;
  }
  if(type==='ready') {
    check(r.phase==='CHARACTER_REVEAL','Wait for character reveal.');
    if(!r.ready.includes(id))r.ready.push(id);
    if(r.ready.length===r.players.length){r.deadline=null;phase(r,'ACTIVE_TURN');}return;
  }
  if(type==='answer') {
    check(r.phase==='AWAITING_ANSWER'&&r.question.targetId===id,'Only the questioned opponent may answer.');
    check(['YES','NO','UNSURE'].includes(data.answer),'Choose YES, NO, or UNSURE.');
    r.question.answer=data.answer;r.history.push({...r.question});phase(r,'ACTIVE_TURN');return;
  }
  check(p.alive&&r.turnId===id&&r.phase==='ACTIVE_TURN','Wait for your turn.');
  if(type==='end_turn'){nextTurn(r);return;}
  check(targets(r,p).includes(data.targetId),'Choose a living permitted opponent.');
  if(type==='ask') {
    check(r.settings.pacing==='TEXT'&&!r.question,'One question per text turn.');
    check(typeof data.text==='string'&&data.text.trim().length>0&&data.text.trim().length<=240,'Ask a question of 1–240 characters.');
    r.question={actorId:id,targetId:data.targetId,text:data.text.trim(),answer:null};phase(r,'AWAITING_ANSWER');return;
  }
  check(type==='guess'&&r.board.some(c=>c.id===data.characterId),'Choose a board character.');
  check(!p.guessUsed,'You have already used your one final guess for this game.');
  p.guessUsed=true;
  r.showdown={actorId:id,targetId:data.targetId,characterId:data.characterId};r.deadline=now+4000;phase(r,'SHOWDOWN');
}
export function getFilteredStateForPlayer(r,id) {
  const p=r.players.find(p=>p.id===id);check(p,'Unknown player.');
  const reveal=r.phase==='GAME_OVER';
  const state={code:r.code,version:r.version,phase:r.phase,hostId:r.hostId,settings:structuredClone(r.settings),mode:r.mode??r.settings.mode,
    loading:Boolean(r.loading),board:structuredClone(r.board),turnId:r.turnId,deadline:r.deadline,winnerId:r.winnerId,winnerName:r.winnerName??null,draw:Boolean(r.draw),
    players:r.players.map(other=>({id:other.id,name:other.name,alive:other.alive,...(!other.alive||reveal?{secretCharacterId:other.secretCharacterId}:{})})),
    self:{id:p.id,secretCharacterId:p.secretCharacterId,flips:structuredClone(p.flips),skip:p.skip,ready:r.ready.includes(id),alert:p.alert??null,guessUsed:Boolean(p.guessUsed)},
    // Answered questions are public. In Ring mode omit actor identities so history cannot reconstruct the ring.
    history:r.history.map(q=>r.mode==='TARGET_RING'?{targetId:q.targetId,text:q.text,answer:q.answer}:{...q}),
    events:structuredClone(r.events)};
  state.lastResult=r.lastResult?structuredClone(r.lastResult):null;
  if(reveal) state.awards={
    sharpest:[...r.players].sort((a,b)=>b.stats.hits/Math.max(1,b.stats.guesses)-a.stats.hits/Math.max(1,a.stats.guesses)||b.stats.hits-a.stats.hits).filter(p=>p.stats.hits>0)[0]?.id??null,
    fastest:[...r.players].filter(p=>p.stats.fastest!==null).sort((a,b)=>a.stats.fastest-b.stats.fastest)[0]?.id??null,
    streaks:r.players.map(p=>({id:p.id,count:p.winStreak}))
  };
  if(r.mode==='TARGET_RING'&&p.alive&&r.ring[id])state.currentTargetId=r.ring[id];
  if(r.mode==='TARGET_RING')state.turnId=r.turnId===id?id:null;
  if(r.question) state.question=r.mode==='TARGET_RING'?{
    text:r.question.text,targetId:r.question.targetId,answer:r.question.answer,canAnswer:r.question.targetId===id
  }:{...r.question,canAnswer:r.question.targetId===id};
  // Guesses never expose a living target's true character, including wrong-guess showdowns.
  if(r.showdown)state.showdown=r.mode==='TARGET_RING'?{characterId:r.showdown.characterId,deadline:r.deadline}:
    {...r.showdown,deadline:r.deadline};
  if(r.mode==='TARGET_RING')state.events=r.events.map(e=>e.type==='MISSED'?{type:'MISSED'}:e);
  return state;
}

