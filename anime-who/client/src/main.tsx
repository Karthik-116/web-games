import {useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {MotionConfig} from 'framer-motion';
import {ArrowRight,CircleHelp,LoaderCircle,LogOut,Plus,Radio,ScanFace,Users,Volume2,VolumeX,X} from 'lucide-react';
import '@fontsource-variable/space-grotesk';
import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import {Dialog,Guide} from './Dialogs';
import Lobby from './Lobby';
import Match from './Match';
import PostGame from './PostGame';
import Showdown from './Showdown';
import {useAudio,useGame} from './hooks';
import type {Result} from './types';
import './style.css';

function App(){
  const game=useGame(),sound=useAudio(),r=game.room;
  const [modal,setModal]=useState<''|'create'|'join'|'help'|'players'|'leave'>(''),[result,setResult]=useState<Result>();
  const [leaving,setLeaving]=useState(false);
  const seenResult=useRef<number|undefined>(undefined),priorPhase=useRef<string|undefined>(undefined);
  useEffect(()=>{
    setModal('');setResult(undefined);
    seenResult.current=undefined;priorPhase.current=undefined;
  },[r?.code]);
  async function leave() {
    setLeaving(true);
    try{if(await game.leaveRoom())setModal('');}finally{setLeaving(false);}
  }
  useEffect(()=>{
    if(!r)return;
    if(priorPhase.current!==r.phase){
      if(r.phase==='SHOWDOWN'){setResult(undefined);sound.play('showdown');}
      else if(r.turnId===r.self.id)sound.play('turn');
    }
    priorPhase.current=r.phase;
  },[r?.phase,r?.turnId]);
  useEffect(()=>{
    if(!r?.lastResult||seenResult.current===r.lastResult.id)return;
    seenResult.current=r.lastResult.id;setResult(r.lastResult);sound.play(r.lastResult.correct?'eliminate':'turn');
  },[r?.lastResult?.id]);
  const playing=r&&!['LOBBY','GAME_OVER'].includes(r.phase),me=r?.players.find(p=>p.id===r.self.id);
  const ownTurn=r?.turnId===r?.self.id,mode=r?.mode==='TARGET_RING'?'TARGET RING':r?.mode==='CLASSIC_DUEL'?'CLASSIC DUEL':'BATTLE ROYALE';
  return <MotionConfig reducedMotion="user"><main className={'h-[100dvh] w-screen overflow-hidden flex flex-col anime-app '+(playing?'in-match':'')}>
    <header className="top-hud"><div className="hud-line"><button className="brand" aria-label="Anime Who home" onClick={()=>{if(r)setModal('leave');else setModal('');}}><span className="brand-mark"><ScanFace/></span><b>ANIME<span>WHO</span><i>?</i></b></button>
      {playing?<span className={'turn-indicator '+(ownTurn?'your-turn':'')}><i/>{r.phase==='CHARACTER_REVEAL'?'SECRET REVEAL':ownTurn?'YOUR TURN':r.phase==='SHOWDOWN'?'SHOWDOWN':'OPPONENT’S TURN'}</span>:<span className="edition">THE ANIME GUESSING GAME</span>}
      <div className="hud-tools">{r&&<button className="room-code" aria-label="View room players" onClick={()=>setModal('players')}>{r.code}{r.players.some(p=>!p.connected)&&<i className="disconnected"/>}</button>}
        <button className="icon" aria-label={sound.muted?'Enable sound':'Mute sound'} onClick={sound.toggle}>{sound.muted?<VolumeX/>:<Volume2/>}</button>
        <button className="icon" aria-label="How to Play" onClick={()=>setModal('help')}><CircleHelp/></button></div></div>
      {playing&&<div className="mode-strip"><span>{mode}</span><small>{r.settings.pacing==='VOICE'?'VOICE / IN-ROOM':'TEXT Q&A'} · {r.players.filter(p=>p.alive).length} ALIVE</small></div>}
    </header>
    {!r?<section className="landing scroll-region"><div className="landing-copy"><div className="eyebrow"><span className="tiny-line"/>A GAME OF FAMILIAR FACES</div><h1>You know<br/>the character.<br/><em>Do they?</em></h1>
      <p>24 faces. One secret.<br/>Ask the right questions. Find their anime identity.</p><div className="landing-actions"><button className="primary" disabled={!game.online} onClick={()=>setModal('create')}><Plus size={17}/>Create room<ArrowRight size={16}/></button><button className="quiet" disabled={!game.online} onClick={()=>setModal('join')}>Join room</button></div>
      <span className="landing-meta"><Users size={14}/>2–8 PLAYERS<span>NO DOWNLOADS</span></span></div>
      <div className="manga-art" aria-hidden="true"><div className="art-circle"/><div className="art-card card-a"><ScanFace/><b>WHO<span>?</span></b><small>THE SECRET IDENTITY</small></div><div className="art-card card-b"><b>24</b><small>POSSIBLE SUSPECTS</small></div><div className="art-stamp">ASK. FLIP. GUESS.</div></div>
    </section>:r.phase==='LOBBY'?<Lobby room={r} send={game.send} online={game.online}/>:r.phase==='GAME_OVER'?<PostGame room={r} send={game.send} online={game.online} onLeave={()=>setModal('leave')}/>:<Match room={r} online={game.online} send={game.send} sync={game.syncFlips} play={sound.play}/>}
    {(game.error||r&&!game.online)&&<div className="toast" role="alert"><Radio size={16}/><span>{game.error||'Reconnecting… Your board is saved.'}</span>{game.error&&<button className="icon" aria-label="Dismiss message" onClick={()=>game.setError('')}><X/></button>}</div>}
    {modal==='help'&&<Guide close={()=>setModal('')}/>}
    {modal==='leave'&&r&&<Dialog title="Leave this room?" close={()=>{if(!leaving)setModal('');}} dismissible={!leaving}>
      <p>You’ll leave the game and room. Create a new room to choose different anime or settings.</p>
      {game.error&&<p className="error" role="alert">{game.error}</p>}
      <div className="leave-actions"><button className="quiet" disabled={leaving} onClick={()=>setModal('')}>Stay in Room</button>
        <button className="danger" disabled={!game.online||leaving} onClick={()=>void leave()}>{leaving?<LoaderCircle className="spin"/>:<LogOut size={16}/>}Yes, Leave Room</button></div>
    </Dialog>}
    {(modal==='create'||modal==='join')&&<Dialog title={modal==='create'?'Create your room':'Join the party'} close={()=>setModal('')}>
      <form onSubmit={e=>{e.preventDefault();game.enter(modal==='create'?'create_room':'join_room',Object.fromEntries(new FormData(e.currentTarget)) as Record<string,string>);}}>
        <label>Player name<input name="playerName" maxLength={24} required autoComplete="nickname" defaultValue={localStorage.getItem('anime-who.playerName')??''}/></label>
        {modal==='join'&&<label>Room code<input name="roomCode" minLength={4} maxLength={4} required autoCapitalize="characters" className="code-input" placeholder="K9QX"/></label>}
        {game.error&&<p className="error">{game.error}</p>}<button className="primary" disabled={!game.online}>{modal==='create'?'Create room':'Join room'}<ArrowRight size={16}/></button></form></Dialog>}
    {modal==='players'&&r&&<Dialog title={'Room '+r.code} close={()=>setModal('')}>{r.players.map(p=><div className="player-row" key={p.id}><span className="avatar">{p.name.slice(0,2)}</span><b>{p.name}</b><small>{p.id===me?.id?'YOU':''} {!p.alive?'OUT':''}</small><i className={p.connected?'connected':'disconnected'}/></div>)}</Dialog>}
    {r&&(r.phase==='SHOWDOWN'||result)&&<Showdown room={r} result={r.phase==='SHOWDOWN'?undefined:result} dismiss={()=>setResult(undefined)}/>}
    {(game.health==='slow'||game.health==='error')&&<div className="cold-start" role="status"><div className="archive-loader"><ScanFace/><span/><span/><span/></div><h2>{game.health==='error'?'Archives unavailable':'Loading Anime Archives...'}</h2>
      {game.health==='error'&&<button className="primary" onClick={game.retry}>Retry connection</button>}</div>}
  </main></MotionConfig>;
}
createRoot(document.getElementById('root')!).render(<App/>);

