import {motion} from 'framer-motion';
import {Crosshair,ShieldQuestion} from 'lucide-react';
import {Portrait} from './Cards';
import type {Room,Result} from './types';
export default function Showdown({room,result,dismiss}:{room:Room;result?:Result;dismiss:()=>void}){
  const guessed=room.board.find(c=>c.id===(result?.characterId??room.showdown?.characterId));
  if(!guessed)return null;
  return <motion.div className={'showdown '+(result?.correct?'hit':'')} role="status" aria-label="Final Guess Showdown" initial={{opacity:0}} animate={{opacity:1}}>
    <div className="showdown-top"><Crosshair size={18}/>FINAL GUESS</div><div className="vs-panels">
      <motion.div className="vs-panel" initial={{x:'-100%'}} animate={{x:0}} transition={{duration:.45}}><Portrait card={guessed}/><div><small>THE GUESS</small><h2>{guessed.name}</h2></div></motion.div>
      <motion.strong className="vs" initial={{scale:3,opacity:0}} animate={{scale:1,opacity:1}} transition={{delay:.5,duration:.25}}>VS</motion.strong>
      <motion.div className="vs-panel mystery" initial={{x:'100%'}} animate={{x:0}} transition={{duration:.45}}>
        {result?.correct?<Portrait card={guessed}/>:<div className="secret-silhouette"><ShieldQuestion/><span>?</span></div>}
        <div><small>THE SECRET</small><h2>{result?.correct?guessed.name:'Identity concealed'}</h2></div></motion.div>
    </div><motion.div key={result?'resolved':'pending'} className="showdown-verdict" initial={{y:14,opacity:0}} animate={{y:0,opacity:1}} transition={{delay:result?0:2.8}}>
      {result?(result.correct?'CORRECT GUESS!':'WRONG GUESS'):'THE MOMENT OF TRUTH.'}<small>{result?(result.correct?'The target is eliminated.':'The target’s identity stays hidden.'):'Checking the archives…'}</small></motion.div>
    {result&&<div className="result-continue"><button className="primary" onClick={dismiss}>Continue</button></div>}
  </motion.div>;
}

