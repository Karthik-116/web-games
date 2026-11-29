import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MotionConfig } from 'framer-motion';
import { ArrowRight, CircleHelp, Clock3, Fingerprint, LogIn, Plus, Radio, Settings2, Users, Volume2, VolumeX, X } from 'lucide-react';
import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import Board from './Board';
import MatchDock from './MatchDock';
import { Dialog, Guide, HealthScreen } from './Overlays';
import { useConnection, useSound } from './connection';
import { phases, type Lobby, type Match, type Send } from './game';
import './style.css';

function Timer({g}:{g:Match}) {
  const [now,setNow]=useState(Date.now);
  useEffect(()=>{const id=setInterval(()=>setNow(Date.now()),200);return()=>clearInterval(id);},[]);
  if (!g.deadline && !g.paused) return null;
  const sec=Math.max(0,Math.ceil((g.paused?g.remainingMs??0:(g.deadline??now)-now)/1000));
  return <span className={'timer '+(sec<=5?'urgent':'')}><Clock3 size={14}/>{g.paused?'Ⅱ ':''}{Math.floor(sec/60)}:{String(sec%60).padStart(2,'0')}</span>;
}

function Settings({lobby,send}:{lobby:Lobby;send:Send}) {
  const {settings}=lobby;
  return <><label>Game mode<select value={lobby.mode} onChange={e=>send('settings',{...settings,mode:e.target.value})}><option value="AUTO">Auto-Dealer</option><option value="MODERATOR">Moderator</option></select></label>
    <label>Rounds<select value={settings.rounds??''} onChange={e=>send('settings',{...settings,rounds:Number(e.target.value)||null})}><option value="">Based on player count</option>{Array.from({length:8},(_,i)=><option key={i}>{i+8}</option>)}</select></label>
    <label>Cop turn · {settings.turnSeconds}s<input type="range" min="30" max="120" value={settings.turnSeconds} onChange={e=>send('settings',{...settings,turnSeconds:Number(e.target.value)})}/></label></>;
}

