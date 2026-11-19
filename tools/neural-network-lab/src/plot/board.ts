import type { PlotItemDisplay } from './session.ts';
import type { PlotViewport } from './sampling/contract.ts';
import { pointInViewport } from './preview.ts';
import JXG from 'jsxgraph';
import { createNumericRenderer } from './adapter.ts';
import { axisScreenLine } from './renderer-arithmetic.ts';

// JSXGraph 1.13.3 sums squares in Math.hypot. Finite axis distances near
// 1e155 become Infinity, then tickPosition += Infinity never leaves the
// ticks loop. Native hypot scales its inputs, also avoiding underflow for
// reciprocal pixel/unit lengths. Install once for this renderer's JSXGraph
// instance; do not change document bounds, geometry or navigation guards.
// The runtime method is absent from JSXGraph's Math declaration.
(JXG.Math as typeof JXG.Math & { hypot: typeof Math.hypot }).hypot = Math.hypot;

// At the top of Float64, meetLineBoard can overflow a screen-border cross
// product even with a finite norm/span. Equivalent axis-line coefficients
// avoid that intermediate overflow; ordinary lines retain the original path.
const geometryMath = JXG.Math.Geometry as typeof JXG.Math.Geometry & {
  meetLineBoard(line: number[], board: JXG.Board, margin?: number): unknown;
};
const meetLineBoard = geometryMath.meetLineBoard;
geometryMath.meetLineBoard = function (line, board, margin) {
  return meetLineBoard.call(this, axisScreenLine(line, board.canvasWidth, board.canvasHeight, margin), board, margin);
};

export function mountPlotBoard(host: HTMLDivElement) {
  // Runtime options supported by 1.13.3; its ZoomOptions declaration omits
  // enabled/pinch. A separate object retains these documented safeguards.
  const zoom = { enabled: false, wheel: false, pinch: false };
  const axis = { strokeColor: 'var(--color-text-muted)', highlight: false,
    ticks: { strokeColor: 'var(--color-text-muted)', label: { display: 'internal' as const, strokeColor: 'var(--color-text-muted)' } } };
  const options = {
    renderer: 'svg' as const, boundingbox: [-10, 10, 10, -10] as [number, number, number, number], axis: true,
    showCopyright: false, showNavigation: false, showInfobox: false,
    pan: { enabled: false }, zoom,
    keyboard: { enabled: false }, resize: { enabled: false, throttle: 200 }, registerEvents: false,
    defaultAxes: { x: axis, y: axis },
  };
  const board = JXG.JSXGraph.initBoard(host, options);
  const primary=createNumericRenderer<JXG.GeometryElement>(board,()=>{});
  const empty=Object.freeze([]);
  const slots=new Map<string,ReturnType<typeof createNumericRenderer<JXG.GeometryElement>>>();let disposed=false, nativeAxesVisible=true;
  return {...primary,
    renderScene(plots:readonly PlotItemDisplay[],viewport?:PlotViewport){
      if(disposed)return;
      if(nativeAxesVisible!==!viewport?.coordinates){nativeAxesVisible=!viewport?.coordinates;for (const axis of Object.values(board.defaultAxes ?? {})) (axis as unknown as JXG.GeometryElement).setAttribute({visible:nativeAxesVisible});}
      if(!plots.length)primary.render(empty,viewport);
      const ids=new Set(plots.map(p=>p.id));for(const [id,slot] of slots)if(!ids.has(id)){slot.dispose();slots.delete(id);}
      for(const plot of plots){let slot=slots.get(plot.id);if(!slot){slot=createNumericRenderer<JXG.GeometryElement>(board,()=>{},plot.id);slots.set(plot.id,slot);}
        const preview=plot.phase==='waiting'?plot.preview:undefined;
        const geometry=plot.point??plot.curve?.segments??(preview?.kind==='curve'?preview.segments:preview?.kind==='point'&&viewport&&pointInViewport(preview.point,viewport)?preview.point:[]);
        slot.render(geometry,viewport,plot.style,plot.pointStyle,plot.visible,plot.curve??(preview?.kind==='curve'?preview:undefined),plot.curveVisible!==undefined?plot:undefined);
      }
    },
    dispose(){if(disposed)return;disposed=true;for(const slot of slots.values())slot.dispose();slots.clear();primary.dispose();JXG.JSXGraph.freeBoard(board);},
  };
}
