import express from 'express';
import {createServer} from 'node:http';
import {randomInt,randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {Server} from 'socket.io';
import {createAniList,PRESETS} from './anilist.js';
import {addPlayer,createRoom,startGame,command,tickGame,getFilteredStateForPlayer,leavePlayer,check,RuleError} from './engine.js';
export const ROOM_TTL=2*60*60*1000;
export function createService({anilist=createAniList(),clock=Date.now}={}) {
  const app=express(),http=createServer(app),io=new Server(http,{maxHttpBufferSize:16384});
  const rooms=new Map();
  app.get('/api/health',(_q,res)=>res.set('Cache-Control','no-store').json({ok:true}));
  app.get('/api/anime/presets',(_q,res)=>res.json(PRESETS));
  app.get('/api/anime/search',async(req,res)=>{
    try{res.json(await anilist.search(req.query.search??req.query.q));}
    catch(e){res.status(e.status??502).json({error:e.message});}
  });
  app.use(express.static(fileURLToPath(new URL('../client/dist/',import.meta.url))));
  function publish(s) {
    for(const [id,socket] of s.connections) {
      const state=getFilteredStateForPlayer(s.room,id);
      state.players.forEach(p=>{p.connected=s.connections.has(p.id);});
      const encoded=JSON.stringify(state);
      if(socket.data.last!==encoded){socket.data.last=encoded;socket.emit('state',state);}
    }
  }
  function bind(s,id,socket) {
    const old=s.connections.get(id);
    s.connections.set(id,socket);
    if(old&&old!==socket){old.emit('replaced');old.disconnect(true);}
    socket.data.session=s;socket.data.id=id;s.lastActivity=clock();
  }
  function issue(s,id,socket) {
    const token=randomUUID();s.tokens.set(token,id);bind(s,id,socket);
    return {roomCode:s.room.code,playerToken:token,playerName:s.room.players.find(p=>p.id===id).name};
  }
  function sync(s) {
    if(clock()-s.lastActivity>=ROOM_TTL) {
      rooms.delete(s.room.code);
      for(const socket of s.connections.values()){socket.emit('expired');delete socket.data.session;delete socket.data.last;}
      s.connections.clear();s.tokens.clear();return false;
    }
    const version=s.room.version;tickGame(s.room,clock());if(version!==s.room.version)publish(s);
    return true;
  }
  function tick(){for(const s of rooms.values())sync(s);}
  const timer=setInterval(tick,100);timer.unref();
  io.on('connection',socket=>{
    function handle(event,fn) {
      socket.on(event,async(data,ack)=>{
        if(typeof ack!=='function')return;
        try{
          check(data&&typeof data==='object'&&!Array.isArray(data),'Invalid request.');
          const reply=await fn(data);
          ack({ok:true,...reply});
          if(socket.data.session)publish(socket.data.session);
        } catch(e){ack({ok:false,error:e instanceof RuleError||e.status?e.message:'Request failed. Please retry.'});}
      });
    }
    handle('create_room',data=>{
      check(!socket.data.session,'Already joined.');
      const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';let code;
      do{code=Array.from({length:4},()=>alphabet[randomInt(alphabet.length)]).join('');}while(rooms.has(code));
      const room=createRoom(code,data.playerName);
      const s={room,tokens:new Map(),connections:new Map(),lastActivity:clock()};rooms.set(code,s);
      return issue(s,room.hostId,socket);
    });
    function find(data) {
      check(!socket.data.session,'Already joined.');
      const s=typeof data.roomCode==='string'&&rooms.get(data.roomCode.toUpperCase());
      check(s&&sync(s),'Room unavailable.');return s;
    }
    handle('join_room',data=>{const s=find(data);return issue(s,addPlayer(s.room,data.playerName),socket);});
    handle('rejoin_room',data=>{const s=find(data),id=s.tokens.get(data.playerToken);check(id,'Session unavailable.');bind(s,id,socket);});
    function owned() {
      const s=socket.data.session;
      check(s&&s.connections.get(socket.data.id)===socket&&sync(s),'Session unavailable.');return s;
    }
    handle('leave_room',()=>{
      if(!socket.data.session)return;
      const s=owned(),id=socket.data.id;
      leavePlayer(s.room,id);
      s.connections.delete(id);
      for(const [token,playerId] of s.tokens)if(playerId===id)s.tokens.delete(token);
      delete socket.data.session;delete socket.data.id;delete socket.data.last;
      s.lastActivity=clock();
      if(!s.room.players.length)rooms.delete(s.room.code);
      else publish(s);
    });
    handle('command',async data=>{
      const s=owned(),r=s.room;
      if(data.type!=='start'&&data.type!=='rematch') {command(r,socket.data.id,data,clock());s.lastActivity=clock();return;}
      check(socket.data.id===r.hostId&&data.version===r.version&&!r.loading,'Host only. Use the current screen.');
      check((data.type==='start'&&r.phase==='LOBBY')||(data.type==='rematch'&&r.phase==='GAME_OVER'),'Invalid phase.');
      const count=r.players.length;
      check(count>=2&&count<=8,'A game needs 2–8 players.');
      r.loading=true;publish(s);
      const requestVersion=r.version,requestHost=r.hostId;
      try {
        const board=await anilist.roster(r.settings.roster);
        check(rooms.get(r.code)===s,'Room expired.');
        check(r.version===requestVersion&&r.hostId===requestHost,'Room changed. Start again when everyone is ready.');
        // A lobby join during the fetch is allowed and included in the assignment.
        if(r.phase==='GAME_OVER')r.phase='LOBBY';
        startGame(r,board,clock());r.deadline=clock()+15000;
      } finally {r.loading=false;publish(s);}
      s.lastActivity=clock();
    });
    handle('sync_flips',data=>{const s=owned();command(s.room,socket.data.id,{...data,type:'sync_flips'},clock());s.lastActivity=clock();});
    socket.on('disconnect',()=>{
      const s=socket.data.session;
      if(s?.connections.get(socket.data.id)===socket){s.connections.delete(socket.data.id);publish(s);}
    });
  });
  return {app,http,tick,close:()=>{clearInterval(timer);return new Promise(resolve=>io.close(resolve));}};
}

