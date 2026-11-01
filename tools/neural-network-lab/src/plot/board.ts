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
  return createNumericRenderer<JXG.GeometryElement>(board, () => JXG.JSXGraph.freeBoard(board));
}
