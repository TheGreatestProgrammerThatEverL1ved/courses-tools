import { withPrimary } from '../fixtures/document.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createNumericRenderer, numericSegments } from '../../src/plot/adapter.ts';
import { createPlotSession } from '../../src/plot/session.ts';
import type { PlotDisplay } from '../../src/plot/session.ts';
import { createDocumentStore, createEmptyDocument } from '../../src/state/index.ts';
import { createComputationScheduler } from '../../src/workers/scheduler.ts';
import { createSnapshotEvaluator } from '../../src/workers/evaluate.ts';
import type { ComputeInput, ComputeRequest } from '../../src/workers/protocol.ts';

const viewport = { xMin: -2, xMax: 2, yMin: -2, yMax: 5, width: 800, height: 600 };
test('E2.7c: окремі числові data plots, точні копії, update/remove/free без накопичення', () => {
  const segments = Object.freeze([Object.freeze([[-2, -1] as const, [-1, -2] as const]), Object.freeze([[1, 2] as const, [2, 1] as const])]);
  const data = numericSegments(segments);
  assert.deepEqual(data, [[[-2, -1], [-1, -2]], [[1, 2], [2, 1]]]);
  data[0][0][0] = 99; assert.equal(segments[0][0][0], -2);
  const live = new Set<object>(); let created = 0, freed = 0, suspended = 0;
  const board = {
    create(kind: string, parents: [number[], number[]] | [number, number], attr: Record<string, unknown>) {
      assert.equal(kind, 'curve'); assert.ok(parents.flat().every(Number.isFinite));
      assert.equal(attr.RDPsmoothing, false); assert.equal(attr.doAdvancedPlot, false);
      created++; const item = { setAttribute() {} }; live.add(item); return item;
    },
    removeObject(item: object) { assert.ok(live.delete(item)); },
    suspendUpdate() { suspended++; }, unsuspendUpdate() { suspended--; },
    resizeContainer(w: number, h: number, css: boolean) { assert.deepEqual([w, h, css], [800, 600, false]); },
    setBoundingBox(box: number[], aspect: boolean) { assert.deepEqual(box, [-2, 5, 2, -2]); assert.equal(aspect, false); },
  };
  const renderer = createNumericRenderer(board, () => freed++);
  renderer.render(segments, viewport); assert.equal(live.size, 2);
  renderer.render(segments.slice(0, 1), viewport); assert.equal(live.size, 1); assert.equal(created, 3);
  assert.throws(() => renderer.render([[[0, 0], [0, 1]]]), RangeError);
  assert.equal(live.size, 1);
  renderer.dispose(); renderer.dispose(); renderer.render(segments);
  assert.equal(live.size, 0); assert.equal(freed, 1); assert.equal(suspended, 0);
});

