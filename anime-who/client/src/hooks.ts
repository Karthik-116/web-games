import {useEffect,useRef,useState} from 'react';
import {io} from 'socket.io-client';
import type {Room,Send} from './types';
const socket=io({autoConnect:false});
const prefix='anime-who.';
type Reply={ok:boolean;error?:string;roomCode:string;playerToken:string;playerName:string};
function clear(){['roomCode','playerToken','playerName'].forEach(k=>localStorage.removeItem(prefix+k));}
export function useGame() {
  const [room,setRoom]=useState<Room>(),[online,setOnline]=useState(false),[error,setError]=useState('');
  const [health,setHealth]=useState('pending'),[attempt,setAttempt]=useState(0);
  const stateRef=useRef<Room|undefined>(undefined);
  useEffect(()=>{
    let active=true;
    const controller=new AbortController(),slow=setTimeout(()=>setHealth('slow'),1500),timeout=setTimeout(()=>controller.abort(),60000);
    setHealth('pending');
    fetch('/api/health',{cache:'no-store',signal:controller.signal}).then(async r=>{
      if(!r.ok||!(await r.json()).ok)throw Error();
      if(active)setHealth('ready');
    }).catch(()=>{if(active)setHealth('error');}).finally(()=>{clearTimeout(slow);clearTimeout(timeout);});
    return()=>{active=false;clearTimeout(slow);clearTimeout(timeout);controller.abort();};
  },[attempt]);
  useEffect(()=>{
    if(health!=='ready')return;
    socket.on('state',(r:Room)=>{stateRef.current=r;setRoom(r);});
    socket.on('connect',()=>{
      const playerToken=localStorage.getItem(prefix+'playerToken');
      if(!playerToken){setOnline(true);return;}
      socket.emit('rejoin_room',{roomCode:localStorage.getItem(prefix+'roomCode'),playerToken},(r:Reply)=>{
        if(!r.ok){clear();setRoom(undefined);stateRef.current=undefined;setError(r.error??'Session unavailable.');}
        setOnline(true);
      });
    });
    socket.on('disconnect',()=>setOnline(false));
    socket.on('expired',()=>{clear();setRoom(undefined);stateRef.current=undefined;setError('This room expired. Create a new room.');});
    socket.on('replaced',()=>{setOnline(false);setError('Your seat is active in another tab. Reload to return here.');});
    socket.connect();
    return()=>{socket.removeAllListeners();socket.disconnect();};
  },[health]);
  const send:Send=(type,fields={})=>{
    const r=stateRef.current;if(!r||!online)return;
    socket.timeout(10000).emit('command',{type,version:r.version,...fields},(err:Error|null,reply:Reply)=>{
      if(err)setError('Connection interrupted. Check your screen before retrying.');
      else if(!reply.ok)setError(reply.error??'Action failed.');
    });
  };
  function enter(event:'create_room'|'join_room',data:Record<string,string>){
    socket.timeout(10000).emit(event,data,(err:Error|null,r:Reply)=>{
      if(err||!r.ok){setError(r?.error??'Connection interrupted. Please retry.');return;}
      for(const key of ['roomCode','playerToken','playerName'] as const)localStorage.setItem(prefix+key,r[key]);
    });
  }
  async function syncFlips(opponentId:string,characters:number[]) {
    const r=stateRef.current;if(!r||!online)return false;
    try {
      const reply=await socket.timeout(8000).emitWithAck('sync_flips',{version:r.version,flips:{...r.self.flips,[opponentId]:characters}}) as Reply;
      if(!reply.ok)setError(reply.error??'Flip could not be saved.');
      return reply.ok;
    }catch{setError('Flip could not be saved. Reconnect and retry.');return false;}
  }
  async function leaveRoom() {
    if(!socket.connected)return false;
    try {
      const reply=await socket.timeout(10000).emitWithAck('leave_room',{}) as Reply;
      if(!reply.ok){setError(reply.error??'Could not leave the room.');return false;}
      clear();stateRef.current=undefined;setRoom(undefined);setError('');
      return true;
    }catch{setError('Connection interrupted. Reconnect and try leaving again.');return false;}
  }
  return {room,online,error,setError,health,retry:()=>setAttempt(n=>n+1),send,enter,syncFlips,leaveRoom};
}

export function useAudio(){
  const [muted,setMuted]=useState(localStorage.getItem(prefix+'muted')!=='false'),ctx=useRef<AudioContext|null>(null);
  async function unlock(){
    try{ctx.current??=new AudioContext();if(ctx.current.state==='suspended')await ctx.current.resume();}catch{/* Audio is optional on unsupported browsers. */}
  }
  useEffect(()=>{
    if(muted)return;
    const listener=()=>{void unlock();};
    window.addEventListener('pointerdown',listener,{once:true});window.addEventListener('keydown',listener,{once:true});
    return()=>{window.removeEventListener('pointerdown',listener);window.removeEventListener('keydown',listener);};
  },[muted]);
  function play(kind:'flip'|'turn'|'showdown'|'eliminate'){
    const c=ctx.current;if(muted||!c||c.state!=='running')return;
    const notes={flip:[820,400,.06],turn:[520,780,.18],showdown:[170,85,.65],eliminate:[100,30,.45]}[kind];
    const osc=c.createOscillator(),gain=c.createGain(),t=c.currentTime;
    osc.type=kind==='eliminate'?'triangle':'sine';
    osc.frequency.setValueAtTime(notes[0],t);osc.frequency.exponentialRampToValueAtTime(notes[1],t+notes[2]);
    gain.gain.setValueAtTime(.001,t);gain.gain.exponentialRampToValueAtTime(.06,t+.01);gain.gain.exponentialRampToValueAtTime(.001,t+notes[2]);
    osc.connect(gain).connect(c.destination);osc.start(t);osc.stop(t+notes[2]+.01);
    osc.onended=()=>{osc.disconnect();gain.disconnect();};
  }
  return {muted,play,toggle:async()=>{if(muted)await unlock();setMuted(!muted);localStorage.setItem(prefix+'muted',String(!muted));}};
}

