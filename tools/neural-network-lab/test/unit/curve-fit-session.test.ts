import { withPrimary } from '../fixtures/document.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createPlotSession } from '../../src/plot/session.ts';
import type { PlotDisplay } from '../../src/plot/session.ts';
import { createDocumentStore, createEmptyDocument, createNumericEntity } from '../../src/state/index.ts';
import { createComputationScheduler } from '../../src/workers/scheduler.ts';
import { createSnapshotEvaluator } from '../../src/workers/evaluate.ts';
import { createFitScheduler } from '../../src/workers/fit-scheduler.ts';
import { createFitEvaluator } from '../../src/workers/fit-evaluate.ts';
import type { ComputeRequest } from '../../src/workers/protocol.ts';
import type { FitRequest } from '../../src/workers/fit-protocol.ts';
import { fitRequest } from '../fixtures/fit.ts';

class Worker extends EventTarget {
  requests: any[] = []; terminated = false;
  postMessage(m: unknown) { this.requests.push(structuredClone(m)); }
  terminate() { this.terminated = true; }
  reply(data: unknown) { this.dispatchEvent(new MessageEvent('message', { data })); }
  ready(fit = false) { this.reply({ ...this.requests[0], type: fit ? 'fit-ready' : 'ready' }); }
}
const evaluator = createSnapshotEvaluator(), fitEvaluator = createFitEvaluator();
function setup(t: { after(fn: () => void): void }, source = '2x+1', viewport = fitRequest().snapshot.viewport) {
  const store = createDocumentStore(withPrimary({ ...createEmptyDocument(), viewport, entities: [createNumericEntity({ kind: 'parameter', label: 'a', value: 1 }), createNumericEntity({ kind: 'input', label: 'b', value: 2 })] }, { source: source }));
  const workers: Worker[] = [], fits: Worker[] = [], frames = new Map<number, () => void>(), displays: PlotDisplay[] = [];
  let extent = { width: 800, height: 600 }, sequence = 0;
  let onDisplay: (() => void) | undefined;
  const scheduler = createComputationScheduler({ createWorker: () => { const w = new Worker(); workers.push(w); return w; }, maxAutomaticRestarts: 0 });
  const session = createPlotSession(store, scheduler, d => { displays.push(d); onDisplay?.(); }, {
    request(fn) { frames.set(++sequence, fn); return sequence; }, cancel(id) { frames.delete(id); },
  }, { readExtent: () => extent, createFitScheduler: () => createFitScheduler({
    createWorker: () => { const w = new Worker(); fits.push(w); return w; }, maxAutomaticRestarts: 0,
  }) });
  t.after(() => session.dispose()); session.resize(extent.width, extent.height);
  const flush = () => { const callbacks = [...frames.values()]; frames.clear(); callbacks.forEach(fn => fn()); };
  async function render() {
    flush(); const w = workers.at(-1)!;
    if (!w.requests.some(m => m.type === 'evaluate')) w.ready();
    const { snapshot, ...metadata } = w.requests.filter(m => m.type === 'evaluate').at(-1) as ComputeRequest;
    const response = { ...metadata, type: 'result', ...await evaluator(snapshot, () => false) };
    w.reply(response); await Promise.resolve(); return () => w.reply(response);
  }
  function start(options = fitRequest().snapshot) {
    const promise = session.fitCurve(options), w = fits.at(-1)!;
    if (w && !w.requests.some(m => m.type === 'fit-request')) w.ready(true);
    const request = w?.requests.filter(m => m.type === 'fit-request').at(-1) as FitRequest;
    return { promise, w, request, async finish() {
      const response = { ...request, type: 'fit-result', ...await fitEvaluator(request.snapshot, () => false) };
      w.reply(response); const done = await promise; return { done, response };
    } };
  }
  return { store, session, scheduler, workers, fits, frames, displays, render, start,
    extent: (v: typeof extent) => { extent = v; }, flush, watchDisplay: (fn?: () => void) => { onDisplay = fn; } };
}