class Worker extends EventTarget {
  requests: ComputeInput[] = []; terminated = false;
  postMessage(message: ComputeInput) { this.requests.push(message); }
  terminate() { this.terminated = true; }
  reply(data: unknown) { this.dispatchEvent(new MessageEvent('message', { data })); }
  ready() { this.reply({ ...this.requests[0], type: 'ready' }); }
  get evaluations() { return this.requests.filter((m): m is ComputeRequest => m.type === 'evaluate'); }
}
const turn = () => new Promise(resolve => setTimeout(resolve, 0));
test('E2.7c: source/revisions/extent fences, latest-only, empty, error/recovery та cleanup', async () => {
  const workers: Worker[] = [], displays: PlotDisplay[] = [];
  const scheduler = createComputationScheduler({ createWorker: () => { const w = new Worker(); workers.push(w); return w; }, maxAutomaticRestarts: 0 });
  const store = createDocumentStore({ ...createEmptyDocument(), viewport });
  const frames = new Map<number, () => void>(); let id = 0;
  const flush = () => { const callbacks = [...frames.values()]; frames.clear(); callbacks.forEach(fn => fn()); };
  const session = createPlotSession(store, scheduler, value => displays.push(value), {
    request(fn) { frames.set(++id, fn); return id; }, cancel(id) { frames.delete(id); },
  });
  const current = () => displays.at(-1)!;
  session.resize(800, 600); assert.equal(workers.length, 0);
  store.setExpressionSource('x'); const revision = store.getSnapshot().versions.mathRevision;
  assert.equal(revision, 1); flush(); workers[0].ready();
  const first = workers[0].evaluations[0];
  const evaluate = createSnapshotEvaluator();
  async function answer(w: Worker, request: ComputeRequest) {
    const { snapshot, ...metadata } = request;
    w.reply({ ...metadata, type: 'result', ...await evaluate(snapshot, () => false) }); await turn();
  }
  // A result can arrive before the next rAF submit: the immediate UI fence
  // must still reject the source/extent from the old current request.
  store.setExpressionSource('x^2'); assert.equal(current().phase, 'waiting'); assert.equal(current().curve, undefined);
  const pendingCount = workers[0].evaluations.length;
  store.dispatch({ type: 'set-curve-style', style: { color: '#112233', width: 4, opacity: 0.5, line: 'dashed' } });
  assert.equal(current().phase, 'waiting'); assert.equal(current().curve, undefined);
  assert.equal(workers[0].evaluations.length, pendingCount); assert.equal(frames.size, 1);
  await answer(workers[0], first); assert.equal(current().phase, 'waiting');
  session.resize(900, 600); session.resize(1000, 600); flush();
  const second = workers[0].evaluations.at(-1)!;
  assert.equal(second.snapshot.plot!.viewport.width, 1000);
  assert.equal(second.mathRevision, revision + 1);
  await answer(workers[0], second); assert.equal(current().phase, 'ready');
  assert.equal(current().style.color, '#112233');
  const accepted = current(), requests = workers[0].evaluations.length, versions = store.getSnapshot().versions;
  store.dispatch({ type: 'set-curve-style', style: { ...accepted.style, line: 'dotted', width: 6 } });
  assert.strictEqual(current().curve, accepted.curve); assert.strictEqual(current().viewport, accepted.viewport);
  assert.strictEqual(store.getSnapshot().versions, versions); assert.equal(frames.size, 0);
  store.undo(); assert.equal(current().style.width, 4); store.redo(); assert.equal(current().style.width, 6);
  assert.equal(workers[0].evaluations.length, requests); assert.strictEqual(current().curve, accepted.curve);
  const count = displays.length;
  store.setWorkspaceLayout({ columns: [0.3, 0.4, 0.3], networkRatio: 0.6 });
  assert.equal(displays.length, count); assert.equal(frames.size, 0);
  session.resize(1100, 600); await answer(workers[0], second); assert.equal(current().phase, 'waiting'); flush();
  await answer(workers[0], workers[0].evaluations.at(-1)!); assert.equal(current().phase, 'ready');
  store.setExpressionSource(''); assert.equal(current().phase, 'empty'); assert.ok(workers[0].terminated);
  store.setExpressionSource('1+'); flush(); workers[1].ready();
  await answer(workers[1], workers[1].evaluations[0]); assert.equal(current().phase, 'error');
  store.setExpressionSource('2x+1'); flush();
  workers[1].dispatchEvent(new Event('error')); await turn(); assert.equal(current().phase, 'error');
  session.retry(); flush(); workers[2].ready();
  await answer(workers[2], workers[2].evaluations[0]); assert.equal(current().phase, 'ready');
  store.replaceDocument(withPrimary({ ...createEmptyDocument(), viewport }, { source: 'x^2' })); flush();
  const epoch = workers[2].evaluations.at(-1)!; assert.equal(epoch.documentEpoch, 1);
  session.dispose(); session.dispose(); assert.ok(workers[2].terminated);
  const finalCount = displays.length; store.setExpressionSource('x'); session.resize(800, 600); flush();
  assert.equal(displays.length, finalCount); assert.equal(frames.size, 0);
});