function App() {
  const {room,online,absent,error,setError,health,retry,enter,send}=useConnection();
  const sound=useSound(), [modal,setModal]=useState<''|'create'|'join'|'help'|'roster'|'settings'>('');
  const [choice,setChoice]=useState({version:-1,node:''}), [held,onHold]=useState(false);
  const g=room && room.phase!=='LOBBY'?room:undefined, lobby=room?.phase==='LOBBY'?room:undefined;
  const host=room && room.hostId===room.playerId, count=lobby?lobby.roster.length-Number(lobby.mode==='MODERATOR'):0;
  const selected=choice.version===g?.version?choice.node:'';
  useEffect(()=>{if(room?.code)setModal('');},[room?.code]);
  useEffect(()=>{if(g)sound.play(475);},[g?.version]);
  const close=()=>setModal('');
  const boardGame=g?.phase==='ROLE_REVEAL' && g.self.role!=='DEALER' && !held?undefined:g;
  const message=error || room?.banner;
  return <MotionConfig reducedMotion="user"><main className="h-[100dvh] w-screen overflow-hidden flex flex-col app">
    <header className="topbar"><div className="bar-inner"><div className="brand"><span className="brand-icon"><Fingerprint/></span><div>CROOKED <b>COPS</b></div></div>
      <div className="status">{g?<><span className="round-pill">R{String(g.round).padStart(2,'0')}<small> / {g.rules.rounds}</small></span><b className="phase">{phases[g.phase]}</b><Timer g={g}/></>
        :<span className="online"><i className={online?'online-dot':'away-dot'}/>{online?'HQ online':'Connecting'}</span>}</div>
      <div className="bar-actions">{room&&<button className="icon presence" aria-label={'Players, '+absent.length+' disconnected'} onClick={()=>setModal('roster')}><Users/>{!!absent.length&&<i className="away-dot"/>}</button>}
        <button className="icon" aria-label={sound.muted?'Enable sound':'Mute sound'} aria-pressed={!sound.muted} onClick={sound.toggle}>{sound.muted?<VolumeX/>:<Volume2/>}</button>
        <button className="icon" aria-label="How to Play" onClick={()=>setModal('help')}><CircleHelp/></button></div>
    </div></header>
    <Board game={boardGame} selected={selected} disabled={!online} select={node=>{if(g){setChoice({version:g.version,node});sound.play(580);}}}/>
    <footer className="dock"><div className="dock-scroll"><div className="dock-inner">
      {!room ? <><div className="dock-heading"><div><div className="eyebrow"><Users size={13}/>5–14 PLAYERS</div><h1>Multiplayer lobby</h1></div></div>
        <div className="dock-actions"><button className="primary" disabled={!online} onClick={()=>setModal('create')}><Plus/>Create room</button>
        <button className="quiet" disabled={!online} onClick={()=>setModal('join')}><LogIn/>Join room</button></div></>
      :lobby?<><div className="dock-heading"><div><div className="eyebrow"><Radio size={13}/>ROOM LOBBY</div><h2 className="room-code">{room.code}</h2></div>
        <button className="quiet" onClick={()=>setModal('roster')}><Users/>{count} / 14{absent.length>0&&<i className="away-dot"/>}</button></div>
        <div className="dock-actions">{host?<><button className="primary" disabled={count<5||!online} onClick={()=>send('start')}>{count<5?`Waiting for ${5-count} more`:'Deal roles'}<ArrowRight/></button>
          <button className="quiet" onClick={()=>setModal('settings')}><Settings2/>Settings</button></>:<span className="muted">Waiting for the host to deal roles.</span>}</div></>
      :g&&<MatchDock key={g.code+g.version} g={g} node={selected} online={online} send={send} onHold={onHold} play={sound.play}/>}
    </div></div></footer>
    {(message || (room&&!online))&&<div className="toast" role="status"><Radio size={16}/><span>{message || 'Reconnecting to HQ…'}</span>{error&&<button className="icon" aria-label="Dismiss error" onClick={()=>setError('')}><X/></button>}</div>}
    {modal==='help'&&<Guide close={close}/>}
    {(modal==='create'||modal==='join')&&!room&&<Dialog title={modal==='create'?'Create room':'Join room'} close={close}>
      <form onSubmit={e=>{e.preventDefault();enter(modal,new FormData(e.currentTarget));}}>
        <label>Player name<input name="name" required maxLength={24} autoComplete="nickname" defaultValue={localStorage.getItem('playerName')??''}/></label>
        {modal==='create'?<label>Game mode<select name="mode"><option value="AUTO">Auto-Dealer · everyone plays</option><option value="MODERATOR">Moderator · host deals</option></select></label>
          :<label>Room code<input className="code-input" name="code" required minLength={4} maxLength={4} autoCapitalize="characters" placeholder="K9QX"/></label>}
        {error&&<p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={!online}>{modal==='create'?'Create room':'Join room'}<ArrowRight/></button></form></Dialog>}
    {modal==='roster'&&room&&<Dialog title={'Room '+room.code} close={close}>{room.roster.map(p=><div className="player" key={p.id}><span><i className={absent.includes(p.id)?'away-dot':'online-dot'} aria-label={absent.includes(p.id)?'Disconnected':'Connected'}/>{p.name}</span><small>{[p.id===room.playerId&&'You',p.id===room.hostId&&(room.mode==='AUTO'?'Host':'Dealer')].filter(Boolean).join(' · ')}</small></div>)}</Dialog>}
    {modal==='settings'&&lobby&&host&&<Dialog title="Room settings" close={close}><fieldset disabled={!online}><Settings lobby={lobby} send={send}/></fieldset></Dialog>}
    {(health==='slow'||health==='error')&&<HealthScreen failed={health==='error'} retry={retry}/>}
  </main></MotionConfig>;
}
createRoot(document.getElementById('root')!).render(<App/>);

