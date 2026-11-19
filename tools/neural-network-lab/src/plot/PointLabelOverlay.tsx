import type { PlotDisplay } from './session.ts';
import { pointLabelScreenPosition } from './point-label-position.ts';

function SinglePointLabel({ display }: { display: PlotDisplay }) {
  const { viewport: v, pointLabel: label, pointStyle, visible } = display;
  const point = display.point ?? (display.phase === 'waiting' && display.preview?.kind === 'point' ? display.preview.point : undefined);
  if (!visible || display.pointVisible===false || !label.visible || !label.text || !point || !v) return null;
  const [x, y] = point.coordinates;
  if (x < v.xMin || x > v.xMax || y < v.yMin || y > v.yMax) return null;
  // Linear axes, keepAspect=false, no navigation: same transform as JSXGraph
  // 1.13.3 Coords.usr2screen. Accepted or compatible preview numbers and their visual target viewport.
  const [sx, sy] = pointLabelScreenPosition(point.coordinates, v);
  const gap = pointStyle.size + 8;
  const right = sx > v.width / 2, above = sy > v.height / 2;
  return <span className="plot-point-label" style={{
    ...(right ? { right: v.width - sx + gap } : { left: sx + gap }),
    ...(above ? { bottom: v.height - sy + gap } : { top: sy + gap }),
    maxWidth: Math.max(1, (right ? sx : v.width - sx) - gap - 4),
    maxHeight: Math.max(1, (above ? sy : v.height - sy) - gap - 4),
  }}>{label.text}</span>;
}

export function PointLabelOverlay({display}:{display:PlotDisplay}){
 const shape=display.curve??(display.phase==='waiting'&&display.preview?.kind==='curve'?display.preview:undefined);
 if(shape?.topology!=='points')return <SinglePointLabel display={display}/>;
 return <>{shape.segments.map((segment,i)=>{const view=display.elementStyles?.[i];return <SinglePointLabel key={shape.elementKeys?.[i]??i} display={{...display,...view,visible:display.visible&&(view?.visible??true),point:{kind:'point',coordinates:segment[0]}}}/>;})}</>;
}
