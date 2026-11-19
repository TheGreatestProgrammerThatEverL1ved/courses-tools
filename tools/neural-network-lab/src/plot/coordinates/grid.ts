import type { PlotViewport } from '../sampling/contract.ts';
import { coordinateSettings, displayViewport, axisInverse } from './transform.ts';
/** At most 200 ticks per axis, independent of authored step or zoom. */
export function axisTicks(min:number,max:number,pixels:number,step:number|null,log:boolean) {
  const ideal=(max-min)/Math.max(1,pixels/80),power=10**Math.floor(Math.log10(ideal));
  const automatic=[1,2,5,10].map(n=>n*power).find(n=>n>=ideal)??ideal;
  const spacing=step??(log?Math.max(1,Math.ceil(ideal)):automatic);
  if(!(spacing>0)||!Number.isFinite(spacing)||!Number.isFinite((max-min)/spacing)||(max-min)/spacing>200)return [];
  const start=Math.ceil(min/spacing),end=Math.floor(max/spacing),ticks=[];
  for(let i=start;i<=end&&ticks.length<200;i++){
    const value=i*spacing;if(!Number.isFinite(value))break;
    ticks.push({position:(value-min)/(max-min),value:axisInverse(value,log?'log':'linear')});
    if(i+1===i)break;
  }
  return ticks;
}
export function planeGrid(v:PlotViewport) {
  const s=coordinateSettings(v),d=displayViewport(v);
  return {x:axisTicks(d.xMin,d.xMax,v.width,s.x.step,s.x.scale==='log'),
    y:axisTicks(d.yMin,d.yMax,v.height,s.y.step,s.y.scale==='log'),
    origin:{x:-d.xMin/(d.xMax-d.xMin)*v.width,y:d.yMax/(d.yMax-d.yMin)*v.height}};
}
