import JXG from 'jsxgraph';
import { createNumericRenderer } from './adapter.ts';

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
