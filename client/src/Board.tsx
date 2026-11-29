import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Crosshair, Diamond, Layers3, Navigation2, Shield, Square } from 'lucide-react';
import MapViewport from './MapViewport';
import map from '../../map.json';
import type { Match } from './game';

const palette: Record<string,string> = { NORTH:'#3B82F6', WEST:'#F59E0B', EAST:'#10B981', SOUTH:'#F43F5E' };
const byId = Object.fromEntries(map.nodes.map(n => [n.id,n]));
const districts = [['NORTH',500,46],['WEST',175,570],['EAST',800,570],['SOUTH',500,1050]] as const;
const river = 'M-450 950 C-110 720 110 825 218 665 S400 504 465 445 S620 352 715 345 S943 310 1180 80';
function CityBlocks() {
  return <g aria-hidden="true" pointerEvents="none">
    <defs><pattern id="blocks" width="142" height="118" patternUnits="userSpaceOnUse" patternTransform="rotate(-17 500 700)">
      <g fill="#151c27" stroke="#1e2734" strokeWidth="1.3"><path d="M5 5h61v31H5z M73 5h62v31H73z M6 44h30v60H6z M44 45h48v21H44z M45 74h46v30H45z M100 44h35v60h-35z"/></g>
    </pattern></defs>
    <rect x="-4000" y="-4000" width="9000" height="9400" fill="url(#blocks)"/>
    <path d={river} fill="none" stroke="#22303b" strokeWidth="55"/><path d={river} fill="none" stroke="#101b25" strokeWidth="49"/>
    {districts.map(([name,x,y]) => <text key={name} x={x} y={y} className="district" textAnchor="middle">{name}</text>)}
  </g>;
}

function Token({node,kind,offset=0}: {node:string;kind:'self'|'cop'|'thief';offset?:number}) {
  const n = byId[node], reduced = useReducedMotion();
  const x = n.x + offset, y = n.y - 37;
  return <motion.g aria-label={kind+' at '+node} initial={false} animate={{x,y}} transition={{duration:reduced ? 0 : 0.48,ease:'easeInOut'}} pointerEvents="none">
    <rect x="-17" y="-15" width="34" height="26" rx="5" fill={kind === 'thief' ? '#E5484D' : kind === 'self' ? '#E5B85B' : '#38BDF8'}/>
    <text textAnchor="middle" y="4" fill="#0B0E14" fontSize="19" fontWeight="800">{kind === 'self' ? 'Y' : kind === 'cop' ? 'C' : 'T'}</text>
  </motion.g>;
}

// The server sends anonymous cop locations. Match adjacent endpoints for animation
// without attaching a roster identity to any public marker.
function CopTokens({positions}: {positions:string[]}) {
  const previous = useRef<string[]>([]);
  const signature = positions.join(',');
  const arranged = useMemo(() => {
    const before = previous.current;
    if (before.length !== positions.length) return positions;
    const owner = positions.map(() => -1);
    const candidates = before.map(from => positions.map((to,i) => ({to,i})).filter(({to}) =>
      to === from || map.edges.some(([a,b]) => (a===from && b===to) || (b===from && a===to)))
      .sort((a,b) => Number(b.to===from)-Number(a.to===from)));
    function assign(token:number,visited:Set<number>):boolean {
      for (const {i} of candidates[token]) {
        if (visited.has(i)) continue;
        visited.add(i);
        if (owner[i] === -1 || assign(owner[i],visited)) { owner[i]=token; return true; }
      }
      return false;
    }
    if (!before.every((_,token) => assign(token,new Set()))) return positions;
    const next = [...before];
    owner.forEach((token,i) => {next[token]=positions[i];});
    return next;
  },[signature]);
  useLayoutEffect(() => { previous.current=arranged; },[arranged]);
  return arranged.map((id,i) => <Token key={i} node={id} kind="cop" offset={Math.min(25,arranged.slice(0,i).filter(n=>n===id).length*8)}/>);
}