test('g: незалежний Y-only fit, authoritative capture, одна команда/revision/history, точні undo/redo і source', async t => {
  const h = setup(t, '2x+1', { xMin: -2, xMax: 2, yMin: 100, yMax: 200 });
  assert.equal(h.session.canFitCurve(), false); await h.render();
  assert.equal(h.displays.at(-1)!.curve!.segments.length, 0); assert.equal(h.session.canFitCurve(), true);
  const before = h.store.getSnapshot(), display = h.displays.at(-1), publication = h.scheduler.getSnapshot();
  const options = fitRequest().snapshot; const job = h.start(options);
  options.accuracy.absoluteTolerance = 99; options.limits.sampling.maxEvaluations = 1;
  assert.deepEqual(job.request.snapshot.curve, { id: 'editor-expression', source: '2x+1' });
  assert.deepEqual(job.request.snapshot.rows, [{id:'editor-expression',source:'2x+1'}]); assert.deepEqual(job.request.snapshot.viewport, before.document.viewport);
  assert.deepEqual(job.request.snapshot.accuracy, { absoluteTolerance: 0.1, relativeTolerance: 0 });
  assert.equal(h.store.getSnapshot(), before); assert.equal(h.displays.at(-1), display); assert.equal(h.scheduler.getSnapshot(), publication);
  assert.equal(h.session.canFitCurve(), false); assert.equal((await h.session.fitCurve(options)).status, 'unavailable');
  let events = 0; h.store.subscribe(() => events++);
  assert.equal((await job.finish()).done.status, 'applied');
  const after = h.store.getSnapshot(); assert.equal(events, 1);
  // Independent hand calculation: range [-3,5], padding 8/20 = .4.
  assert.ok(Math.abs(after.document.viewport.yMin + 3.4) < 1e-12); assert.ok(Math.abs(after.document.viewport.yMax - 5.4) < 1e-12);
  assert.deepEqual(after.document, { ...before.document, viewport: after.document.viewport });
  assert.deepEqual(after.versions, { ...before.versions, viewportRevision: 1 });
  assert.deepEqual(after.history, { undoDepth: 1, redoDepth: 0, transactionActive: false });
  assert.deepEqual(after.session, before.session); assert.equal(h.frames.size, 1);
  assert.equal(h.session.canFitCurve(), false); // fit result did not become render publication
  h.store.setExpressionSource('x^2'); h.store.undo();
  assert.deepEqual(h.store.getSnapshot().document, withPrimary({ ...before.document }, { source: 'x^2' }));
  h.store.redo(); assert.deepEqual(h.store.getSnapshot().document, withPrimary({ ...after.document }, { source: 'x^2' }));
});

test('g: повторний fit no-op з redo зберігає snapshot/publication/render traffic; duplicate result не додає history', async t => {
  const h = setup(t); await h.render(); const job = h.start(); const { response } = await job.finish(); await h.render();
  h.store.dispatch({ type: 'set-point-label', label: { text: 'redo', visible: true } }); h.store.undo();
  const before = h.store.getSnapshot(), publication = h.scheduler.getSnapshot(), requests = h.workers[0].requests.length;
  const repeated = h.start(); assert.equal((await repeated.finish()).done.status, 'no-op');
  h.fits[0].reply(response); await Promise.resolve();
  assert.equal(h.store.getSnapshot(), before); assert.equal(before.history.redoDepth, 1);
  assert.equal(h.scheduler.getSnapshot(), publication); assert.equal(h.workers[0].requests.length, requests); assert.equal(h.frames.size, 0);
  h.store.redo(); assert.equal(h.store.getSnapshot().document.pointLabel.text, 'redo');
});

const fences = ['source-return', 'math', 'input', 'viewport-return', 'epoch', 'resize-return', 'hidden-return', 'transaction-cancel',
  'transaction-commit', 'retry', 'interactive-restart', 'interactive-publication', 'dispose', 'lock-return'] as const;
for (const fence of fences) test(`g: негайний cancel ${fence} до rAF, повернення target не відновлює intent`, async t => {
  const h = setup(t); await h.render(); const before = h.store.getSnapshot(), job = h.start();
  const { store, session } = h;
  switch (fence) {
    case 'source-return': store.setExpressionSource('x^2'); store.setExpressionSource('2x+1'); break;
    case 'math': case 'input': store.dispatch({ type: 'set-values', values: [{ id: before.document.entities[fence === 'math' ? 0 : 1].id, value: 3 }] }); break;
    case 'viewport-return': store.dispatch({ type: 'set-viewport', viewport: { ...before.document.viewport, yMax: 10 } }); store.undo(); break;
    case 'epoch': store.replaceDocument(before.document); break;
    case 'resize-return': session.resize(801, 600); session.resize(800, 600); break;
    case 'hidden-return': store.dispatch({ type: 'set-expression-visible', visible: false }); store.dispatch({ type: 'set-expression-visible', visible: true }); break;
    case 'transaction-cancel': store.beginTransaction(); store.cancelTransaction(); break;
    case 'transaction-commit': store.beginTransaction(); store.commitTransaction(); break;
    case 'retry': session.retry(); break;
    case 'interactive-restart': h.scheduler.restart(); break;
    case 'interactive-publication': h.scheduler.submit({ rows: [], plot: { curves: [{ id: 'editor-expression', source: '2x+1' }], viewport: { ...before.document.viewport, width: 800, height: 600 } } }, before.versions); break;
    case 'dispose': session.dispose(); break;
    case 'lock-return': session.viewportLock.setLocked(true); session.viewportLock.setLocked(false); break;
  }
  assert.ok(job.w.terminated, 'hard cancel синхронно, до submit');
  const afterAction = store.getSnapshot();
  assert.equal((await job.finish()).done.status, 'cancelled'); assert.equal(store.getSnapshot(), afterAction);
  assert.equal((await job.promise).status, 'cancelled');
});

