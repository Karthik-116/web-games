import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import type { Room, Send } from './game';
const socket = io({autoConnect:false});
type Reply = {ok:boolean;error?:string;code:string;playerToken:string};
function clearSeat() {
  for (const key of ['roomCode','playerToken','playerName']) localStorage.removeItem(key);
}

export function useConnection() {
  const [room,setRoom] = useState<Room>(), [online,setOnline] = useState(false), [absent,setAbsent] = useState<string[]>([]);
  const [error,setError] = useState(''), [health,setHealth] = useState<'pending'|'slow'|'ready'|'error'>('pending'), [attempt,retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setHealth('pending');
    const slow = setTimeout(() => setHealth('slow'),1500);
    const timeout = setTimeout(() => controller.abort(),60000);
    let active = true;
    fetch('/api/health',{signal:controller.signal,cache:'no-store'}).then(async res => {
      if (!res.ok || !(await res.json()).ok) throw Error();
      if (active) setHealth('ready');
    }).catch(() => { if (active) setHealth('error'); }).finally(() => {clearTimeout(slow);clearTimeout(timeout);});
    return () => { active=false; controller.abort(); clearTimeout(slow); clearTimeout(timeout); };
  }, [attempt]);
  useEffect(() => {
    if (health !== 'ready') return;
    socket.on('state',(state:Room) => { setRoom(state); setError(''); });
    socket.on('presence',setAbsent);
    socket.on('connect',() => {
      const playerToken = localStorage.getItem('playerToken');
      if (!playerToken) { setOnline(true); return; }
      socket.emit('rejoin_room',{roomCode:localStorage.getItem('roomCode'),playerToken},(r:Reply) => {
        if (!r.ok) { clearSeat(); setRoom(undefined); setError(r.error ?? 'Room unavailable.'); }
        setOnline(true);
      });
    });
    socket.on('disconnect',() => setOnline(false));
    socket.on('expired',() => { clearSeat(); setRoom(undefined); setError('Room expired after two hours of inactivity.'); });
    socket.on('replaced',() => { setRoom(undefined); setError('Your seat is active in another tab. Reload to return here.'); });
    socket.connect();
    return () => { socket.removeAllListeners(); socket.disconnect(); };
  }, [health]);
  const send:Send = (type,fields={}) => {
    if (online && room) socket.emit('command',{type,version:room.version,...fields},(r:Reply) => {if (!r.ok) setError(r.error ?? 'Action failed.');});
  };
  function enter(event:'join'|'create',form:FormData) {
    if (!online) return;
    socket.emit(event,Object.fromEntries(form),(r:Reply) => {
      if (!r.ok) { setError(r.error ?? 'Room unavailable.'); return; }
      localStorage.setItem('playerToken',r.playerToken);
      localStorage.setItem('roomCode',r.code);
      localStorage.setItem('playerName',String(form.get('name')).trim());
    });
  }
  return {room,online,absent,error,setError,health,retry:()=>retry(n=>n+1),send,enter};
}

export function useSound() {
  const [muted,setMuted] = useState(localStorage.getItem('muted') !== 'false');
  const ctx = useRef<AudioContext|null>(null);
  async function unlock() {
    try {
      const Ctor = window.AudioContext || (window as Window & {webkitAudioContext?:typeof AudioContext}).webkitAudioContext;
      if (!Ctor) return null;
      ctx.current ??= new Ctor();
      if (ctx.current.state === 'suspended') await ctx.current.resume();
      return ctx.current;
    } catch { return null; }
  }
  useEffect(() => {
    if (muted) return;
    const activate = () => { void unlock(); };
    window.addEventListener('pointerdown',activate,{once:true});
    window.addEventListener('keydown',activate,{once:true});
    return () => {window.removeEventListener('pointerdown',activate);window.removeEventListener('keydown',activate);};
  },[muted]);
  function tone(freq:number) {
    const c=ctx.current;
    if (!c || c.state!=='running') return;
    const osc=c.createOscillator(), gain=c.createGain(), t=c.currentTime;
    osc.frequency.setValueAtTime(freq,t); osc.frequency.exponentialRampToValueAtTime(freq*0.8,t+0.12);
    gain.gain.setValueAtTime(0.001,t);gain.gain.exponentialRampToValueAtTime(0.045,t+0.012);
    gain.gain.exponentialRampToValueAtTime(0.001,t+0.13);
    osc.connect(gain).connect(c.destination); osc.start(t);osc.stop(t+0.14);
    osc.onended=()=>{osc.disconnect();gain.disconnect();};
  }
  return {muted,play:(freq:number)=>{if (!muted) tone(freq);},toggle:async()=>{
    localStorage.setItem('muted',String(!muted));setMuted(!muted);
    if (muted) {await unlock();tone(600);}
  }};
}
