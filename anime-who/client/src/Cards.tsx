import {useEffect,useRef,useState} from 'react';
import {motion,useReducedMotion} from 'framer-motion';
import {Crosshair,Eye,RotateCcw,ScanFace,X} from 'lucide-react';
import type {Character} from './types';
export function Portrait({card}:{card:Character}){
  const [failed,setFailed]=useState(false),[loaded,setLoaded]=useState(false);
  return <div className="portrait">
    {(!loaded||failed)&&<div className="monogram" role="img" aria-label={card.name}>{card.name.split(' ').map(n=>n[0]).slice(0,2).join('')}<span>MANGA ARCHIVE</span></div>}
    {!failed&&<img src={card.image} alt={card.name} draggable={false} style={{opacity:loaded?1:0}}
      onLoad={()=>setLoaded(true)} onError={()=>setFailed(true)}/>}
  </div>;
}
export function CharacterCard({card,flipped,guessing,disabled,onFlip,onInspect,onGuess,index}:{
  card:Character;flipped:boolean;guessing:boolean;disabled:boolean;index:number;onFlip:()=>void;onInspect:()=>void;onGuess:()=>void
}){
  const timer=useRef<ReturnType<typeof setTimeout>|null>(null),long=useRef(false),origin=useRef({x:0,y:0});
  const reduced=useReducedMotion();
  function cancel(){if(timer.current)clearTimeout(timer.current);timer.current=null;}
  useEffect(()=>()=>cancel(),[]);
  return <div className={'character-card '+(guessing?'guessable':'')} data-character={card.id}>
    <button className="card-face-button" aria-label={card.name+(flipped?' · ruled out':'')}
    aria-pressed={flipped} disabled={disabled} onContextMenu={e=>e.preventDefault()}
    onPointerDown={e=>{
      if(e.button!==0)return;long.current=false;origin.current={x:e.clientX,y:e.clientY};
      e.currentTarget.setPointerCapture(e.pointerId);cancel();
      timer.current=setTimeout(()=>{long.current=true;onInspect();},400);
    }}
    onPointerMove={e=>{if(Math.hypot(e.clientX-origin.current.x,e.clientY-origin.current.y)>10){cancel();long.current=true;}}}
    onPointerUp={()=>{cancel();setTimeout(()=>{long.current=false;},0);}}
    onPointerCancel={()=>{cancel();long.current=true;}}
    onLostPointerCapture={()=>{cancel();setTimeout(()=>{long.current=false;},0);}}
    onClick={()=>{if(long.current){long.current=false;return;}guessing?onGuess():onFlip();}}
    onKeyDown={e=>{if(e.key==='i'||e.key==='I'){e.preventDefault();onInspect();}}}>
    <motion.div className="card-rotor" initial={false} animate={{rotateY:flipped&&!guessing?180:0}} transition={{duration:reduced?0:.34,ease:[.2,.7,.3,1]}}>
      <div className="card-front"><Portrait key={card.id} card={card}/><span className="card-no">{String(index+1).padStart(2,'0')}</span>
        {guessing&&<span className="guess-crosshair"><Crosshair/></span>}
        <div className="card-caption"><strong>{card.name}</strong><small>{card.animeTitle}</small></div></div>
      <div className="card-back"><Portrait key={card.id} card={card}/><X className="ruled-out-stamp" aria-hidden="true"/><strong>RULED OUT</strong><small>{card.name}</small></div>
    </motion.div>
    </button>
    {!guessing&&<button className={'cross-out-toggle '+(flipped?'restore-card':'')} disabled={disabled}
      aria-label={(flipped?'Restore ':'Rule out ')+card.name} aria-pressed={flipped}
      title={flipped?'Restore character':'Rule out character'} onClick={onFlip}>
      {flipped?<RotateCcw aria-hidden="true"/>:<X aria-hidden="true"/>}
    </button>}
  </div>;
}
export function SecretPeek({card}:{card?:Character}){
  const [peek,setPeek]=useState(false);
  useEffect(()=>{
    const hide=()=>setPeek(false);
    window.addEventListener('blur',hide);document.addEventListener('visibilitychange',hide);
    return()=>{window.removeEventListener('blur',hide);document.removeEventListener('visibilitychange',hide);};
  },[]);
  return <><button className="peek-button" aria-label="Press & Hold to Peek" disabled={!card} onContextMenu={e=>e.preventDefault()}
    onPointerDown={e=>{if(e.button===0){e.currentTarget.setPointerCapture(e.pointerId);setPeek(true);}}} onPointerUp={()=>setPeek(false)}
    onPointerCancel={()=>setPeek(false)} onLostPointerCapture={()=>setPeek(false)} onBlur={()=>setPeek(false)}
    onKeyDown={e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();setPeek(true);}}} onKeyUp={()=>setPeek(false)}>
      <ScanFace size={21}/><span>YOUR SECRET<small>Hold to peek</small></span><Eye size={14}/></button>
    {peek&&card&&<div className="peek-card" role="status"><Portrait card={card}/><div><small>YOUR SECRET CHARACTER</small><h3>{card.name}</h3><p>{card.animeTitle}</p></div></div>}</>;
}