test('E2.9e: live lock fences saved zoom/Home/point-fit commands without dispatch, revisions, frames or history', async t => {
  const h = setup(t, '(100,200)', { xMin: -2, xMax: 2, yMin: -4, yMax: 4 }); await h.render();
  const { session, store } = h, extent = { width: 800, height: 600 };
  const stale = [() => session.zoom('in', extent), () => session.zoom('out', extent), session.home, () => session.fitPoint(extent)];
  assert.equal(session.canFitPoint(extent), true);
  store.dispatch({ type: 'set-point-label', label: { text: 'redo', visible: true } }); store.undo();
  const before = store.getSnapshot(), publication = h.scheduler.getSnapshot(), requests = h.workers[0].requests.length;
  let notifications = 0, dispatches = 0;
  store.subscribe(() => notifications++);
  const dispatch = store.dispatch; store.dispatch = command => { dispatches++; return dispatch(command); };
  session.viewportLock.setLocked(true); session.viewportLock.setLocked(true);
  assert.equal(session.canFitPoint(extent), false); assert.equal(session.canFitCurve(), false);
  for (const command of stale) assert.equal(command(), false);
  assert.equal((await session.fitCurve(fitRequest().snapshot)).status, 'unavailable');
  assert.equal(dispatches, 0); assert.equal(notifications, 0); assert.strictEqual(store.getSnapshot(), before);
  assert.equal(h.frames.size, 0); assert.equal(h.fits.length, 0);
  assert.equal(h.scheduler.getSnapshot(), publication); assert.equal(h.workers[0].requests.length, requests);
  // History may restore bounds while locked; style/visibility/source edits remain usable.
  store.redo(); assert.equal(store.getSnapshot().document.pointLabel.text, 'redo');
  store.dispatch({ type: 'set-expression-visible', visible: false }); store.undo();
  store.setExpressionSource('(101,201)'); await h.render();
  const locked = store.getSnapshot(); session.viewportLock.setLocked(false);
  assert.strictEqual(store.getSnapshot(), locked); assert.equal(h.frames.size, 0);
  assert.equal(session.fitPoint(extent), true);
  assert.deepEqual(store.getSnapshot().document.viewport, { xMin: 99, xMax: 103, yMin: 197, yMax: 205 });
  session.viewportLock.setLocked(true); store.undo();
  assert.deepEqual(store.getSnapshot().document.viewport, before.document.viewport);
  store.redo(); assert.deepEqual(store.getSnapshot().document.viewport, { xMin: 99, xMax: 103, yMin: 197, yMax: 205 });
  assert.equal(session.viewportLock.getSnapshot(), true);
  session.viewportLock.setLocked(false);
  assert.equal(session.zoom('in', extent), true);
  assert.deepEqual(store.getSnapshot().document.viewport, { xMin: 100, xMax: 102, yMin: 199, yMax: 203 });
  assert.equal(session.zoom('out', extent), true); assert.equal(session.home(), true);
  session.dispose(); const disposed = store.getSnapshot();
  for (const command of stale) assert.equal(command(), false);
  session.viewportLock.setLocked(true); assert.strictEqual(store.getSnapshot(), disposed);
});

test('E2.9e: lock before fit continuation cancels held/duplicate result; unlock needs a fresh explicit intent', async t => {
  const h = setup(t); await h.render(); const job = h.start(), before = h.store.getSnapshot();
  const response = { ...job.request, type: 'fit-result', ...await fitEvaluator(job.request.snapshot, () => false) };
  job.w.reply(response); // Promise settled, command continuation has not run yet.
  h.session.viewportLock.setLocked(true);
  assert.equal(h.session.getCurveFitSnapshot().status, 'cancelled');
  assert.equal(job.w.terminated, true);
  h.session.viewportLock.setLocked(false);
  job.w.reply(response); job.w.reply(response);
  assert.equal((await job.promise).status, 'cancelled'); assert.strictEqual(h.store.getSnapshot(), before);
  assert.equal(h.frames.size, 0); assert.equal(h.fits.length, 1);
  assert.equal(h.session.canFitCurve(), true);
  const next = h.start(); assert.equal(h.fits.length, 2);
  job.w.reply(response); assert.strictEqual(h.store.getSnapshot(), before);
  assert.equal((await next.finish()).done.status, 'applied');
  assert.equal(h.store.getSnapshot().history.undoDepth, 1);
});

