import {ArrowRight,Crosshair,Flame,LoaderCircle,LogOut,Timer,Trophy} from 'lucide-react';
import {Portrait} from './Cards';
import type {Room,Send} from './types';
export default function PostGame({room:r,send,online,onLeave}:{room:Room;send:Send;online:boolean;onLeave:()=>void}){
  const name=(id:string|null|undefined)=>r.players.find(p=>p.id===id)?.name??'No award yet';
  const winner=r.players.find(p=>p.id===r.winnerId),streak=r.awards?.streaks.find(s=>s.id===r.winnerId)?.count??1;
  return <section className="postgame scroll-region"><div className="winner-banner"><Trophy/><span className="eyebrow">CASE CLOSED</span><h1>{r.draw?'It’s a draw.':<>{winner?.name??r.winnerName}<span> wins.</span></>}</h1><p>{r.draw?'Every remaining player has used their final guess.':'The last identity standing.'}</p></div>
    <div className="awards"><article><Crosshair/><small>SHARPEST DETECTIVE</small><b>{name(r.awards?.sharpest)}</b></article>
      <article><Timer/><small>FASTEST SNIPE</small><b>{name(r.awards?.fastest)}</b></article><article><Flame/><small>WIN STREAK</small><b>{r.draw?'No winner':<>{streak} {streak===1?'win':'wins'} · {winner?.name??r.winnerName}</>}</b></article></div>
    <div className="section-line"><h2>The identities revealed</h2></div><div className="revealed-grid">{r.players.map(p=>{
      const card=r.board.find(c=>c.id===p.secretCharacterId);return card&&<article key={p.id}><Portrait card={card}/><div><small>{p.name}</small><h3>{card.name}</h3><span>{p.id===r.winnerId?'WINNER':p.alive?'SURVIVED':'ELIMINATED'}</span></div></article>;
    })}</div><div className="rematch">{r.hostId===r.self.id?<button className="primary" disabled={!online||r.loading} onClick={()=>send('rematch')}>{r.loading?<LoaderCircle className="spin"/>:<ArrowRight/>}New Board (Same Anime)</button>:<p>Waiting for the host to start a rematch.</p>}
      <button className="quiet" disabled={!online} onClick={onLeave}><LogOut size={16}/>Leave Room</button></div>
  </section>;
}

