import { sameCurveLabel } from './curve-label.ts';
import type { CurveLabel } from './curve-label.ts';
import type { DocumentStore } from '../state/index.ts';
import type { ComputationPublication, createComputationScheduler } from '../workers/scheduler.ts';
import type { PlotViewport, SampledCurve } from './sampling/contract.ts';
import { isViewport } from './sampling/contract.ts';
import type { NumericPoint } from '../math/contract.ts';
import { samePointStyle } from './styles.ts';
import type { PointStyle } from './styles.ts';
import { sameCurveStyle } from './styles.ts';
import type { CurveStyle } from './styles.ts';
import { samePointLabel } from './point-label.ts';
import type { PointLabel } from './point-label.ts';
import { createCurveFitCommand } from './curve-fit-command.ts';
import type { CurveFitSessionOptions } from './curve-fit-command.ts';
import { fitPointViewport, zoomViewport } from './viewport.ts';
import type { ZoomDirection } from './viewport.ts';
import { defaultViewport } from '../state/index.ts';
import { createViewportLock } from './viewport-lock.ts';
import { createViewportGesture } from './viewport-gesture.ts';

export const EDITOR_CURVE_ID = 'editor-expression';
export interface PlotDisplay {
  visible: boolean;
  style: CurveStyle;
  pointStyle: PointStyle;
  pointLabel: PointLabel;
  curveLabel: CurveLabel;
  phase: 'empty' | 'waiting' | 'ready' | 'partial' | 'domain' | 'error';
  message: string;
  viewport?: PlotViewport;
  curve?: SampledCurve;
  point?: NumericPoint;
}
type Scheduler = ReturnType<typeof createComputationScheduler>;
export interface FrameClock { request(callback: () => void): number; cancel(id: number): void }
const frameClock: FrameClock = { request: cb => requestAnimationFrame(cb), cancel: id => cancelAnimationFrame(id) };

/** Binds the existing document and scheduler. Screen extent is ephemeral,
 * not a mathematical viewport change or an undo action. Fence immediately on
 * input changes, before the next coalesced submit can reach the scheduler. */
