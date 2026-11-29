import { useEffect, useRef, useState, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, ArrowRight, Crosshair, Diamond, Fingerprint, Footprints, Radio, ScanFace, Shield, X } from 'lucide-react';

export function Dialog({title,close,children}: {title:string;close:()=>void;children:ReactNode}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el=ref.current!, previous=document.activeElement;
    el.showModal();
    return () => { el.close(); if (previous instanceof HTMLElement) previous.focus(); };
  },[]);
  return <dialog ref={ref} aria-label={title} onCancel={e=>{e.preventDefault();close();}}
    onClick={e=>{if(e.target===e.currentTarget)close();}}>
    <div className="dialog-body"><div className="dialog-heading"><h2>{title}</h2><button className="icon" aria-label="Close dialog" onClick={close}><X/></button></div>{children}</div>
  </dialog>;
}

const slides = [
  {title:'Keep your role secret',text:'Hold your card to learn your role. Honest Cops hunt the Thieves. Crooked Cops look like officers and secretly help the Thieves.',icons:[Shield,Fingerprint,ScanFace],labels:['Honest Cop','Crooked Cop','Thief']},
  {title:'Follow the city grid',text:'Thieves move one edge and collect hidden pieces. Cops move one edge or stay, then investigate within one hop or arrest on their own node.',icons:[Footprints,Diamond,Crosshair],labels:['Move','Collect','Investigate']},
  {title:'Close the case',text:'Honest Cops win by catching every Thief. Thieves and Crooked Cops win by collecting enough pieces or surviving the final round. A failed arrest costs the next round’s arrest.',icons:[Shield,Crosshair,Radio],labels:['Coordinate','Arrest','Report']}
];
export function Guide({close}:{close:()=>void}) {
  const [index,setIndex]=useState(0), slide=slides[index];
  return <Dialog title="How to Play" close={close}>
    <motion.div key={index} initial={{opacity:0,x:8}} animate={{opacity:1,x:0}} className="guide-slide">
      <div className={'guide-art step-'+index}>{slide.icons.map((Icon,i)=><div key={i}><div className="guide-symbol"><Icon/></div><small>{slide.labels[i]}</small></div>)}</div>
      <h3>{slide.title}</h3><p>{slide.text}</p></motion.div>
    <div className="guide-nav"><div className="step-dots" aria-label={`Slide ${index+1} of 3`}>{slides.map((_,i)=><i className={i===index?'active':''} key={i}/>)}</div>
      <button className="icon" aria-label="Previous slide" onClick={()=>setIndex(index-1)} disabled={!index}><ArrowLeft/></button>
      <button className="primary" onClick={()=>index<2?setIndex(index+1):close()}>{index===2?'Got it':'Next'}<ArrowRight size={16}/></button></div>
  </Dialog>;
}
export function HealthScreen({failed,retry}:{failed:boolean;retry:()=>void}) {
  return <div className="health-screen" role="status"><div className="radar"><i/><Radio/></div>
    <h2>{failed?'HQ is unreachable':'Waking up HQ servers...'}</h2>
    {failed && <button className="primary" onClick={retry}>Retry connection</button>}</div>;
}