test('E2.8c: accepted point references, pending/stale fences й latest style без evaluator/Worker traffic', async () => {
  const workers: Worker[] = [], displays: PlotDisplay[] = [];
  const scheduler = createComputationScheduler({ createWorker: () => { const w = new Worker(); workers.push(w); return w; }, maxAutomaticRestarts: 0 });
  const store = createDocumentStore({ ...createEmptyDocument(), viewport });
  const frames = new Map<number, () => void>(); let id = 0, evaluations = 0;
  const flush = () => { const callbacks = [...frames.values()]; frames.clear(); callbacks.forEach(fn => fn()); };
  const session = createPlotSession(store, scheduler, value => displays.push(value), {
    request(fn) { frames.set(++id, fn); return id; }, cancel(id) { frames.delete(id); },
  });
  const current = () => displays.at(-1)!;
  const evaluate = createSnapshotEvaluator();
  async function answer(request: ComputeRequest) {
    const { snapshot, ...metadata } = request; evaluations++;
    workers[0].reply({ ...metadata, type: 'result', ...await evaluate(snapshot, () => false) }); await turn();
  }
  session.resize(800, 600); store.setExpressionSource('(2,4)'); flush(); workers[0].ready();
  await answer(workers[0].evaluations[0]); assert.equal(current().phase, 'ready');
  const accepted = current(), versions = store.getSnapshot().versions;
  store.dispatch({ type: 'set-point-style', style: { color: '#112233', size: 9, opacity: 0.5, marker: 'open' } });
  assert.strictEqual(current().point, accepted.point); assert.strictEqual(current().viewport, accepted.viewport);
  assert.strictEqual(store.getSnapshot().versions, versions); assert.equal(frames.size, 0);
  store.undo(); assert.equal(current().pointStyle.size, 4); store.redo(); assert.equal(current().pointStyle.size, 9);
  assert.equal(workers[0].evaluations.length, 1); assert.equal(evaluations, 1);
  store.setExpressionSource('(3,5)'); flush(); const stale = workers[0].evaluations.at(-1)!;
  store.setExpressionSource('(4,6)');
  store.dispatch({ type: 'set-point-style', style: { ...store.getSnapshot().document.pointStyle, size: 12 } });
  assert.equal(current().phase, 'waiting'); assert.equal(current().point, undefined);
  await answer(stale); assert.equal(current().phase, 'waiting'); assert.equal(current().point, undefined);
  flush(); await answer(workers[0].evaluations.at(-1)!);
  assert.deepEqual(current().point?.coordinates, [4, 6]); assert.equal(current().pointStyle.size, 12);
  store.setExpressionSource('(2,)'); flush(); await answer(workers[0].evaluations.at(-1)!);
  assert.equal(current().phase, 'error');
  const requests = workers[0].evaluations.length;
  store.dispatch({ type: 'set-point-style', style: { ...current().pointStyle, marker: 'filled' } });
  assert.equal(current().phase, 'error'); assert.equal(current().point, undefined);
  assert.equal(workers[0].evaluations.length, requests);
  store.setExpressionSource('x^2'); flush(); await answer(workers[0].evaluations.at(-1)!);
  assert.ok(current().curve); assert.equal(current().pointStyle.size, 12);
  store.setExpressionSource('(2,4)'); flush(); await answer(workers[0].evaluations.at(-1)!);
  assert.deepEqual(current().point?.coordinates, [2, 4]); assert.equal(current().pointStyle.marker, 'filled');
  session.dispose(); assert.ok(workers[0].terminated); assert.equal(frames.size, 0);
});

