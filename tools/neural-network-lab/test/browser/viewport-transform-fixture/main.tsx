import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import JXG from 'jsxgraph';
import { mountPlotBoard } from '../../../src/plot/board.ts';
import { PointLabelOverlay } from '../../../src/plot/PointLabelOverlay.tsx';
import { CurveLabelOverlay } from '../../../src/plot/CurveLabelOverlay.tsx';
import { defaultPointStyle, defaultCurveStyle } from '../../../src/plot/styles.ts';
import type { PlotDisplay } from '../../../src/plot/session.ts';
import type { SampledCurve } from '../../../src/plot/sampling/contract.ts';
import { clientToViewportAnchor, transformViewport } from '../../../src/plot/viewport-transform.ts';
import '../../../src/styles.css';

const surface = document.querySelector<HTMLDivElement>('#surface')!;
surface.style.cssText = 'position:relative;margin-left:10.25px;margin-top:20.5px;flex:none';
const host = document.querySelector<HTMLDivElement>('#board')!;
const root = createRoot(document.querySelector('#labels')!);
let board: JXG.Board;
const init = JXG.JSXGraph.initBoard;
JXG.JSXGraph.initBoard = ((...args: Parameters<typeof init>) => {
  board = init.apply(JXG.JSXGraph, args); return board;
}) as typeof init;
let renderer: ReturnType<typeof mountPlotBoard> | undefined;
const base = { xMin: 2, xMax: 14, yMin: -12, yMax: 4 };
const presets = {
  N1: { xMin: 3.5, xMax: 9.5, yMin: -6, yMax: 2 },
  N5: { xMin: 2.75, xMax: 8.75, yMin: -6, yMax: 2 },
};
const api = {
  show(name: keyof typeof presets, kind: 'point' | 'curve', narrow: boolean, theme: 'light' | 'dark') {
    document.documentElement.dataset.theme = theme;
    renderer?.dispose();
    // A fractional host around an integer renderer, as in PlotPanel.
    surface.style.width = narrow ? '320.5px' : '800.5px';
    surface.style.height = narrow ? '240.25px' : '600.25px';
    renderer = mountPlotBoard(host);
    const rect = surface.getBoundingClientRect();
    const extent = { width: Math.floor(rect.width), height: Math.floor(rect.height) };
    const initial = clientToViewportAnchor({ x: rect.left + rect.width / 4, y: rect.top + rect.height / 4 }, rect, extent);
    const current = clientToViewportAnchor({ x: rect.left + rect.width * (name === 'N1' ? .25 : .375),
      y: rect.top + rect.height / 4 }, rect, extent);
    // Render the literal preset, never the helper's output. Report the latter separately.
    const candidate = transformViewport(base, initial, current, .5, extent);
    const viewport = { ...presets[name], ...extent };
    const curve: SampledCurve = { status: 'sampled', segments: [[[4, -2], [7, -2]]], gaps: [], diagnostics: [],
      stats: { evaluations: 0, vertices: 2, depth: 0, yields: 0, elapsedMs: 0 }, tolerancePx: .5 };
    const point = { kind: 'point' as const, coordinates: [8, -4] as const };
    const display: PlotDisplay = { phase: 'ready', message: '', visible: true, viewport,
      style: defaultCurveStyle, pointStyle: defaultPointStyle,
      pointLabel: { text: 'Точка (8, −4)', visible: true }, curveLabel: { text: 'Крива <x>', visible: true },
      ...(kind === 'point' ? { point } : { curve }) };
    renderer.render(kind === 'point' ? point : curve.segments, viewport);
    flushSync(() => root.render(<><PointLabelOverlay display={display} /><CurveLabelOverlay display={display} /></>));
    const objects = Object.values(board!.objects as Record<string, JXG.GeometryElement>);
    const marker = objects.find(o => o.elType === 'point' && o.visProp.cssclass === 'numeric-plot-point') as JXG.Point | undefined;
    // JSXGraph's runtime points array is omitted from its Curve declaration.
    const line = objects.find(o => o.elType === 'curve') as (JXG.Curve & { points: JXG.Coords[] }) | undefined;
    return { candidate, initial, current, viewport, dpr: devicePixelRatio,
      rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
      renderer: { width: board!.canvasWidth, height: board!.canvasHeight, bounds: board!.getBoundingBox() },
      anchorScreen: new JXG.Coords(JXG.COORDS_BY_USER, [5, 0], board!).scrCoords.slice(1),
      pointScreen: marker?.coords.scrCoords.slice(1),
      pointSvg: marker ? ['cx', 'cy'].map(key => Number(marker.rendNode.getAttribute(key))) : undefined,
      curveScreen: line?.points.slice(0, line.numberPoints).map(p => p.scrCoords.slice(1)),
      curvePath: line?.rendNode.getAttribute('d') };
  },
  dispose() { renderer?.dispose(); renderer = undefined; root.unmount(); return Object.keys(JXG.boards as Record<string, unknown>).length; },
};
declare global { interface Window { __viewportGeometry: typeof api } }
window.__viewportGeometry = api;