test('g: фактичний extent до ResizeObserver, publication fence між result і continuation', async t => {
  const h = setup(t); await h.render();
  h.extent({ width: 801, height: 600 }); assert.equal(h.session.canFitCurve(), false);
  assert.equal((await h.session.fitCurve(fitRequest().snapshot)).status, 'unavailable'); assert.equal(h.fits.length, 0);
  h.extent({ width: 800, height: 600 }); const job = h.start(), before = h.store.getSnapshot();
  h.extent({ width: 801, height: 600 }); assert.equal((await job.finish()).done.status, 'cancelled'); assert.equal(h.store.getSnapshot(), before);
  h.extent({ width: 800, height: 600 }); const next = h.start();
  const response = { ...next.request, type: 'fit-result', ...await fitEvaluator(next.request.snapshot, () => false) };
  next.w.reply(response); h.scheduler.restart(); assert.equal((await next.promise).status, 'cancelled'); assert.equal(h.store.getSnapshot(), before);
});

test('g: stale/wrong request/intent/versions/snapshot і duplicate не можуть commit', async t => {
  const h = setup(t); await h.render(); const old = h.start(); h.session.cancelCurveFit();
  assert.equal((await old.promise).status, 'cancelled'); const next = h.start(), before = h.store.getSnapshot();
  const response = { ...next.request, type: 'fit-result', ...await fitEvaluator(next.request.snapshot, () => false) };
  for (const field of ['sessionId', 'requestId', 'intentId', 'documentEpoch', 'mathRevision', 'inputRevision', 'viewportRevision'] as const) {
    const wrong = { ...response, [field]: typeof response[field] === 'number' ? Number(response[field]) + 1 : `wrong-${response[field]}` };
    next.w.reply(wrong); assert.equal(h.store.getSnapshot(), before); assert.equal(h.session.getCurveFitSnapshot().status, 'pending');
  }
  next.w.reply(response); assert.equal((await next.promise).status, 'applied');
  const after = h.store.getSnapshot(); next.w.reply(response); old.w.reply(response); await Promise.resolve(); assert.equal(h.store.getSnapshot(), after);
});

test('g: style/label/selection edits лишають pending чинним; failure не відкочує незалежні дії', async t => {
  const h = setup(t, '1/x'); await h.render(); assert.equal(h.displays.at(-1)!.phase, 'partial'); const job = h.start();
  h.store.dispatch({ type: 'set-curve-style', style: { color: '#336699', width: 5, opacity: 0, line: 'dotted' } });
  h.store.dispatch({ type: 'set-point-label', label: { text: 'keep', visible: true } }); h.store.select(h.store.getSnapshot().document.entities[0].id);
  const before = h.store.getSnapshot(), display = h.displays.at(-1);
  const { done } = await job.finish(); assert.equal(done.status, 'failed'); assert.equal(h.store.getSnapshot(), before); assert.equal(h.displays.at(-1), display);
  assert.notEqual(h.session.getCurveFitSnapshot().status, 'pending');
});

test('i: style та opacity=0 під час pending не змінюють current-X fit, publication або математичні ревізії', async t => {
  const fitted = [];
  for (const styled of [false, true]) {
    const h = setup(t, '2x+1', { xMin: 100, xMax: 102, yMin: -1, yMax: 1 }); await h.render();
    const initial = h.store.getSnapshot(), publication = h.scheduler.getSnapshot(), requests = h.workers[0].requests.length;
    const job = h.start();
    if (styled) {
      h.store.dispatch({ type: 'set-curve-style', style: { color: '#336699', width: 5, opacity: 0, line: 'dotted' } });
      h.store.dispatch({ type: 'set-point-style', style: { color: '#c74440', size: 9, opacity: 0.4, marker: 'open' } });
      h.store.dispatch({ type: 'set-curve-label', label: { text: 'keep curve', visible: true } });
    }
    const before = h.store.getSnapshot();
    assert.deepEqual(before.versions, initial.versions); assert.equal(before.document.expressionVisible, true);
    assert.equal(h.session.getCurveFitSnapshot().status, 'pending'); assert.equal(job.w.terminated, false);
    assert.equal(h.scheduler.getSnapshot(), publication); assert.equal(h.workers[0].requests.length, requests); assert.equal(h.frames.size, 0);
    assert.equal(job.w.requests.filter(m => m.type === 'fit-request').length, 1);
    assert.equal((await job.finish()).done.status, 'applied');
    const after = h.store.getSnapshot(), v = after.document.viewport;
    // f(100)=201, f(102)=205; independent padding (205-201)/20 = .2.
    assert.equal(v.xMin, 100); assert.equal(v.xMax, 102);
    assert.ok(Math.abs(v.yMin - 200.8) < 1e-11 && Math.abs(v.yMax - 205.2) < 1e-11);
    assert.deepEqual(after.document, { ...before.document, viewport: v });
    assert.deepEqual(after.versions, { ...before.versions, viewportRevision: before.versions.viewportRevision + 1 });
    assert.equal(after.history.undoDepth, before.history.undoDepth + 1);
    fitted.push(v);
  }
  assert.deepEqual(fitted[0], fitted[1]);
});