for (const [source, next, latest] of [['1/x', 'x^2', '2x+1'], ['(2,4)', '(3,5)', '(4,6)']]) {
  test(`E2.8d: ${source} hidden обчислення, publication/traffic, source/viewport/stale та visibility/style undo fences`, async () => {
    const workers: Worker[] = [], displays: PlotDisplay[] = [];
    const scheduler = createComputationScheduler({ createWorker: () => { const w = new Worker(); workers.push(w); return w; }, maxAutomaticRestarts: 0 });
    const store = createDocumentStore({ ...createEmptyDocument(), viewport });
    const frames = new Map<number, () => void>(); let id = 0;
    const flush = () => { const callbacks = [...frames.values()]; frames.clear(); callbacks.forEach(fn => fn()); };
    const session = createPlotSession(store, scheduler, value => displays.push(value), {
      request(fn) { frames.set(++id, fn); return id; }, cancel(id) { frames.delete(id); },
    });
    const current = () => displays.at(-1)!;
    const evaluate = createSnapshotEvaluator();
    async function answer(request: ComputeRequest) {
      const { snapshot, ...metadata } = request;
      workers[0].reply({ ...metadata, type: 'result', ...await evaluate(snapshot, () => false) }); await turn();
    }
    const visible = (value: boolean) => store.dispatch({ type: 'set-expression-visible', visible: value });
    const emptyGeometry = () => { assert.equal(current().curve, undefined); assert.equal(current().point, undefined); };
    session.resize(800, 600); store.setExpressionSource(source); flush(); workers[0].ready();
    await answer(workers[0].evaluations[0]);
    const accepted = current(), publication = scheduler.getSnapshot(), versions = store.getSnapshot().versions;
    const requests = workers[0].requests.length;
    visible(false); assert.equal(current().visible, false); visible(true); store.undo(); store.redo();
    assert.strictEqual(current().point, accepted.point); assert.strictEqual(current().curve, accepted.curve);
    assert.strictEqual(current().viewport, accepted.viewport); assert.strictEqual(scheduler.getSnapshot(), publication);
    assert.strictEqual(store.getSnapshot().versions, versions); assert.equal(workers[0].requests.length, requests); assert.equal(frames.size, 0);
    visible(false); store.setExpressionSource(next); flush(); const stale = workers[0].evaluations.at(-1)!;
    store.setExpressionSource(latest); // before the next submit, an old reply must already be fenced
    const pendingTraffic = workers[0].requests.length;
    visible(true); store.undo(); store.redo();
    store.dispatch({ type: 'set-curve-style', style: { ...current().style, width: 8 } });
    store.dispatch({ type: 'set-point-style', style: { ...current().pointStyle, size: 11 } });
    store.undo(); store.redo(); emptyGeometry(); assert.equal(current().phase, 'waiting');
    assert.equal(workers[0].requests.length, pendingTraffic);
    await answer(stale); emptyGeometry(); assert.equal(current().phase, 'waiting');
    visible(false); flush(); await answer(workers[0].evaluations.at(-1)!);
    assert.equal(current().visible, false); assert.equal(current().style.width, 8); assert.equal(current().pointStyle.size, 11);
    if (current().point) assert.deepEqual(current().point!.coordinates, [4, 6]); else assert.ok(current().curve!.segments.length);
    const hidden = current(), traffic = workers[0].requests.length;
    visible(true); assert.strictEqual(current().curve, hidden.curve); assert.strictEqual(current().point, hidden.point);
    assert.equal(workers[0].requests.length, traffic);
    visible(false); store.dispatch({ type: 'set-viewport', viewport: { ...store.getSnapshot().document.viewport, xMax: 8 } });
    emptyGeometry(); session.resize(900, 600); flush();
    const resized = workers[0].evaluations.at(-1)!;
    assert.equal(resized.snapshot.plot!.viewport.width, 900); assert.equal(resized.snapshot.plot!.viewport.xMax, 8);
    await answer(resized); assert.equal(current().visible, false); assert.ok(current().curve || current().point);
    store.setExpressionSource('1+'); flush(); await answer(workers[0].evaluations.at(-1)!);
    const error = current().message, errorTraffic = workers[0].requests.length;
    visible(true); store.undo(); store.redo();
    store.dispatch({ type: 'set-point-style', style: { ...current().pointStyle, opacity: 0 } }); store.undo(); store.redo();
    assert.equal(current().phase, 'error'); assert.equal(current().message, error); emptyGeometry();
    assert.equal(workers[0].requests.length, errorTraffic);
    visible(false); store.setExpressionSource(source); flush(); await answer(workers[0].evaluations.at(-1)!);
    assert.equal(current().visible, false); assert.ok(current().curve || current().point);
    const final = current(), finalTraffic = workers[0].requests.length;
    visible(true); assert.strictEqual(current().curve, final.curve); assert.strictEqual(current().point, final.point);
    assert.equal(workers[0].requests.length, finalTraffic);
    session.dispose(); assert.ok(workers[0].terminated); assert.equal(frames.size, 0);
    const count = displays.length; visible(false); assert.equal(displays.length, count);
  });
}


