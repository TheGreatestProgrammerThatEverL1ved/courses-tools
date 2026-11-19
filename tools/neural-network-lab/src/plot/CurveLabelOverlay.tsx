import { useMemo } from 'react';
import type { PlotDisplay } from './session.ts';
import { curveLabelScreenPosition } from './curve-label-position.ts';

function SingleCurveLabel({ display }: { display: PlotDisplay }) {
  const { viewport: v, curveLabel: label, visible, phase } = display;
  const preview = phase === 'waiting' && display.preview?.kind === 'curve' ? display.preview : undefined;
  const curve = display.curve ?? preview;
  // Label-only updates reuse this placement and the accepted geometry references.
  const anchor = useMemo(() => curve && v ? curveLabelScreenPosition(curve.segments, v) : undefined, [curve, v]);
  if (!visible || display.curveVisible===false || !label.visible || !label.text || !anchor || !v
    || (phase !== 'ready' && phase !== 'partial' && !preview)) return null;
  const [sx, sy] = anchor, gap = 8;
  const right = sx > v.width / 2, above = sy > v.height / 2;
  return <span className="plot-curve-label" style={{
    ...(right ? { right: v.width - sx + gap } : { left: sx + gap }),
    ...(above ? { bottom: v.height - sy + gap } : { top: sy + gap }),
    maxWidth: Math.max(1, (right ? sx : v.width - sx) - gap - 4),
    maxHeight: Math.max(1, (above ? sy : v.height - sy) - gap - 4),
  }}>{label.text}</span>;
}

export function CurveLabelOverlay({display}:{display:PlotDisplay}){
 const curve=display.curve??(display.phase==='waiting'&&display.preview?.kind==='curve'?display.preview:undefined);
 const groups=useMemo(()=>{
  if(!curve?.branchKeys||!display.elementStyles)return undefined;
  const result=new Map<string,{indices:number[];first:number}>();
  curve.branchKeys.forEach((key,i)=>{const view=display.elementStyles![i];if(!view?.visible||!view.curveVisible)return;let group=result.get(key);if(!group){group={indices:[],first:i};result.set(key,group);}group.indices.push(i);});return result;
 },[curve,display.elementStyles]);
 if(curve?.topology==='points')return null;
 if(!groups)return <SingleCurveLabel display={display}/>;
 return <>{[...groups].map(([key,group])=>{const view=display.elementStyles![group.first],segments=group.indices.map(i=>curve!.segments[i]);
  const preview=display.preview?.kind==='curve'?display.preview:undefined;
  const part:PlotDisplay={...display,...view,visible:display.visible&&view.visible,curve:display.curve?{...display.curve,segments}:undefined,preview:preview?{...preview,segments}:undefined};
  return <SingleCurveLabel key={key} display={part}/>;
 })}</>;
}
