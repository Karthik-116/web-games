import {useEffect,useState} from 'react';
import {ArrowRight,Check,Copy,LoaderCircle,Plus,Search,Users,X} from 'lucide-react';
import type {Anime,Room,Send} from './types';
const presets=[
  ['shonen-legends','Shonen Legends','Naruto · One Piece · Bleach','01'],
  ['modern-hits','Modern Hits','Jujutsu Kaisen · Demon Slayer','02'],
  ['mind-games-seinen','Mind Games & Seinen','Death Note · Code Geass · Monster','03'],
  ['top-100-all-time','Top 100 All-Time','The most-loved characters on AniList','04'],
  ['romance-comedy','Romance & Comedy','Kaguya-sama · Horimiya · Frieren','05']
];
export default function Lobby({room,send,online}:{room:Room;send:Send;online:boolean}){
  const host=room.hostId===room.self.id,[copied,setCopied]=useState(false);
  const [custom,setCustom]=useState(Boolean(room.settings.roster.animeIds)),[term,setTerm]=useState(''),[results,setResults]=useState<Anime[]>([]);
  const [selected,setSelected]=useState<Anime[]>((room.settings.roster.animeIds??[]).map(id=>({id,title:'Anime #'+id})));
  const [loading,setLoading]=useState(false),[error,setError]=useState('');
  useEffect(()=>{
    if(term.trim().length<2){setResults([]);setLoading(false);return;}
    const controller=new AbortController();
    const timer=setTimeout(async()=>{
      setLoading(true);setError('');
      try{
        const response=await fetch('/api/anime/search?search='+encodeURIComponent(term.trim()),{signal:controller.signal});
        const data=await response.json();if(!response.ok)throw Error(data.error);
        setResults(data);
      }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'Search failed.');}
      finally{if(!controller.signal.aborted)setLoading(false);}
    },300);
    return()=>{clearTimeout(timer);controller.abort();};
  },[term]);
  useEffect(()=>{const id=setTimeout(()=>setCopied(false),2000);return()=>clearTimeout(id);},[copied]);
  function settings(fields:Record<string,unknown>){send('settings',{...room.settings,...fields});}
  function updateShows(shows:Anime[]){setSelected(shows);if(shows.length>=2)settings({roster:{animeIds:shows.map(s=>s.id)}});}
  return <section className="lobby-page scroll-region"><div className="lobby-heading"><div><div className="eyebrow">GATHER YOUR PARTY</div><h1>The lobby<span>.</span></h1><p>Pick your anime. Find their secret.</p></div>
    <button className="room-ticket" aria-label="Copy room code" onClick={async()=>{
      try{await navigator.clipboard.writeText(room.code);setCopied(true);}catch{setError('Copy unavailable. Share the room code shown here.');}
    }}><small>ROOM CODE</small><b>{room.code}</b>{copied?<Check/>:<Copy/>}</button></div>
    <div className="lobby-layout"><div><div className="section-line"><h2>Build your board</h2><span>24 CHARACTERS</span></div>
      <fieldset disabled={!host||room.loading||!online}><div className="segmented"><button aria-pressed={!custom} onClick={()=>{setCustom(false);settings({roster:{preset:'shonen-legends'}});}}>Curated presets</button>
        <button aria-pressed={custom} onClick={()=>setCustom(true)}>Custom shows</button></div>
      {!custom?<div className="preset-list">{presets.map(([id,name,description,num])=><button key={id} className={'preset '+(room.settings.roster.preset===id?'selected':'')} onClick={()=>settings({roster:{preset:id}})}>
        <span className="preset-index">{num}</span><span><b>{name}</b><small>{description}</small></span>{room.settings.roster.preset===id?<Check/>:<Plus/>}</button>)}</div>
      :<div className="show-picker"><label className="search-field"><Search/><input placeholder="Search anime you’ve watched…" value={term} maxLength={80} onChange={e=>setTerm(e.target.value)}/>{loading&&<LoaderCircle className="spin"/>}</label>
        <small>Choose 2–6 shows · {selected.length} selected</small><div className="chosen-shows">{selected.map(show=><button key={show.id} onClick={()=>updateShows(selected.filter(s=>s.id!==show.id))}>{show.title}<X size={13}/></button>)}</div>
        <div className="search-results">{results.map(show=><button key={show.id} disabled={selected.some(s=>s.id===show.id)||selected.length>=6} onClick={()=>updateShows([...selected,show])}>
          {show.image&&<img src={show.image} alt=""/>}<span>{show.title}</span><Plus size={15}/></button>)}</div>{!loading&&term.length>=2&&!results.length&&!error&&<p>No anime found.</p>}</div>}
      <div className="section-line"><h2>How you’ll play</h2></div><div className="settings-grid"><label>Player mode<select value={room.settings.mode} onChange={e=>settings({mode:e.target.value})}><option value="BATTLE_ROYALE">Battle Royale</option><option value="TARGET_RING">Target Ring</option></select></label>
        <label>Pacing<select value={room.settings.pacing} onChange={e=>settings({pacing:e.target.value})}><option value="TEXT">Text Q&A</option><option value="VOICE">Voice / In-Room</option></select></label></div></fieldset>
        {room.players.length===2&&<p className="muted small">Two players enter Classic Duel automatically.</p>}{error&&<p className="error" role="alert">{error}</p>}
      </div><aside><div className="section-line"><h2><Users size={17}/>Your party</h2><span>{room.players.length}/8</span></div>
        {room.players.map(p=><div className="player-row" key={p.id}><span className="avatar">{p.name.slice(0,2).toUpperCase()}</span><b>{p.name}</b>{p.id===room.self.id&&<small>YOU</small>}{p.id===room.hostId&&<small>HOST</small>}<i className={p.connected?'connected':'disconnected'} aria-label={p.connected?'Connected':'Disconnected'}/></div>)}
        <p className="small muted">Share the room code with your friends. Everyone gets the same board and a different secret.</p></aside></div>
    <div className="lobby-start"><span>{host?'Your board is ready when your party is.':'Waiting for the host to start.'}</span>{host&&<button className="primary" disabled={!online||room.loading||room.players.length<2||(custom&&selected.length<2)} onClick={()=>send('start')}>
      {room.loading?<><LoaderCircle className="spin"/>Building board…</>:<>Start game<ArrowRight size={17}/></>}</button>}</div>
  </section>;
}