test('E2.8e: label-only publications preserve accepted references/traffic; pending/stale/hidden/source/error/epoch fences', async () => {
  const workers: Worker[] = [], displays: PlotDisplay[] = [];
  const scheduler = createComputationScheduler({ createWorker: () => { const w = new Worker(); workers.push(w); return w; }, maxAutomaticRestarts: 0 });
  const store = createDocumentStore({ ...createEmptyDocument(), viewport });
  const frames = new Map<number, () => void>(); let id = 0;
  const flush = () => { const callbacks = [...frames.values()]; frames.clear(); callbacks.forEach(fn => fn()); };
  const session = createPlotSession(store, scheduler, value => displays.push(value), {
    request(fn) { frames.set(++id, fn); return id; }, cancel(id) { frames.delete(id); },
  });
  const current = () => displays.at(-1)!;
  const evaluate = createSnapshotEvaluator(); let evaluations = 0;
  async function answer(request: ComputeRequest) {
    const { snapshot, ...metadata } = request; evaluations++;
    workers[0].reply({ ...metadata, type: 'result', ...await evaluate(snapshot, () => false) }); await turn();
  }
  const label = (text: string, visible = true) => store.dispatch({ type: 'set-point-label', label: { text, visible } });
  session.resize(800, 600); store.setExpressionSource('(2,4)'); flush(); workers[0].ready();
  await answer(workers[0].evaluations[0]); const accepted = current(), versions = store.getSnapshot().versions;
  const requests = [...workers[0].requests], publication = scheduler.getSnapshot();
  for (const text of ['A', 'Точка 🧠 <b>x</b>', '']) {
    label(text); assert.equal(current().pointLabel.text, text);
    assert.strictEqual(current().point, accepted.point); assert.strictEqual(current().viewport, accepted.viewport);
    assert.strictEqual(store.getSnapshot().versions, versions);
  }
  label('B', false); store.undo(); store.redo();
  assert.deepEqual(current().pointLabel, { text: 'B', visible: false });
  assert.strictEqual(scheduler.getSnapshot(), publication);
  assert.deepEqual(workers[0].requests, requests); assert.equal(evaluations, 1); assert.equal(frames.size, 0);
  store.setExpressionSource('(3,5)'); flush(); const stale = workers[0].evaluations.at(-1)!;
  store.setExpressionSource('(4,6)'); label('Latest'); store.undo(); store.redo();
  assert.equal(current().phase, 'waiting'); assert.equal(current().point, undefined);
  const pendingRequests = [...workers[0].requests];
  store.dispatch({ type: 'set-expression-visible', visible: false }); label('Hidden');
  assert.deepEqual(workers[0].requests, pendingRequests);
  await answer(stale); assert.equal(current().point, undefined); assert.equal(current().phase, 'waiting');
  flush(); await answer(workers[0].evaluations.at(-1)!);
  assert.deepEqual(current().point?.coordinates, [4, 6]); assert.equal(current().visible, false);
  assert.deepEqual(current().pointLabel, { text: 'Hidden', visible: true });
  store.dispatch({ type: 'set-expression-visible', visible: true });
  const count = workers[0].requests.length;
  label('Shown'); assert.equal(workers[0].requests.length, count);
  store.setExpressionSource('(2,)'); flush(); await answer(workers[0].evaluations.at(-1)!);
  assert.equal(current().phase, 'error'); label('Error'); store.undo(); store.redo();
  assert.equal(current().point, undefined); assert.equal(current().phase, 'error');
  store.setExpressionSource('x^2'); flush(); await answer(workers[0].evaluations.at(-1)!);
  assert.ok(current().curve); assert.equal(current().point, undefined); label('Curve');
  assert.equal(current().point, undefined); assert.ok(current().curve);
  store.setExpressionSource('(2,4)'); flush(); await answer(workers[0].evaluations.at(-1)!);
  assert.deepEqual(current().point?.coordinates, [2, 4]); assert.equal(current().pointLabel.text, 'Curve');
  session.resize(900, 600); assert.equal(current().point, undefined); label('Resize');
  flush(); await answer(workers[0].evaluations.at(-1)!);
  assert.equal(current().viewport?.width, 900); assert.equal(current().pointLabel.text, 'Resize');
  store.replaceDocument(withPrimary({ ...store.getSnapshot().document }, { pointLabel: { text: 'New epoch', visible: true } }));
  assert.equal(current().point, undefined); await answer(stale); assert.equal(current().point, undefined);
  flush(); await answer(workers[0].evaluations.at(-1)!); assert.equal(current().pointLabel.text, 'New epoch');
  assert.deepEqual(Object.keys(workers[0].evaluations.at(-1)!.snapshot.plot!).sort(), ['automatic', 'curves', 'viewport']);
  session.dispose(); const displayCount = displays.length;
  label('Disposed'); session.resize(800, 600); flush();
  assert.equal(displays.length, displayCount); assert.equal(frames.size, 0); assert.ok(workers[0].terminated);
});