for (const [source, xMax, expected, tolerance] of [
  ['3', 2, [2.45, 3.55], 0], ['\\sqrt{x}', 0, [-0.55, 0.55], 0],
  ['10^{-12}x', 2, [-2.2e-12, 2.2e-12], 1e-25], ['x^2', 2, [-0.2, 4.2], 0.11],
] as const) test(`g: independent singleton/tiny/range ${source}, X збережено`, async t => {
  const h = setup(t, source, { xMin: -2, xMax, yMin: 100, yMax: 200 }); await h.render();
  assert.equal(h.session.canFitCurve(), true); const job = h.start(); assert.equal((await job.finish()).done.status, 'applied');
  const v = h.store.getSnapshot().document.viewport;
  assert.equal(v.xMin, -2); assert.equal(v.xMax, xMax);
  assert.ok(Math.abs(v.yMin - expected[0]) <= tolerance); assert.ok(Math.abs(v.yMax - expected[1]) <= tolerance);
});

test('g: current domain/partial можуть запускати bounds, але empty/budget не дають commit', async t => {
  const h = setup(t, '\\sqrt{x}', { xMin: -2, xMax: -1, yMin: -1, yMax: 1 }); await h.render();
  assert.equal(h.displays.at(-1)!.phase, 'domain'); const before = h.store.getSnapshot();
  assert.equal(h.session.canFitCurve(), true); const empty = await h.start().finish(); assert.equal(empty.done.status, 'failed');
  assert.equal(h.store.getSnapshot(), before);
  h.store.setExpressionSource('1/x'); await h.render(); assert.equal(h.session.canFitCurve(), true);
  const options = fitRequest().snapshot; options.limits.sampling.maxEvaluations = 1;
  const current = h.store.getSnapshot(); assert.equal((await h.start(options).finish()).done.status, 'failed'); assert.equal(h.store.getSnapshot(), current);
});

test('g: explicit API limits validation, unavailable point/invalid/waiting; retry/dispose ownership та observers', async t => {
  const h = setup(t); await h.render(); const invalid = fitRequest().snapshot; invalid.limits.sampling.maxDepth++;
  assert.equal((await h.session.fitCurve(invalid)).status, 'failed'); assert.equal(h.fits.length, 0);
  const states: string[] = []; h.session.subscribeCurveFit(() => states.push(h.session.getCurveFitSnapshot().status));
  const job = h.start(); h.session.retry(); assert.equal((await job.promise).status, 'cancelled'); assert.equal(job.w.terminated, true);
  await h.render(); assert.equal((await h.start().finish()).done.status, 'applied');
  assert.ok(states.includes('pending') && states.includes('cancelled') && states.includes('applied'));
  h.store.setExpressionSource('(2,4)'); await h.render(); assert.equal(h.session.canFitCurve(), false); assert.equal(h.session.canFitPoint({ width: 800, height: 600 }), true);
  h.store.setExpressionSource('x+'); await h.render(); assert.equal(h.session.canFitCurve(), false);
  h.session.dispose(); assert.ok(h.fits.every(w => w.terminated)); assert.equal(h.frames.size, 0);
  assert.equal((await h.session.fitCurve(fitRequest().snapshot)).status, 'disposed');
});

test('g: числова й preparation/transport відмови зберігають redo та чинну геометрію', async t => {
  for (const mode of ['numeric', 'preparation', 'transport', 'snapshot'] as const) {
    const h = setup(t, mode === 'numeric' ? '10^{17}' : '2x+1'); await h.render();
    h.store.dispatch({ type: 'set-point-label', label: { text: 'redo', visible: true } }); h.store.undo();
    const before = h.store.getSnapshot(), display = h.displays.at(-1);
    const options = fitRequest().snapshot;
    if (mode === 'numeric') options.accuracy.absoluteTolerance = 10000; // allow widened bounds to reach the arithmetic gate
    if (mode === 'preparation') options.limits.preparation.maxNodes = 1;
    const job = h.start(options);
    let done;
    if (mode === 'transport') { job.w.dispatchEvent(new Event('error')); done = await job.promise; }
    else if (mode === 'snapshot') {
      const response = { ...job.request, type: 'fit-result', ...await fitEvaluator(job.request.snapshot, () => false) };
      response.snapshot = { ...response.snapshot, extent: { width: 801, height: 600 } };
      job.w.reply(response); done = await job.promise;
    } else done = (await job.finish()).done;
    assert.equal(done.status, 'failed', mode); assert.equal(h.store.getSnapshot(), before); assert.equal(h.displays.at(-1), display);
    assert.equal(before.history.redoDepth, 1);
    if (done.status === 'failed') assert.equal(done.reason, { numeric: 'unrepresentable', preparation: 'preparation-failed', transport: 'worker-error', snapshot: 'malformed-response' }[mode]);
  }
});

