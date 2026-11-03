import { createPlotSession } from '../../../src/plot/session.ts';
import type { PlotDisplay } from '../../../src/plot/session.ts';
import { createDocumentStore, createEmptyDocument, createNumericEntity } from '../../../src/state/index.ts';
import type { Viewport } from '../../../src/state/index.ts';
import { createComputationScheduler } from '../../../src/workers/scheduler.ts';
import { createFitScheduler } from '../../../src/workers/fit-scheduler.ts';
import { createFitWorker } from '../../../src/workers/fit-worker.ts';
import type { FitWorkerInput } from '../../../src/workers/fit-worker-protocol.ts';
import type { FitResult } from '../../../src/workers/fit-protocol.ts';
import type { CurveFitOptions, CurveFitState } from '../../../src/plot/curve-fit-command.ts';

const plane = document.querySelector<HTMLDivElement>('#plane')!;
const extent = () => { const r = plane.getBoundingClientRect(); return { width: Math.floor(r.width), height: Math.floor(r.height) }; };
interface WorkerRecord { terminated: boolean; listeners: number; requests: FitWorkerInput[]; results: FitResult[] }
const records: WorkerRecord[] = [];
const completions: Promise<CurveFitState>[] = [];
const displays: PlotDisplay[] = [];
const trace = (event: string, data?: unknown) => (globalThis as any).__fitTrace?.record(event, data);
let store: ReturnType<typeof createDocumentStore>, session: ReturnType<typeof createPlotSession>;
let scheduler: ReturnType<typeof createComputationScheduler>;
let release: (() => void) | undefined, duplicate: (() => void) | undefined;
let observer: ResizeObserver | undefined;
let clicks = 0;
document.querySelector('#heartbeat')!.addEventListener('click', () => { document.querySelector('#clicks')!.textContent = String(++clicks); });
const api = {
  records, displays,
  create(source = '2x+1', viewport: Viewport = { xMin: -2, xMax: 2, yMin: 100, yMax: 200 }, hold = false) {
    const delivery = { hold };
    trace('g-create', { source, viewport, hold });
    session?.dispose(); observer?.disconnect(); plane.style.width = '800px';
    store = createDocumentStore({ ...createEmptyDocument(), viewport, entities: [createNumericEntity({ kind: 'parameter', label: 'a', value: 1 }), createNumericEntity({ kind: 'input', label: 'b', value: 2 })], items: (createEmptyDocument()).items.map((item, index) => index===0 ? {...item, source: source} : item) });
    scheduler = createComputationScheduler();
    session = createPlotSession(store, scheduler, d => {
      displays.push(d); trace('g-display', { phase: d.phase, message: d.message, viewport: d.viewport });
    }, undefined, { readExtent: extent,
      createFitScheduler: () => createFitScheduler({ createWorker: () => {
        // Only delivery is controlled; preparation/bounds always run in the real f.1 Worker.
        const worker = createFitWorker(), bridge = new EventTarget();
        const record: WorkerRecord = { terminated: false, listeners: 0, requests: [], results: [] }; records.push(record);
        const deliver = (data: unknown) => bridge.dispatchEvent(new MessageEvent('message', { data }));
        const message = (event: Event) => {
          const data = (event as MessageEvent).data;
          if (data.type === 'fit-result') {
            record.results.push(data); duplicate = () => { deliver(data); deliver(data); };
            if (delivery.hold) { release = () => { delivery.hold = false; deliver(data); }; return; }
          }
          deliver(data);
        };
        const error = (event: Event) => { event.preventDefault(); bridge.dispatchEvent(new Event(event.type)); };
        worker.addEventListener('message', message); worker.addEventListener('error', error); worker.addEventListener('messageerror', error);
        return {
          postMessage(data: unknown) { record.requests.push(structuredClone(data) as FitWorkerInput); worker.postMessage(data); },
          addEventListener(type: string, fn: EventListenerOrEventListenerObject) { record.listeners++; bridge.addEventListener(type, fn); },
          removeEventListener(type: string, fn: EventListenerOrEventListenerObject) { record.listeners--; bridge.removeEventListener(type, fn); },
          terminate() {
            record.terminated = true;
            worker.removeEventListener('message', message); worker.removeEventListener('error', error); worker.removeEventListener('messageerror', error);
            worker.terminate();
          },
        };
      } }),
    });
    observer = new ResizeObserver(() => {
      const e = extent(); trace('g-resize-observer', e); session.resize(e.width, e.height);
    }); observer.observe(plane);
    session.resize(800, 600);
  },
  start(options: CurveFitOptions) { completions.push(session.fitCurve(options)); return completions.length - 1; },
  complete: (id: number) => completions[id],
  state: () => session.getCurveFitSnapshot(), snapshot: () => store.getSnapshot(), publication: () => scheduler.getSnapshot(),
  disposeOn(event: 'commit' | 'cancelled') {
    const currentSession = session;
    const dispose = () => { observer?.disconnect(); currentSession.dispose(); };
    if (event === 'commit') {
      const revision = store.getSnapshot().versions.viewportRevision;
      store.subscribe(s => { if (s.versions.viewportRevision !== revision) dispose(); });
    } else currentSession.subscribeCurveFit(() => { if (currentSession.getCurveFitSnapshot().status === 'cancelled') dispose(); });
  },
  canFit: () => session.canFitCurve(), point: () => session.canFitPoint(extent()),
  source: (source: string) => store.setExpressionSource(source),
  release: () => release?.(), duplicate: () => duplicate?.(),
  resizeBeforeObserver() { plane.style.width = '801px'; },
  action(action: string) {
    const s = store.getSnapshot(), v = s.document.viewport;
    if (action === 'source-return') { store.setExpressionSource('x^2'); store.setExpressionSource(s.document.expressionSource); }
    else if (action === 'viewport-return') { store.dispatch({ type: 'set-viewport', viewport: { ...v, yMax: v.yMax + 1 } }); store.undo(); }
    else if (action === 'resize-return') { session.resize(801, 600); session.resize(800, 600); }
    else if (action === 'hidden-return') { store.dispatch({ type: 'set-expression-visible', visible: false }); store.dispatch({ type: 'set-expression-visible', visible: true }); }
    else if (action === 'transaction') { store.beginTransaction(); store.cancelTransaction(); }
    else if (action === 'replace') store.replaceDocument(s.document);
    else if (action === 'math' || action === 'input') store.dispatch({ type: 'set-values', values: [{ id: s.document.entities[action === 'math' ? 0 : 1].id, value: 3 }] });
    else if (action === 'publication') scheduler.submit({ rows: [] }, s.versions);
    else if (action === 'restart') scheduler.restart();
    else if (action === 'retry') session.retry();
    else if (action === 'cancel') session.cancelCurveFit();
    else if (action === 'lock-return') { session.viewportLock.setLocked(true); session.viewportLock.setLocked(false); }
    else if (action === 'dispose') { observer?.disconnect(); session.dispose(); }
  },
  lock: (locked: boolean) => session.viewportLock.setLocked(locked),
  label: () => store.dispatch({ type: 'set-point-label', label: { text: 'keep', visible: true } }),
  undo: () => store.undo(), redo: () => store.redo(),
  dispose() { trace('g-dispose'); observer?.disconnect(); session?.dispose(); },
};
Object.assign(window, { __curveFit: api });
declare global { interface Window { __curveFit: typeof api } }