test('E2.8f: label-only publications preserve accepted references/traffic; pending/stale/hidden/source/error/epoch fences', async () => {
  const workers: Worker[] = [], displays: PlotDisplay[] = [];
  const scheduler = createComputationScheduler({ createWorker: () => { const w = new Worker(); workers.push(w); return w; }, maxAutomaticRestarts: 0 });
  const store = createDocumentStore({ ...createEmptyDocument(), viewport });
  const frames = new Map<number, () => void>(); let id = 0;
  const flush = () => { const callbacks = [...frames.values()]; frames.clear(); callbacks.forEach(fn => fn()); };
  const session = createPlotSession(store, scheduler, value => displays.push(value), {
    request(fn) { frames.set(++id, fn); return id; }, cancel(id) { frames.delete(id); },
  });
  const current = () => displays.at(-1)!;
  const evaluate = createSnapshotEvaluator(); let evaluations = 0;
  async function answer(request: ComputeRequest) {
    const { snapshot, ...metadata } = request; evaluations++;
    workers[0].reply({ ...metadata, type: 'result', ...await evaluate(snapshot, () => false) }); await turn();
  }
  const label = (text: string, visible = true) => store.dispatch({ type: 'set-curve-label', label: { text, visible } });
  session.resize(800, 600); store.setExpressionSource('x'); flush(); workers[0].ready();
  await answer(workers[0].evaluations[0]); const accepted = current(), versions = store.getSnapshot().versions;
  const requests = [...workers[0].requests], publication = scheduler.getSnapshot();
  for (const text of ['A', 'Точка 🧠 <b>x</b>', '']) {
    label(text); assert.equal(current().curveLabel.text, text);
    assert.strictEqual(current().curve, accepted.curve); assert.strictEqual(current().viewport, accepted.viewport);
    assert.strictEqual(store.getSnapshot().versions, versions);
  }
  label('B', false); store.undo(); store.redo();
  assert.deepEqual(current().curveLabel, { text: 'B', visible: false });
  assert.strictEqual(scheduler.getSnapshot(), publication);
  assert.deepEqual(workers[0].requests, requests); assert.equal(evaluations, 1); assert.equal(frames.size, 0);
  store.setExpressionSource('x+1'); flush(); const stale = workers[0].evaluations.at(-1)!;
  store.setExpressionSource('x+2'); label('Latest'); store.undo(); store.redo();
  assert.equal(current().phase, 'waiting'); assert.equal(current().curve, undefined);
  const pendingRequests = [...workers[0].requests];
  store.dispatch({ type: 'set-expression-visible', visible: false }); label('Hidden');
  assert.deepEqual(workers[0].requests, pendingRequests);
  await answer(stale); assert.equal(current().curve, undefined); assert.equal(current().phase, 'waiting');
  flush(); await answer(workers[0].evaluations.at(-1)!);
  assert.ok(current().curve?.segments.length); assert.equal(current().visible, false);
  assert.deepEqual(current().curveLabel, { text: 'Hidden', visible: true });
  store.dispatch({ type: 'set-expression-visible', visible: true });
  const count = workers[0].requests.length;
  label('Shown'); assert.equal(workers[0].requests.length, count);
  store.setExpressionSource('(2,)'); flush(); await answer(workers[0].evaluations.at(-1)!);
  assert.equal(current().phase, 'error'); label('Error'); store.undo(); store.redo();
  assert.equal(current().curve, undefined); assert.equal(current().phase, 'error');
  store.setExpressionSource('(2,4)'); flush(); await answer(workers[0].evaluations.at(-1)!);
  assert.ok(current().point); assert.equal(current().curve, undefined); label('Point');
  assert.equal(current().curve, undefined); assert.ok(current().point);
  store.setExpressionSource('x'); flush(); await answer(workers[0].evaluations.at(-1)!);
  assert.ok(current().curve); assert.equal(current().curveLabel.text, 'Point');
  session.resize(900, 600); assert.equal(current().curve, undefined); label('Resize');
  flush(); await answer(workers[0].evaluations.at(-1)!);
  assert.equal(current().viewport?.width, 900); assert.equal(current().curveLabel.text, 'Resize');
  store.replaceDocument(withPrimary({ ...store.getSnapshot().document }, { curveLabel: { text: 'New epoch', visible: true } }));
  assert.equal(current().curve, undefined); await answer(stale); assert.equal(current().curve, undefined);
  flush(); await answer(workers[0].evaluations.at(-1)!); assert.equal(current().curveLabel.text, 'New epoch');
  assert.deepEqual(Object.keys(workers[0].evaluations.at(-1)!.snapshot.plot!).sort(), ['automatic', 'curves', 'viewport']);
  session.dispose(); const displayCount = displays.length;
  label('Disposed'); session.resize(800, 600); flush();
  assert.equal(displays.length, displayCount); assert.equal(frames.size, 0); assert.ok(workers[0].terminated);
});