test('g: reentrant command observers cancel/retry/dispose до Worker; відписка та помилка observer безпечні', async t => {
  for (const action of ['cancel', 'retry', 'dispose'] as const) {
    const h = setup(t); await h.render(); const before = h.store.getSnapshot(); let calls = 0;
    const unsubscribe = h.session.subscribeCurveFit(() => { calls++; throw new Error('observer'); }); unsubscribe();
    h.session.subscribeCurveFit(() => {
      if (h.session.getCurveFitSnapshot().status !== 'pending') return;
      if (action === 'cancel') h.session.cancelCurveFit(); else h.session[action]();
    });
    assert.equal((await h.session.fitCurve(fitRequest().snapshot)).status, 'cancelled');
    assert.equal(h.fits.length, 0); assert.equal(h.store.getSnapshot(), before); assert.equal(calls, 0);
  }
});

test('g: partial render проходить незалежний bounds; рівні probes без Worker singleton не означають константу', async t => {
  const h = setup(t, '\\sqrt{x}'); await h.render(); assert.equal(h.displays.at(-1)!.phase, 'partial');
  assert.equal((await h.start().finish()).done.status, 'applied');
  const v = h.store.getSnapshot().document.viewport;
  assert.ok(Math.abs(v.yMin + Math.SQRT2 / 20) < 0.11); assert.ok(Math.abs(v.yMax - Math.SQRT2 * 1.05) < 0.11);
  const constant = setup(t, '3'); await constant.render(); const job = constant.start(), before = constant.store.getSnapshot();
  const { singleton: _, ...numeric } = (await fitEvaluator(job.request.snapshot, () => false))!;
  job.w.reply({ ...job.request, type: 'fit-result', ...numeric });
  assert.equal((await job.promise).status, 'failed'); assert.equal(constant.store.getSnapshot(), before);
});

test('g refinement: dispose зі store-слухача під час commit термінальний після execute', async t => {
  const h = setup(t); await h.render(); const before = h.store.getSnapshot(), job = h.start();
  let disposedState: ReturnType<typeof h.session.getCurveFitSnapshot> | undefined;
  h.store.subscribe(() => { h.session.dispose(); disposedState = h.session.getCurveFitSnapshot(); });
  const { done, response } = await job.finish();
  assert.equal(done.status, 'applied'); // The completed atomic commit keeps its own completion.
  assert.equal(disposedState?.status, 'disposed');
  assert.strictEqual(h.session.getCurveFitSnapshot(), disposedState);
  const after = h.store.getSnapshot();
  assert.deepEqual(after.history, { undoDepth: before.history.undoDepth + 1, redoDepth: 0, transactionActive: false });
  assert.deepEqual(after.versions, { ...before.versions, viewportRevision: before.versions.viewportRevision + 1 });
  assert.ok(Math.abs(after.document.viewport.yMin + 3.4) < 1e-12);
  assert.ok(Math.abs(after.document.viewport.yMax - 5.4) < 1e-12);
  assert.equal(h.frames.size, 0); assert.ok([...h.workers, ...h.fits].every(w => w.terminated));
  job.w.reply(response); await Promise.resolve();
  assert.strictEqual(h.session.getCurveFitSnapshot(), disposedState); assert.strictEqual(h.store.getSnapshot(), after);
});

