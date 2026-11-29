import {useEffect,useRef,useState,type ReactNode} from 'react';
import {motion} from 'framer-motion';
import {ArrowLeft,ArrowRight,Crosshair,Eye,Layers,MessageCircle,ShieldQuestion,Target,Trophy,Users,X} from 'lucide-react';
import {Portrait} from './Cards';
import type {Character,Room} from './types';
export function Dialog({title,close,children,drawer=false,dismissible=true}:{title:string;close:()=>void;children:ReactNode;drawer?:boolean;dismissible?:boolean}){
  const ref=useRef<HTMLDialogElement>(null);
  const backdropPress=useRef(false);
  useEffect(()=>{const el=ref.current!,previous=document.activeElement;el.showModal();return()=>{el.close();if(previous instanceof HTMLElement)previous.focus();};},[]);
  return <dialog ref={ref} className={drawer?'drawer':''} aria-label={title} onCancel={e=>{e.preventDefault();if(dismissible)close();}}
    onPointerDown={e=>{backdropPress.current=e.target===e.currentTarget;}}
    onClick={e=>{if(dismissible&&backdropPress.current&&e.target===e.currentTarget)close();backdropPress.current=false;}}>
    <div className="dialog-content"><div className="dialog-heading"><h2>{title}</h2>{dismissible&&<button className="icon" aria-label="Close dialog" onClick={close}><X/></button>}</div>{children}</div></dialog>;
}
const lessons=[
  {title:'One board. Secret identities.',text:'Everyone sees the same 24 characters. Hold your secret card to peek. In Battle Royale choose any living opponent. In Target Ring hunt only your assigned target.',icons:[Users,ShieldQuestion,Target],labels:['Your party','Your secret','Your target']},
  {title:'Ask. Deduce. Cross out.',text:'Tap × on characters that do not fit the clues. Tap the restore arrow or Undo Flip to bring them back. Cross-outs are private for each opponent and do not use your final guess. Hold a portrait to inspect it.',icons:[MessageCircle,Eye,Layers],labels:['Ask a question','Inspect a card','Narrow it down']},
  {title:'Make your final guess.',text:'You get one final guess for the entire game. A correct guess eliminates your target. A miss skips your next turn and uses your chance. Last player standing wins. If all survivors use their guesses, the match is a draw.',icons:[Crosshair,Target,Trophy],labels:['One chance','Eliminate','Win']}
];
export function Guide({close}:{close:()=>void}){
  const [slide,setSlide]=useState(0),data=lessons[slide];
  return <Dialog title="How to Play" close={close}><motion.div key={slide} initial={{opacity:0,x:10}} animate={{opacity:1,x:0}}>
    <div className="guide-art">{data.icons.map((Icon,i)=><div key={i}><Icon/><small>{data.labels[i]}</small></div>)}</div><h3>{data.title}</h3><p>{data.text}</p></motion.div>
    <div className="guide-nav"><span className="dots" aria-label={`Slide ${slide+1} of 3`}>{lessons.map((_,i)=><i key={i} className={i===slide?'active':''}/>)}</span>
      <button className="icon" aria-label="Previous slide" disabled={!slide} onClick={()=>setSlide(slide-1)}><ArrowLeft/></button>
      <button className="primary" onClick={()=>slide===2?close():setSlide(slide+1)}>{slide===2?'Let’s play':'Next'}<ArrowRight size={15}/></button></div></Dialog>;
}
export function Inspect({card,close}:{card:Character;close:()=>void}){
  return <Dialog title="Character file" close={close}><div className="inspect"><Portrait card={card}/><h3>{card.name}</h3><p>{card.animeTitle}</p></div></Dialog>;
}
export function History({room,target,close}:{room:Room;target?:string;close:()=>void}){
  const [all,setAll]=useState(false);
  const records=room.history.filter(q=>all||!target||q.targetId===target);
  return <Dialog title="Q&A History" close={close} drawer><button className="quiet" onClick={()=>setAll(!all)}>{all?'View current opponent':'View all opponents'}</button>
    {!records.length&&<p>No answered questions yet.</p>}{records.map((q,i)=><article className="qa-record" key={i}><small>{room.players.find(p=>p.id===q.targetId)?.name}</small><p>{q.text}</p><b className={'answer-'+q.answer?.toLowerCase()}>{q.answer}</b></article>)}</Dialog>;
}

