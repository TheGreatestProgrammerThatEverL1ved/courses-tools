// Test-only observation of the same App, board factory and Worker path.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import JXG from 'jsxgraph';
import { App } from '../../../src/app/App.tsx';
import { createDocumentStore } from '../../../src/state/index.ts';
import { projectLayout } from '../../../src/ui/panels/layout.ts';
import { mountPlotBoard } from '../../../src/plot/board.ts';
import { createSamplingMeter, sampleNumericalCurve } from '../../../src/plot/sampling/explicit.ts';
import '../../../src/styles.css';

const engine = JXG as any;
let created = 0, freed = 0;
const active = new Set<any>(), plotting: string[] = [];
const init = JXG.JSXGraph.initBoard, free = JXG.JSXGraph.freeBoard;
JXG.JSXGraph.initBoard = ((...args: any[]) => {
  const board = (init as any).apply(JXG.JSXGraph, args); created++; active.add(board); return board;
}) as typeof init;
JXG.JSXGraph.freeBoard = ((board: any) => { if (active.delete(board)) freed++; return free.call(JXG.JSXGraph, board); }) as typeof free;
for (const name of Object.keys(engine.Math.Plot)) if (/plotCurve|updateParametricCurve/.test(name)) {
  const original = engine.Math.Plot[name];
  engine.Math.Plot[name] = (...args: any[]) => { plotting.push(name); return original.apply(engine.Math.Plot, args); };
}
const store = createDocumentStore();
let root = createRoot(document.getElementById('root')!);
const render = () => root.render(<StrictMode><App store={store} /></StrictMode>);
let tanRenderer: ReturnType<typeof mountPlotBoard> | undefined;
let tanHost: HTMLDivElement | undefined;
const api = {
  store,
  layoutCurrent() {
    const workspace = document.querySelector<HTMLElement>('.workspace');
    if (!workspace) return false;
    const { width, height } = workspace.getBoundingClientRect();
    const projected = projectLayout(store.getSnapshot().workspace, { width, height });
    // CSS serializes numbers with less precision than JS. This only checks
    // that React has projected the measured workspace, not mathematical data.
    return [['--functions-width', projected.columns[0]], ['--graphs-width', projected.columns[1]], ['--network-height', projected.network]]
      .every(([name, size]) => Math.abs(parseFloat(workspace.style.getPropertyValue(name as string)) - Number(size)) < 1e-6);
  },
  unmount() { root.unmount(); },
  mount() { root = createRoot(document.getElementById('root')!); render(); },
  stats() {
    const board = [...active].at(-1);
    return { created, freed, active: active.size, plotting, box: board?.getBoundingBox(),
      width: board?.canvasWidth, height: board?.canvasHeight,
      axes: board ? Object.values(board.defaultAxes).map((axis: any) => ({
        delta: axis.defaultTicks.ticksDelta, ticks: axis.defaultTicks.ticks.length,
      })) : [],
      points: board ? Object.values(board.objects).filter((o: any) => o.elType === 'point' && o.visProp.cssclass === 'numeric-plot-point').map((p: any) => ({
        id: p.id, itemId: p.rendNode.dataset.itemId, coordinates: [p.X(), p.Y()], screen: p.coords.scrCoords.slice(1),
        cx: Number(p.rendNode.getAttribute('cx')), cy: Number(p.rendNode.getAttribute('cy')),
        stroke: getComputedStyle(p.rendNode).stroke, fill: getComputedStyle(p.rendNode).fill,
        opacity: Number(getComputedStyle(p.rendNode).strokeOpacity), fillOpacity: Number(getComputedStyle(p.rendNode).fillOpacity),
        attributes: Object.fromEntries(['stroke', 'stroke-width', 'stroke-opacity', 'fill', 'fill-opacity', 'rx', 'ry'].map(key => [key, p.rendNode.getAttribute(key)])),
        size: p.visProp.size, width: parseFloat(getComputedStyle(p.rendNode).strokeWidth),
        visible: getComputedStyle(p.rendNode).visibility, radius: Number(p.rendNode.getAttribute('rx')),
      })) : [],
      curves: board ? Object.values(board.objects).filter((o: any) => o.elType === 'curve').map((c: any) => ({
        id: c.id, itemId: c.rendNode.dataset.itemId,
        x: c.dataX, y: c.dataY, d: c.rendNode.getAttribute('d'),
        screen: c.points.slice(0, c.numberPoints).map((p: any) => p.scrCoords.slice(1)),
        stroke: getComputedStyle(c.rendNode).stroke,
        visible: getComputedStyle(c.rendNode).visibility,
        width: parseFloat(getComputedStyle(c.rendNode).strokeWidth), configuredWidth: c.visProp.strokewidth, opacity: Number(getComputedStyle(c.rendNode).strokeOpacity),
        dash: getComputedStyle(c.rendNode).strokeDasharray, cap: getComputedStyle(c.rendNode).strokeLinecap,
        attributes: Object.fromEntries(['stroke', 'stroke-width', 'stroke-opacity', 'stroke-dasharray', 'stroke-linecap'].map(key => [key, c.rendNode.getAttribute(key)])),
        advanced: c.visProp.doadvancedplot, smoothing: c.visProp.rdpsmoothing, degree: c.bezierDegree,
      })) : [],
    };
  },
  async tan() {
    const viewport = { xMin: -5, xMax: 5, yMin: -8, yMax: 8, width: 800, height: 320 };
    const g = await sampleNumericalCurve({
      evaluate: x => ({ ok: true, value: Math.tan(x) }),
      enclose(a, b) {
        const pole = Math.ceil((a - Math.PI / 2) / Math.PI) <= Math.floor((b - Math.PI / 2) / Math.PI);
        const lo = Math.tan(a), hi = Math.tan(b);
        return { domain: pole ? 'uncertain' : lo > 8 || hi < -8 ? 'outside' : 'valid',
          range: pole ? [-Infinity, Infinity] : [lo, hi],
          slope: pole ? [-Infinity, Infinity] : [lo <= 0 && hi >= 0 ? 1 : 1 + Math.min(lo * lo, hi * hi), 1 + Math.max(lo * lo, hi * hi)] };
      },
    }, viewport, createSamplingMeter());
    tanHost = document.createElement('div'); tanHost.style.cssText = 'position:relative;width:800px;height:320px';
    document.body.append(tanHost); tanRenderer = mountPlotBoard(tanHost); tanRenderer.render(g.segments, viewport);
    return { g, viewport, stats: api.stats() };
  },
  disposeTan() { tanRenderer?.dispose(); tanHost?.remove(); },
};
declare global { interface Window { __plot: typeof api } }
window.__plot = api;
render();