test('g refinement: dispose з cancelled notification зупиняє старий refresh до display/rAF', async t => {
  const h = setup(t); await h.render(); const job = h.start();
  let displaysAtDispose = -1, requestsAtDispose = -1;
  h.session.subscribeCurveFit(() => {
    if (h.session.getCurveFitSnapshot().status !== 'cancelled') return;
    h.session.dispose(); displaysAtDispose = h.displays.length;
    requestsAtDispose = [...h.workers, ...h.fits].reduce((sum, w) => sum + w.requests.length, 0);
  });
  h.store.setExpressionSource('x^2');
  assert.equal(h.session.getCurveFitSnapshot().status, 'disposed');
  t.diagnostic(`after disposal: extra displays=${h.displays.length - displaysAtDispose}, frames=${h.frames.size}`);
  assert.equal(h.displays.length, displaysAtDispose);
  assert.equal(h.frames.size, 0);
  const after = h.store.getSnapshot(); assert.equal((await job.finish()).done.status, 'cancelled');
  h.session.retry(); h.session.resize(801, 600); h.store.setExpressionSource('3'); h.flush(); await Promise.resolve();
  assert.equal(h.displays.length, displaysAtDispose); assert.equal(h.frames.size, 0);
  assert.equal([...h.workers, ...h.fits].reduce((sum, w) => sum + w.requests.length, 0), requestsAtDispose);
  assert.ok([...h.workers, ...h.fits].every(w => w.terminated));
  assert.deepEqual(h.store.getSnapshot().document.viewport, after.document.viewport);
  assert.deepEqual(h.store.getSnapshot().history, after.history);
});


test('g refinement: retry зі store-слухача commit зберігає новіший idle, completion та одну history-зміну', async t => {
  const h = setup(t); await h.render(); const before = h.store.getSnapshot(), job = h.start();
  let retriedState: ReturnType<typeof h.session.getCurveFitSnapshot> | undefined;
  const unsubscribe = h.store.subscribe(() => { h.session.retry(); retriedState = h.session.getCurveFitSnapshot(); });
  assert.equal((await job.finish()).done.status, 'applied'); unsubscribe();
  assert.equal(retriedState?.status, 'idle'); assert.strictEqual(h.session.getCurveFitSnapshot(), retriedState);
  const after = h.store.getSnapshot();
  assert.deepEqual(after.history, { undoDepth: before.history.undoDepth + 1, redoDepth: 0, transactionActive: false });
  assert.deepEqual(after.versions, { ...before.versions, viewportRevision: before.versions.viewportRevision + 1 });
  assert.equal(h.frames.size, 1); await h.render(); assert.equal(h.session.canFitCurve(), true);
});

test('g refinement: nested retry notification не доставляє наступному listener старий перехід повторно', async t => {
  const h = setup(t); await h.render(); const job = h.start();
  const observed: ReturnType<typeof h.session.getCurveFitSnapshot>[] = [];
  h.session.subscribeCurveFit(() => { if (h.session.getCurveFitSnapshot().status === 'cancelled') h.session.retry(); });
  h.session.subscribeCurveFit(() => observed.push(h.session.getCurveFitSnapshot()));
  h.session.cancelCurveFit(); assert.equal((await job.promise).status, 'cancelled');
  assert.deepEqual(observed.map(s => s.status), ['idle']);
  assert.strictEqual(observed[0], h.session.getCurveFitSnapshot()); assert.equal(h.frames.size, 1);
});

test('g refinement: dispose з cancelled під час retry не залишає нових display/frame/Worker', async t => {
  const h = setup(t); await h.render(); const job = h.start();
  const before = h.store.getSnapshot(), displays = h.displays.length;
  h.session.subscribeCurveFit(() => { if (h.session.getCurveFitSnapshot().status === 'cancelled') h.session.dispose(); });
  h.session.retry();
  assert.equal((await job.finish()).done.status, 'cancelled');
  assert.equal(h.session.getCurveFitSnapshot().status, 'disposed'); assert.equal(h.frames.size, 0);
  assert.equal(h.displays.length, displays); assert.strictEqual(h.store.getSnapshot(), before);
  assert.ok([...h.workers, ...h.fits].every(w => w.terminated));
});

for (const action of ['dispose', 'retry'] as const) test(`g refinement: ${action} з display callback не залишає rAF старого refresh`, async t => {
  const h = setup(t); await h.render();
  h.watchDisplay(() => { h.watchDisplay(); h.session[action](); });
  h.store.setExpressionSource('x^2');
  assert.equal(h.frames.size, action === 'dispose' ? 0 : 1);
  if (action === 'dispose') {
    const displays = h.displays.length, requests = h.workers[0].requests.length;
    h.flush(); h.session.retry(); h.store.setExpressionSource('3');
    assert.equal(h.displays.length, displays); assert.equal(h.workers[0].requests.length, requests);
    assert.equal(h.session.getCurveFitSnapshot().status, 'disposed');
  } else { await h.render(); assert.equal(h.session.canFitCurve(), true); }
});

test('g refinement: незмінний target у reentrant style notification не губить запланований render', async t => {
  const h = setup(t); await h.render();
  h.watchDisplay(() => {
    h.watchDisplay();
    h.store.dispatch({ type: 'set-point-label', label: { text: 'keep', visible: true } });
  });
  h.extent({ width: 801, height: 600 }); h.session.resize(801, 600);
  assert.equal(h.frames.size, 1); await h.render(); assert.equal(h.session.canFitCurve(), true);
  assert.equal(h.store.getSnapshot().document.pointLabel.text, 'keep');
});