export function createPlotSession(store: DocumentStore, scheduler: Scheduler, display: (state: PlotDisplay) => void,
  clock = frameClock, fitOptions?: CurveFitSessionOptions, viewportLock = createViewportLock()) {
  let width = 0, height = 0, wanted = '', frame: number | undefined, disposed = false;
  let refreshGeneration = 0;
  let lastDisplay: PlotDisplay | undefined;
  let acceptedPoint: { key: string; publication: ComputationPublication; point: NumericPoint } | undefined;
  let acceptedCurve: { key: string; publication: ComputationPublication } | undefined;
  const curveFit = createCurveFitCommand(store, currentCurve, fitOptions?.createFitScheduler);
  const viewportGestures = createViewportGesture(store, viewportLock, curveFit.cancel);
  const unsubscribeLock = viewportLock.subscribe(() => {
    if (viewportLock.getSnapshot()) curveFit.cancel();
  });
  function show(next: Omit<PlotDisplay, 'style' | 'pointStyle' | 'visible' | 'pointLabel' | 'curveLabel'>) {
    if (disposed) return;
    const { document } = store.getSnapshot();
    lastDisplay = { ...next, style: document.curveStyle, pointStyle: document.pointStyle, visible: document.expressionVisible, pointLabel: document.pointLabel, curveLabel: document.curveLabel };
    display(lastDisplay);
  }
  const target = () => {
    const { document, versions } = store.getSnapshot();
    const viewport = { ...document.viewport, width, height };
    const source = document.expressionSource;
    return { source, versions, viewport, key: JSON.stringify([source, versions, viewport]) };
  };
  function accept(publication: ComputationPublication, key: string) {
    if (disposed || target().key !== key) return;
    const current = target(), geometry = publication.geometry;
    const curve = geometry?.curves[0];
    if (!publication.result.ok) { show({ phase: 'error', message: publication.result.diagnostic.message, viewport: current.viewport }); return; }
    if (!curve || curve.id !== EDITOR_CURVE_ID || curve.source !== current.source
      || JSON.stringify(geometry!.viewport) !== JSON.stringify(current.viewport)) return;
    if (!curve.result.ok) { show({ phase: 'error', message: curve.result.diagnostic.message, viewport: current.viewport }); return; }
    const value = curve.result.value;
    if ('kind' in value) {
      acceptedPoint = { key, publication, point: value };
      const [x, y] = value.coordinates, v = current.viewport;
      const visible = x >= v.xMin && x <= v.xMax && y >= v.yMin && y <= v.yMax;
      show({ phase: 'ready', viewport: v, point: value,
        message: visible ? 'Точку побудовано.' : 'Точка поза видимою областю.' });
      return;
    }
    acceptedCurve = { key, publication };
    const partial = value.status !== 'sampled';
    const domain = !value.segments.length && value.gaps.some(g => g.reason === 'domain');
    show({ phase: partial ? 'partial' : domain ? 'domain' : 'ready', viewport: current.viewport, curve: value,
      message: partial ? 'Криву побудовано частково: залишилися неуточнені ділянки або вичерпано бюджет.'
        : domain ? `Вираз не визначений у цій області. ${value.diagnostics[0]?.message ?? ''}`
        : value.segments.length ? 'Графік побудовано.' : 'У видимій області немає кривої.' });
  }
  function submit() {
    frame = undefined;
    if (disposed) return;
    const current = target();
    if (!current.source.trim() || !isViewport(current.viewport)) return;
    const ticket = scheduler.submit({ rows: [], plot: { curves: [{ id: EDITOR_CURVE_ID, source: current.source }], viewport: current.viewport } }, current.versions);
    void ticket.completion.then(result => {
      if (result.status === 'current') accept(result.publication, current.key);
      else if (result.status === 'error' && !disposed && target().key === current.key)
        show({ phase: 'error', message: 'Не вдалося виконати фонові обчислення. Повторіть спробу.', viewport: current.viewport });
    });
  }
  function refresh() {
    if (disposed) return;
    const previous = refreshGeneration;
    curveFit.revalidate();
    if (disposed || previous !== refreshGeneration) return;
    const current = target();
    if (wanted === current.key) {
      // Reuse only the currently displayed state, including waiting/error.
      // Style/visibility edits can never resurrect geometry fenced by a source/extent edit.
      if (lastDisplay && (!sameCurveStyle(lastDisplay.style, store.getSnapshot().document.curveStyle)
        || !samePointStyle(lastDisplay.pointStyle, store.getSnapshot().document.pointStyle)
        || !samePointLabel(lastDisplay.pointLabel, store.getSnapshot().document.pointLabel)
        || !sameCurveLabel(lastDisplay.curveLabel, store.getSnapshot().document.curveLabel)
        || lastDisplay.visible !== store.getSnapshot().document.expressionVisible)) show(lastDisplay);
      return;
    }
    const generation = ++refreshGeneration;
    const live = () => !disposed && generation === refreshGeneration;
    wanted = current.key;
    acceptedPoint = undefined;
    acceptedCurve = undefined;
    if (frame !== undefined) clock.cancel(frame);
    frame = undefined;
    if (!current.source.trim()) {
      scheduler.cancel();
      if (live()) show({ phase: 'empty', message: 'Введіть вираз у панелі «Функції».', viewport: isViewport(current.viewport) ? current.viewport : undefined });
    } else if (!isViewport(current.viewport)) {
      scheduler.cancel();
      if (live()) show({ phase: 'error', message: width && height ? 'Область графіка або розмір панелі поза допустимими межами.' : 'Очікування розміру панелі.' });
    } else {
      show({ phase: 'waiting', message: 'Обчислення графіка…', viewport: current.viewport });
      if (live()) frame = clock.request(submit);
    }
  }
  function currentCurve() {
    if (!fitOptions) return undefined;
    const current = target(), snapshot = store.getSnapshot(), computation = scheduler.getSnapshot();
    const extent = fitOptions.readExtent();
    if (disposed || viewportLock.getSnapshot() || snapshot.history.transactionActive || !snapshot.document.expressionVisible
      || !acceptedCurve || acceptedCurve.key !== current.key || !isViewport(current.viewport)
      || extent.width !== width || extent.height !== height
      || computation.phase !== 'current' || computation.publication !== acceptedCurve.publication) return undefined;
    return { key: current.key, publication: acceptedCurve.publication, versions: current.versions,
      snapshot: { curve: { id: EDITOR_CURVE_ID, source: current.source }, rows: [],
        viewport: { ...snapshot.document.viewport }, extent: { width, height },
        interval: { xMin: current.viewport.xMin, xMax: current.viewport.xMax } } };
  }
  const unsubscribeScheduler = scheduler.subscribe(curveFit.revalidate);
  const unsubscribe = store.subscribe(refresh);
  refresh();
  function currentPoint(extent: Readonly<{ width: number; height: number }>) {
    const snapshot = store.getSnapshot(), computation = scheduler.getSnapshot();
    if (disposed || viewportLock.getSnapshot() || snapshot.history.transactionActive || !snapshot.document.expressionVisible
      || !acceptedPoint || acceptedPoint.key !== target().key
      || extent.width !== width || extent.height !== height
      || computation.phase !== 'current' || computation.publication !== acceptedPoint.publication) return undefined;
    return acceptedPoint.point;
  }
  return {
    viewportLock,
    viewportGestures,
    zoom(direction: ZoomDirection, extent: Readonly<{ width: number; height: number }>) {
      if (disposed || viewportLock.getSnapshot() || store.getSnapshot().history.transactionActive) return false;
      const viewport = zoomViewport(store.getSnapshot().document.viewport, direction, extent);
      return store.dispatch({ type: 'set-viewport', viewport });
    },
    home() {
      if (disposed || viewportLock.getSnapshot() || store.getSnapshot().history.transactionActive) return false;
      return store.dispatch({ type: 'set-viewport', viewport: defaultViewport });
    },
    canFitCurve: curveFit.canFit,
    fitCurve: curveFit.execute,
    getCurveFitSnapshot: curveFit.getSnapshot,
    subscribeCurveFit: curveFit.subscribe,
    cancelCurveFit: curveFit.cancel,
    canFitPoint: (extent: Readonly<{ width: number; height: number }>) => !!currentPoint(extent),
    fitPoint(extent: Readonly<{ width: number; height: number }>) {
      // Read through the session at execution time, never through React state.
      const point = currentPoint(extent);
      if (!point) return false;
      const viewport = fitPointViewport(store.getSnapshot().document.viewport, point.coordinates, extent);
      return store.dispatch({ type: 'set-viewport', viewport });
    },
    resize(w: number, h: number) {
      if (disposed) return;
      if (width !== Math.floor(w) || height !== Math.floor(h)) viewportGestures.cancel();
      if (disposed) return;
      width = Math.floor(w); height = Math.floor(h); refresh();
    },
    retry() {
      if (disposed) return;
      const generation = ++refreshGeneration;
      curveFit.restart();
      if (disposed || generation !== refreshGeneration) return;
      acceptedPoint = undefined; acceptedCurve = undefined;
      scheduler.restart();
      if (disposed || generation !== refreshGeneration) return;
      wanted = ''; refresh();
    },
    dispose() { if (disposed) return; disposed = true; viewportGestures.dispose(); unsubscribeLock(); curveFit.dispose(); if (frame !== undefined) clock.cancel(frame); unsubscribe(); unsubscribeScheduler(); scheduler.dispose(); },
  };
}