export default function Board({game,selected,select,disabled=false}: {game?:Match;selected:string;select:(id:string)=>void;disabled?:boolean}) {
  const [legend,setLegend] = useState(false);
  const [inspect,setInspect] = useState('');
  const choices = game?.self.choices ?? [];
  const paths = game?.reveal?.filter(p => p.role === 'THIEF') ?? [];
  const own = game?.self.node;
  const others = [...(game?.copNodes ?? [])];
  if (own && game && ['HONEST_COP','CROOKED_COP'].includes(game.self.role)) {
    const index = others.indexOf(own);
    if (index >= 0) others.splice(index,1);
  }
  const preview = !game;
  const reduced = useReducedMotion();
  return <section className="map-panel" aria-label="City map">
    <MapViewport>
      <CityBlocks/>
      <g strokeLinecap="round">{map.edges.map(([a,b]) => <line key={a+b} x1={byId[a].x} y1={byId[a].y} x2={byId[b].x} y2={byId[b].y} stroke="#526073" strokeWidth="4"/>)}</g>
      {paths.map(p => <motion.polyline key={p.id} points={p.path.map(id => byId[id].x+','+byId[id].y).join(' ')} fill="none" stroke="var(--danger)"
        strokeWidth="6" strokeDasharray="14 7" initial={{pathLength:0}} animate={{pathLength:1}} transition={{duration:reduced ? 0 : 1.1}}/>)}
      {map.nodes.map(n => {
        const available = !disabled && !game?.paused && !game?.self.locked && choices.includes(n.id);
        const marked = n.id === (preview ? inspect : selected);
        const count = game?.copNodes.filter(id => id === n.id).length ?? 0;
        return <g key={n.id} className="junction" data-node={n.id} role={available || preview ? 'button' : undefined} tabIndex={available || preview ? 0 : undefined}
          aria-label={[n.id,n.district,n.precinct && 'precinct',available && 'valid move'].filter(Boolean).join(' ')}
          onClick={() => { if (available) select(n.id); else if (preview) setInspect(n.id); }}
          onKeyDown={e => { if (['Enter',' '].includes(e.key) && (available || preview)) { e.preventDefault(); if (available) select(n.id); else setInspect(n.id); } }}>
          <circle cx={n.x} cy={n.y} r="49" fill="transparent"/>
          {available && <circle className="target-ring" cx={n.x} cy={n.y} r="36"/>}
          {marked && <circle cx={n.x} cy={n.y} r="38" stroke="var(--gold)" strokeWidth="4" fill="none"/>}
          {n.precinct ? <rect x={n.x-30} y={n.y-25} width="60" height="50" rx="5" fill="#172330" stroke={palette[n.district]} strokeWidth="3.5"/>
            : <circle cx={n.x} cy={n.y} r="28" fill="#131822" stroke={palette[n.district]} strokeWidth="3.5"/>}
          <text x={n.x} y={n.y+9} textAnchor="middle" className="node-id">{n.id}</text>
          {game?.pieces?.includes(n.id) && <path aria-label="Piece" d={`M${n.x+29} ${n.y-26}l9 12 -9 12 -9 -12z`} fill="var(--gold)"/>}
          {count>1 && !game?.reveal && <text className="cop-count" x={n.x+26} y={n.y+33}>{'C×'+count}</text>}
        </g>;
      })}
      {game?.reveal ? game.reveal.filter(p => p.node).map((p,i) =>
        <Token key={p.id} node={p.node!} kind={p.role==='THIEF' ? 'thief' : 'cop'} offset={(game.reveal!.slice(0,i).filter(o => o.node === p.node).length)*16}/>)
        : <><CopTokens positions={others}/>{own && <Token key="own" node={own} kind="self" offset={others.includes(own)?-18:0}/>}{game?.thiefNodes?.filter(id => id!==own).map((id,i) => <Token key={i} node={id} kind="thief"/>)}</>}
    </MapViewport>
    <div className="map-title"><span className="map-kicker"><span className="short-line"/> OPERATIONS MAP</span><h2>City grid<span>.</span></h2>
      <span className="map-meta">{preview && inspect ? inspect+' / '+byId[inspect].district : '32 NODES / 04 DISTRICTS'}</span></div>
    <div className="compass" aria-label="North"><span>N</span><Navigation2 size={18}/></div>
    <button className="legend-toggle" onClick={() => setLegend(!legend)} aria-expanded={legend}><Layers3 size={15}/> Map key</button>
    {legend && <div className="map-key"><span><Square/> Precinct</span><span><Crosshair/> Valid move</span><span><Shield/> C = cop · Y = you</span><span><Diamond/> Piece · T = thief</span></div>}
  </section>;
}
