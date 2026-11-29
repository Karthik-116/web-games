import {useEffect,useRef,useState} from 'react';
import {ArrowRight,Check,Crosshair,History as HistoryIcon,LockKeyhole,MessageCircle,Mic,RotateCcw,Target,X} from 'lucide-react';
import {CharacterCard,Portrait,SecretPeek} from './Cards';
import {Dialog,History,Inspect} from './Dialogs';
import type {Character,Room,Send} from './types';
type Sound=(kind:'flip'|'turn'|'showdown'|'eliminate')=>void;
interface Props {room:Room;online:boolean;send:Send;sync:(target:string,cards:number[])=>Promise<boolean>;play:Sound}
export default function Match({room:r,online,send,sync,play}:Props){
  const [opponent,setOpponent]=useState(''),[inspect,setInspect]=useState<Character>(),[history,setHistory]=useState(false);
  const [ask,setAsk]=useState(false),[guessing,setGuessing]=useState(false),[guess,setGuess]=useState<Character>(),[busy,setBusy]=useState(false);
  const undo=useRef<Record<string,number[][]>>({});
  const me=r.players.find(p=>p.id===r.self.id)!,opponents=r.players.filter(p=>p.alive&&p.id!==me.id);
  const target=r.currentTargetId??(opponents.some(p=>p.id===opponent)?opponent:opponents[0]?.id);
  const targetPlayer=r.players.find(p=>p.id===target),flips=r.self.flips[target]??[],myTurn=r.turnId===me.id&&r.phase==='ACTIVE_TURN';
  const mine=r.board.find(c=>c.id===r.self.secretCharacterId),canFlip=online&&me.alive&&!!target&&!busy;
  useEffect(()=>{setAsk(false);setGuessing(false);setGuess(undefined);},[r.version,target]);
  async function flip(card:Character){
    if(!canFlip)return;
    const next=flips.includes(card.id)?flips.filter(id=>id!==card.id):[...flips,card.id];
    setBusy(true);
    try{if(await sync(target,next)){(undo.current[target]??=[]).push([...flips]);play('flip');}}finally{setBusy(false);}
  }
  async function undoFlip(){
    const stack=undo.current[target];if(!stack?.length||!canFlip)return;
    setBusy(true);try{if(await sync(target,stack[stack.length-1])){stack.pop();play('flip');}}finally{setBusy(false);}
  }
  return <>
    <section className="playfield"><div className="board-toolbar"><div className="opponent-tabs" aria-label="Opponent boards">
      {r.mode==='TARGET_RING'?<span className="target-badge"><Target size={14}/>YOUR TARGET<b>{targetPlayer?.name??'Spectating'}</b></span>
        :opponents.map(p=><button key={p.id} className={p.id===target?'active':''} aria-pressed={p.id===target} onClick={()=>setOpponent(p.id)}><span className="mini-avatar">{p.name.slice(0,1).toUpperCase()}</span>{p.name}<i className={p.connected?'connected':'disconnected'}/></button>)}
      </div><span className="remaining"><b>{24-flips.length}</b>/24<span>REMAINING</span></span></div>
      <div className="board-caption"><span>{guessing?<><Crosshair size={13}/>SELECT YOUR FINAL GUESS</>:<><span className="tiny-line"/>THE CHARACTER ARCHIVE</>}</span><small>{guessing?'Tap a portrait to lock in':'× to rule out · Hold to inspect'}</small></div>
      <div className={'character-grid '+(guessing?'guess-mode':'')} aria-label="24-character board">{r.board.map((card,i)=><CharacterCard key={card.id} card={card} index={i} flipped={flips.includes(card.id)} guessing={guessing}
        disabled={!canFlip} onFlip={()=>void flip(card)} onInspect={()=>setInspect(card)} onGuess={()=>setGuess(card)}/>)}</div>
    </section>
    <footer className="action-dock"><div className="dock-row"><SecretPeek card={mine}/><div className="turn-copy"><b>{r.phase==='CHARACTER_REVEAL'?'Meet your secret identity':!me.alive?'You’re out · watch the hunt':myTurn?(guessing?'Make it count.':'Your move.'):r.phase==='AWAITING_ANSWER'?'Waiting for an answer…':'The hunt is on.'}</b>
      <small>{r.self.alert??(r.phase==='CHARACTER_REVEAL'?'Hold to peek, then tap Ready.':me.alive?(r.settings.pacing==='VOICE'?'Talk it through. Flip your board.':'Ask a yes/no question. Rule them out.'):'The remaining players continue.')}</small></div>
      <div className="dock-utilities"><button className="icon" aria-label="Undo Flip" disabled={!canFlip||!undo.current[target]?.length} onClick={()=>void undoFlip()}><RotateCcw/></button><button className="icon" aria-label="Q&A Log" onClick={()=>setHistory(true)}><HistoryIcon/></button></div></div>
      <div className="context-actions">
        {r.phase==='CHARACTER_REVEAL'?<button className="primary" disabled={!online||r.self.ready} onClick={()=>send('ready')}>{r.self.ready?'Ready ✓':'Ready to play'}<Check size={15}/></button>
        :myTurn?<>{guessing?<button className="quiet" onClick={()=>setGuessing(false)}><X size={14}/>Cancel guess</button>:<>
          {r.settings.pacing==='TEXT'&&!r.question&&<button className="primary" onClick={()=>setAsk(true)} disabled={!online}><MessageCircle size={15}/>Ask Question</button>}
          <button className="quiet" disabled={!online} onClick={()=>send('end_turn')}>{r.settings.pacing==='VOICE'&&<Mic size={14}/>}End Turn<ArrowRight size={15}/></button></>}
          {!guessing&&<button className="danger" disabled={!online||r.self.guessUsed} onClick={()=>setGuessing(true)}><Crosshair size={15}/>{r.self.guessUsed?'Guess Used':'Final Guess'}</button>}</>
        :<span className="waiting"><LockKeyhole size={14}/>{r.phase==='AWAITING_ANSWER'?'Question in progress':r.self.skip?'Your next turn is locked out':'Waiting for the active player'}</span>}
      </div>
    </footer>
    {inspect&&<Inspect card={inspect} close={()=>setInspect(undefined)}/>}
    {history&&<History room={r} target={target} close={()=>setHistory(false)}/>}
    {ask&&<Dialog title={'Ask '+targetPlayer?.name} close={()=>setAsk(false)}><p>Ask one yes/no question about their secret character.</p><form onSubmit={e=>{
      e.preventDefault();send('ask',{targetId:target,text:new FormData(e.currentTarget).get('question')});setAsk(false);
    }}><label>Your question<textarea name="question" required maxLength={240} placeholder="Does your character have dark hair?" autoFocus/></label><button className="primary" disabled={!online}>Send question<ArrowRight size={15}/></button></form></Dialog>}
    {r.phase==='AWAITING_ANSWER'&&r.question?.canAnswer&&<Dialog title="Your answer" dismissible={false} close={()=>{}}><span className="eyebrow">ABOUT YOUR SECRET CHARACTER</span><h3 className="asked-question">{r.question.text}</h3>
      <div className="answer-secret"><SecretPeek card={mine}/></div>
      <div className="answer-buttons">{['YES','NO','UNSURE'].map(answer=><button className={'answer-'+answer.toLowerCase()} key={answer} disabled={!online} onClick={()=>send('answer',{answer})}>{answer}</button>)}</div></Dialog>}
    {guess&&<Dialog title="Lock in your guess?" close={()=>setGuess(undefined)}><div className="guess-preview"><Portrait card={guess}/><div><h3>{guess.name}</h3><p>for {targetPlayer?.name}</p></div></div><p>This is your only final guess for this game. A miss also skips your next turn.</p>
      <button className="danger" disabled={!online||r.self.guessUsed} onClick={()=>{send('guess',{targetId:target,characterId:guess.id});setGuess(undefined);}}><Crosshair size={16}/>Lock In Final Guess</button></Dialog>}
  </>;
}

