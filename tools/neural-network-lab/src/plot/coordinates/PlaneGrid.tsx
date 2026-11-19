import type { PlotViewport } from '../sampling/contract.ts';
import { planeGrid } from './grid.ts';
import { coordinateSettings } from './transform.ts';
const text=(n:number)=>Number(n.toPrecision(6)).toString();
export function PlaneGrid({viewport:v}:{viewport?:PlotViewport}) {
  if(!v?.coordinates)return null;
  const s=coordinateSettings(v),{x,y,origin:o}=planeGrid(v),w=v.width,h=v.height;
  const xAxis=o.y,yAxis=o.x;
  const radius=Math.max(Math.hypot(o.x,o.y),Math.hypot(w-o.x,h-o.y));
  const unit=w/(v.xMax-v.xMin),radialStep=(s.x.step??(x.length>1?x[1].value-x[0].value:1))*unit;
  const rings=s.grid==='polar'&&radialStep>0&&radius/radialStep<=200?Array.from({length:Math.floor(radius/radialStep)},(_,i)=>(i+1)*radialStep):[];
  return <svg className="plane-grid" width={w} height={h} aria-hidden="true">
    <g className="plane-grid-lines">
      {s.grid==='cartesian'&&<>{x.map(t=><line key={`x${t.position}`} x1={t.position*w} x2={t.position*w} y1={0} y2={h}/>)}{y.map(t=><line key={`y${t.position}`} y1={(1-t.position)*h} y2={(1-t.position)*h} x1={0} x2={w}/>)}</>}
      {rings.map(r=><circle key={r} cx={o.x} cy={o.y} r={r}/>)}
      {s.grid==='polar'&&Array.from({length:12},(_,i)=>{const a=i*Math.PI/6;return <line key={i} x1={o.x} y1={o.y} x2={o.x+radius*Math.cos(a)} y2={o.y+radius*Math.sin(a)}/>;})}
    </g>
    <g className="plane-axes">
      {s.x.visible&&xAxis>=0&&xAxis<=h&&<><line x1={0} x2={w} y1={xAxis} y2={xAxis}/>{x.map(t=><text key={t.position} x={Math.max(3,Math.min(w-3,t.position*w+3))} textAnchor={t.position>.95?'end':'start'} y={Math.min(h-3,xAxis+15)}>{text(t.value)}</text>)}<text x={w-8} y={xAxis-7} textAnchor="end">{s.x.label||'x'}</text></>}
      {s.y.visible&&yAxis>=0&&yAxis<=w&&<><line x1={yAxis} x2={yAxis} y1={0} y2={h}/>{y.map(t=><text key={t.position} x={Math.min(w-30,yAxis+5)} y={Math.max(12,(1-t.position)*h-4)}>{text(t.value)}</text>)}<text x={yAxis+7} y={14}>{s.y.label||'y'}</text></>}
    </g>
  </svg>;
}
