import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { Maximize, Minus, Plus } from 'lucide-react';

type Point = { x: number; y: number };
type Camera = Point & { scale: number };
const home = { x: 0, y: 0, scale: 1 };
const center = { x: 500, y: 700 };
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo,n));
const mid = (a: Point,b: Point) => ({ x: (a.x+b.x)/2, y: (a.y+b.y)/2 });
const distance = (a: Point,b: Point) => Math.hypot(a.x-b.x,a.y-b.y);

export default function MapViewport({children}: {children: ReactNode}) {
  const svg = useRef<SVGSVGElement>(null);
  const camera = useRef<Camera>(home), [frame, setFrame] = useState(home);
  const points = useRef(new Map<number,Point>()), dragged = useRef(false);
  const first = useRef<Point>(center), raf = useRef(0);
  function update(c: Camera) {
    camera.current = { scale: c.scale, x: clamp(c.x,1000*(1-c.scale)-250,250), y: clamp(c.y,1400*(1-c.scale)-300,300) };
    if (!raf.current) raf.current = requestAnimationFrame(() => { raf.current = 0; setFrame(camera.current); });
  }
  function zoom(factor: number, from: Point, to = from) {
    const c = camera.current, scale = clamp(c.scale*factor,1,4);
    update({ scale, x: to.x-(from.x-c.x)*scale/c.scale, y: to.y-(from.y-c.y)*scale/c.scale });
  }
  function point(x: number,y: number) {
    return new DOMPoint(x,y).matrixTransform(svg.current!.getScreenCTM()!.inverse());
  }
  useEffect(() => {
    const el = svg.current!;
    const wheel = (e: WheelEvent) => { e.preventDefault(); zoom(Math.exp(-e.deltaY*0.002),point(e.clientX,e.clientY)); };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => { el.removeEventListener('wheel',wheel); cancelAnimationFrame(raf.current); };
  }, []);
  function down(e: PointerEvent<SVGSVGElement>) {
    if (e.button !== 0) return;
    if (!points.current.size) { dragged.current = false; first.current = { x:e.clientX,y:e.clientY }; }
    else dragged.current = true;
    points.current.set(e.pointerId,point(e.clientX,e.clientY));
    (e.target as Element).setPointerCapture(e.pointerId);
  }
  function move(e: PointerEvent<SVGSVGElement>) {
    const tracked = points.current;
    if (!tracked.has(e.pointerId)) return;
    if (!dragged.current && distance(first.current,{x:e.clientX,y:e.clientY}) < 5) return;
    dragged.current = true;
    const before = [...tracked.values()];
    tracked.set(e.pointerId,point(e.clientX,e.clientY));
    const after = [...tracked.values()];
    if (after.length === 1) zoom(1,before[0],after[0]);
    if (after.length === 2) zoom(distance(...after as [Point,Point])/Math.max(1,distance(...before as [Point,Point])),mid(before[0],before[1]),mid(after[0],after[1]));
  }
  const up = (e: PointerEvent<SVGSVGElement>) => { points.current.delete(e.pointerId); };
  return <>
    <svg ref={svg} className="city-svg" viewBox="0 0 1000 1400" role="group" aria-label="Interactive city map"
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onLostPointerCapture={up} onPointerCancel={up}
      onClickCapture={e => { if (dragged.current && e.detail) { e.preventDefault(); e.stopPropagation(); } }}>
      <g data-camera="" transform={`translate(${frame.x} ${frame.y}) scale(${frame.scale})`}>{children}</g>
    </svg>
    <div className="map-tools"><button aria-label="Zoom in" disabled={frame.scale >= 4} onClick={() => zoom(1.3,center)}><Plus/></button>
      <button aria-label="Zoom out" disabled={frame.scale <= 1} onClick={() => zoom(1/1.3,center)}><Minus/></button>
      <button aria-label="Fit city map" onClick={() => update(home)}><Maximize/></button></div>
  </>;
}