test('g.2: session cancels real pending fit before begin notification/first revision; click cancel and delayed duplicate never restore intent', async t => {
  const h = setup(t); await h.render(); const job = h.start(), before = h.store.getSnapshot();
  const states: string[] = [];
  const off = h.store.subscribe(() => states.push(h.session.getCurveFitSnapshot().status));
  const token = h.session.viewportGestures.begin(() => {})!;
  assert.ok(token); assert.deepEqual(states, ['cancelled']);
  assert.equal(job.w.terminated, true);
  assert.deepEqual(h.store.getSnapshot().versions, before.versions);
  h.session.viewportGestures.cancel(token); off();
  const stopped = h.store.getSnapshot();
  assert.deepEqual(stopped.document, before.document); assert.deepEqual(stopped.history, before.history);
  const { done, response } = await job.finish(); assert.equal(done.status, 'cancelled');
  job.w.reply(response); await Promise.resolve();
  assert.strictEqual(h.store.getSnapshot(), stopped);
  assert.equal(h.session.getCurveFitSnapshot().status, 'cancelled');
});

test('g.2: real session fit-cancel observer lock/dispose fences reservation before opening transaction', async t => {
  for (const action of ['lock', 'dispose']) {
    const h = setup(t); await h.render(); const job = h.start(), before = h.store.getSnapshot();
    h.session.subscribeCurveFit(() => {
      if (h.session.getCurveFitSnapshot().status !== 'cancelled') return;
      if (action === 'lock') { h.session.viewportLock.setLocked(true); h.session.viewportLock.setLocked(false); }
      else h.session.dispose();
    });
    assert.equal(h.session.viewportGestures.begin(() => {}), undefined);
    assert.strictEqual(h.store.getSnapshot(), before);
    assert.equal((await job.finish()).done.status, 'cancelled');
  }
});

test('g.2: session extent change cancels only its gesture, preserves source, and never revives on resize back', async t => {
  const h = setup(t); await h.render(); const before = h.store.getSnapshot();
  const token = h.session.viewportGestures.begin(() => {})!;
  h.session.viewportGestures.preview(token, { xMin: -1, xMax: 1, yMin: -2, yMax: 2 });
  h.store.setExpressionSource('x+3'); h.session.resize(700, 600);
  assert.deepEqual(h.store.getSnapshot().document, withPrimary({ ...before.document }, { source: 'x+3' }));
  assert.equal(h.store.getSnapshot().history.transactionActive, false);
  h.session.resize(800, 600); assert.equal(h.session.viewportGestures.preview(token, before.document.viewport), false);
  h.store.beginTransaction(); const foreign = h.store.getSnapshot(); h.session.resize(500, 400);
  assert.strictEqual(h.store.getSnapshot(), foreign); h.store.cancelTransaction();
});

test('package/P1: selected function fit captures shared rows; selection/delete permanently cancel old intent, reorder preserves it',async t=>{
 const h=setup(t,'f(x)=x^2');
 const {createMathItem}=await import('../../src/state/items.ts');
 h.store.dispatch({type:'add-items',items:[createMathItem('g(x)=f(x)+1','g'),createMathItem('(2,4)','p')]});
 await h.render();const first=h.start();assert.equal(first.request.snapshot.curve.id,'editor-expression');
 h.store.selectItem('g');assert.equal((await first.promise).status,'cancelled');h.store.selectItem('editor-expression');assert.equal(h.session.getCurveFitSnapshot().status,'cancelled');
 h.store.selectItem('g');const current=h.start();assert.deepEqual(current.request.snapshot.rows.map(r=>r.id),['editor-expression','g','p']);
 h.store.dispatch({type:'reorder-items',ids:['p','g','editor-expression']});assert.equal(h.session.getCurveFitSnapshot().status,'pending');assert.equal((await current.finish()).done.status,'applied');
 const fitted=h.store.getSnapshot().document.viewport;assert.ok(Math.abs(fitted.yMin-0.8)<0.11);assert.ok(Math.abs(fitted.yMax-5.2)<0.11);
 await h.render();const deleted=h.start();h.store.dispatch({type:'delete-item',id:'g'});assert.equal((await deleted.promise).status,'cancelled');h.store.undo();await h.render();assert.equal(h.session.getCurveFitSnapshot().status,'cancelled');
 h.store.selectItem('p');assert.equal(h.session.canFitCurve(),false);assert.equal(h.session.canFitPoint({width:800,height:600}),true);
});
