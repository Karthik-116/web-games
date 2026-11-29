import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, Check, ChevronRight, Eye, Fingerprint, LockKeyhole, LocateFixed, Radio, ScanSearch, ShieldAlert, SlidersHorizontal, X } from 'lucide-react';
import { roles, type Match, type Send } from './game';
import { Dialog } from './Overlays';

interface Props { g:Match; node:string; send:Send; online:boolean; onHold:(value:boolean)=>void; play:(freq:number)=>void }
export default function MatchDock({g,node,send,online,onHold,play}:Props) {
  const [held,setHeld]=useState(false), [peek,setPeek]=useState(false), [dialog,setDialog]=useState<''|'report'|'dealer'>('');
  const heldRef=useRef(false);
  function hold(value:boolean) {
    heldRef.current=value; setHeld(value); onHold(value);
    if (value) play(400);
  }
  useEffect(()=>{
    function conceal() { heldRef.current=false;setHeld(false);onHold(false);setPeek(false); }
    window.addEventListener('blur',conceal);
    const visibility=()=>{if(document.hidden)conceal();};
    document.addEventListener('visibilitychange',visibility);
    return ()=>{window.removeEventListener('blur',conceal);document.removeEventListener('visibilitychange',visibility);onHold(false);};
  },[onHold]);
  useEffect(()=>{
    if (!peek) return;
    const id=window.setTimeout(()=>setPeek(false),5000);
    return ()=>clearTimeout(id);
  },[peek]);
  const {self}=g, dealer=self.role==='DEALER', reveal=g.phase==='ROLE_REVEAL', cops=g.phase==='COPS_DISCUSS_AND_MOVE';
  const moving=self.choices.length>0 && !self.locked, valid=online && !g.paused && self.choices.includes(node);
  const intel=Boolean(self.clue || g.latestPing || g.intel?.length);
  const name=(id:string)=>g.roster.find(p=>p.id===id)?.name;
  const primary = (text:string,type:string,disabled=false) => <button className="primary" disabled={!online||disabled} onClick={()=>send(type)}>{text}<ArrowRight size={16}/></button>;
  const move=()=>send(g.phase==='THIEF_SPAWN'?'spawn':'move',{node});
  let title = 'Awaiting next phase';
  if (g.winner) title=g.winner.team==='HONEST_COPS'?'Honest Cops win':'Thieves & Crooked Cops win';
  else if (g.paused) title='Game paused';
  else if (dealer) title='Dealer controls';
  else if (reveal) title='Your role card';
  else if (self.locked) title='Choice locked';
  else if (moving) title=node && self.choices.includes(node)?'Destination · '+node:'Select a destination';
  else if (g.phase==='ROUND_SUMMARY') title='Round '+g.round+' report';
  else if (g.phase==='CROOKED_PING') title='Updating intel…';
  else if (self.captured) title='Captured · spectating';
  else if (g.phase==='THIEF_MOVE' || g.phase==='THIEF_SPAWN') title='Thieves are choosing';
  else if (cops) title='Cops are deliberating';
  return <>
    <div className="dock-heading"><div><div className="eyebrow"><LocateFixed size={13}/> {g.winner?'CASE CLOSED':'ACTION DOCK'}</div><h2>{title}</h2></div>
      {!dealer && <button className="quiet intel-button" disabled={!intel} aria-expanded={peek} onClick={()=>{setPeek(!peek);if(!peek)play(750);}}><Radio size={16}/>Private Intel</button>}</div>
    <div className="dock-actions">
      {!dealer && !g.winner && <button className={'hold '+(reveal?'prominent':'')} aria-label="Press & Hold to Reveal" onContextMenu={e=>e.preventDefault()}
        onPointerDown={e=>{if(e.button===0){e.currentTarget.setPointerCapture(e.pointerId);hold(true);}}}
        onLostPointerCapture={()=>hold(false)} onPointerUp={()=>hold(false)} onPointerCancel={()=>hold(false)} onBlur={()=>hold(false)}
        onKeyDown={e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();if(!e.repeat)hold(true);}}}
        onKeyUp={e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();hold(false);}}}><Fingerprint size={19}/><span>{reveal?'Hold to reveal':'Role card'}</span></button>}
      {reveal && !dealer && primary(self.ready?'Ready ✓':'Ready','ready',self.ready||g.paused)}
      {moving && !dealer && (cops ? <>
        <button className="primary" disabled={!valid} onClick={()=>send('cop',{node,action:'INVESTIGATE'})}><ScanSearch size={17}/>Investigate</button>
        <button className="danger" disabled={!valid||self.arrestBlocked} onClick={()=>send('cop',{node,action:'ARREST'})}><ShieldAlert size={17}/>{self.arrestBlocked?'Cooldown':'Arrest'}</button></>
        : <button className="primary" disabled={!valid} onClick={move}><Check size={17}/>Confirm Move</button>)}
      {g.phase==='ROUND_SUMMARY' && !dealer && primary('Continue','continue',g.paused)}
      {(g.summary || g.winner) && <button className="quiet" onClick={()=>setDialog('report')}>Report<ChevronRight size={15}/></button>}
      {dealer && <button className="quiet" onClick={()=>setDialog('dealer')}><SlidersHorizontal size={16}/>Dealer</button>}
      {g.winner && g.playerId===g.hostId && primary('Play again','again')}
    </div>
    {held && heldRef.current && <div className="private-card" role="status"><Fingerprint/><div><span className="eyebrow">PRIVATE ROLE</span><h3>{roles[self.role]}</h3>
      {self.node && <p>Position · {self.node}</p>}{!!g.allies?.length && <p>Partner · {g.allies.map(name).join(', ')}</p>}</div></div>}
    {peek && intel && <motion.aside className="private-drawer" aria-label="Private Intel" initial={{opacity:0,y:10}} animate={{opacity:1,y:0}}>
      <div className="dialog-heading"><h3><Eye size={17}/>Private Intel</h3><button className="icon" aria-label="Hide intel" onClick={()=>setPeek(false)}><X/></button></div>
      {g.latestPing && <p>Round {g.latestPing.round} ping · <b>{g.latestPing.nodes.join(', ')}</b></p>}
      {!g.latestPing && g.intel && <p>Thief ping · {g.intel.join(', ')}</p>}
      {self.clue && <p>Round {self.clue.round} · {self.clue.result}</p>}
      <div className="peek-progress"/></motion.aside>}
    {dialog==='report' && <Dialog title="Case report" close={()=>setDialog('')}>
      {g.winner && <p>{{CAPTURE:'Every Thief was captured.',PIECES:'The Thieves collected their target.',SURVIVAL:'A Thief survived the final round.'}[g.winner.reason]}</p>}
      {g.summary && <><p>Round {g.summary.round} · {g.summary.remaining} pieces remain. Target {g.rules.target}.</p>
        {g.summary.arrests.map((a,i)=><p key={i}>{a}</p>)}{!!g.summary.districts.length&&<p>District sighting · {g.summary.districts.join(', ')}</p>}</>}
      {g.reveal?.map(p=><div className="player" key={p.id}><span>{name(p.id)}</span><small>{roles[p.role]} {p.node} {p.captured?'· captured':''}</small></div>)}
    </Dialog>}
    {dialog==='dealer'&&<Dialog title="Dealer controls" close={()=>setDialog('')}><fieldset disabled={!online}>
      <div className="dock-actions">{!g.winner&&<><button className="quiet" onClick={()=>send(g.paused?'resume':'pause')}>{g.paused?'Resume':'Pause'}</button>
        <button className="primary" onClick={()=>send('advance')}>Force advance</button></>}
        <button className="quiet" disabled={!g.canUndo} onClick={()=>send('undo')}>Undo last phase</button></div>
      <form onSubmit={e=>{e.preventDefault();send('announce',{text:new FormData(e.currentTarget).get('text')});}}><label>Announcement<input name="text" maxLength={200} defaultValue={g.banner}/></label><button className="quiet"><Radio size={15}/>Broadcast</button></form></fieldset>
      {g.reveal?.map(p=><div className="player" key={p.id}><span>{name(p.id)}</span><small>{roles[p.role]} {p.node}</small></div>)}
    </Dialog>}
  </>;
}
