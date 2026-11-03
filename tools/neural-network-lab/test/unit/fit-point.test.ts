import { withPrimary } from '../fixtures/document.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitPointViewport } from '../../src/plot/viewport.ts';
import { createPlotSession } from '../../src/plot/session.ts';
import type { PlotDisplay } from '../../src/plot/session.ts';
import { createDocumentStore, createEmptyDocument, createNumericEntity } from '../../src/state/index.ts';
import { createComputationScheduler } from '../../src/workers/scheduler.ts';
import { createSnapshotEvaluator } from '../../src/workers/evaluate.ts';
import type { ComputeInput, ComputeRequest } from '../../src/workers/protocol.ts';

const extent = { width: 800, height: 600 };
const bounds = ([xMin, xMax, yMin, yMax]: readonly number[]) => ({ xMin, xMax, yMin, yMax });

test('E2.9d.1 refinement: округлений pan span і дробові bounds допускають fit та повторний no-op', () => {
  const panned = { xMin: -17.30593607305937, xMax: 2.6940639269406312, yMin: -10, yMax: 10 };
  assert.equal(panned.xMax - panned.xMin, 20.000000000000004);
  const centered = fitPointViewport(panned, [100, 200], { width: 657, height: 552 });
  assert.deepEqual(centered, bounds([90, 110, 190, 210]));
  assert.deepEqual(fitPointViewport(centered, [100, 200], { width: 657, height: 552 }), centered);
  const fractional = fitPointViewport(bounds([-0.1, 0.2, -0.1, 0.2]), [1, 2], extent);
  assert.deepEqual(fractional, bounds([0.85, 1.15, 1.85, 2.15]));
  assert.deepEqual(fitPointViewport(fractional, [1, 2], extent), fractional);
  for (const [min, max, coordinate, pixels] of [
    [fractional.xMin, fractional.xMax, 1, 800], [fractional.yMin, fractional.yMax, 2, 600],
  ]) {
    assert.ok(Math.abs((max - min) / 0.3 - 1) < 2e-15);
    assert.ok(Math.abs((coordinate - min) / (max - min) * pixels - pixels / 2) < 1e-10);
  }
});

test('E2.9d.1 refinement: допуск враховує координати, але обмежує втрату масштабу й центра', () => {
  const ordinary = fitPointViewport(bounds([-0.1, 0.2, -0.1, 0.2]), [100, 200], extent);
  assert.deepEqual(ordinary, bounds([99.85, 100.15, 199.85, 200.15]));
  const large = fitPointViewport(bounds([0, 20.1, -10, 10]), [1e9, 0], { width: 16384, height: 16384 });
  assert.deepEqual(large, bounds([999999989.95, 1000000010.05, -10, 10]));
  const scaleError = Math.abs(20.1 / (large.xMax - large.xMin) - 1);
  assert.ok(scaleError > 1e-9 && scaleError < 1e-8);
  assert.ok(16384 * scaleError < 0.00025);
  assert.deepEqual(fitPointViewport(large, [1e9, 0], { width: 16384, height: 16384 }), large);
  assert.throws(() => fitPointViewport(bounds([0, 20.1, -10, 10]), [1e12, 0], extent), RangeError);
  // A span-only tolerance would accept width 5 here, but the point lies at
  // 60% of that interval. A rounded midpoint can also falsely signal no-op.
  assert.throws(() => fitPointViewport(bounds([0, 5.000000000000001, -10, 10]), [2 ** 53, 0], extent), RangeError);
  assert.throws(() => fitPointViewport(bounds([2 ** 53 - 3, 2 ** 53 + 2, -10, 10]), [2 ** 53, 0], extent), RangeError);
});

test('E2.9d.1: незалежні bounds звичайної, від’ємної, несиметричної, offscreen та центрованої точки', () => {
  for (const [before, point, expected] of [
    [[-10, 10, -10, 10], [2, 4], [-8, 12, -6, 14]],
    [[-10, 10, -10, 10], [-3, -5], [-13, 7, -15, 5]],
    [[2, 14, -12, 4], [-2, 3], [-8, 4, -5, 11]],
    [[-10, 10, -10, 10], [100, 200], [90, 110, 190, 210]],
    [[2, 14, -12, 4], [8, -4], [2, 14, -12, 4]],
    [[-10, 10, -10, 10], [0.1, -0.25], [-9.9, 10.1, -10.25, 9.75]],
  ] as const) {
    const original = Object.freeze(bounds(before));
    assert.deepEqual(fitPointViewport(original, point, extent), bounds(expected));
  }
});

test('E2.9d.1: великі й малі допустимі spans без додавання endpoints або нових caps', () => {
  const a = 2 ** 1023, tiny = 2 ** -1015;
  assert.deepEqual(fitPointViewport(bounds([a, 1.5 * a, -1.5 * a, -a]), [a, -a], extent),
    bounds([0.75 * a, 1.25 * a, -1.25 * a, -0.75 * a]));
  assert.deepEqual(fitPointViewport(bounds([-tiny, tiny, -tiny, tiny]), [4 * tiny, -4 * tiny], extent),
    bounds([3 * tiny, 5 * tiny, -5 * tiny, -3 * tiny]));
});

test('E2.9d.1: overflow/collapse/rounded scale/invalid extent відхилено до dispatch для обох осей', () => {
  for (const point of [[100, 1e308], [1e308, 200], [0, 1e17], [1e17, 0], [NaN, 0], [0, Infinity]] as const) {
    const store = createDocumentStore(); const before = store.getSnapshot(); let events = 0;
    store.subscribe(() => events++);
    assert.throws(() => store.dispatch({ type: 'set-viewport', viewport: fitPointViewport(before.document.viewport, point, extent) }), RangeError);
    assert.strictEqual(store.getSnapshot(), before); assert.equal(events, 0);
  }
  assert.throws(() => fitPointViewport(bounds([-1e307, 1e307, -1e307, 1e307]), [0, Number.MAX_VALUE], extent), RangeError);
  assert.throws(() => fitPointViewport(bounds([-10, 10, -10, 10]), [0, 0], { width: 0, height: 600 }), RangeError);
  // Adjacent Float64 endpoints have no representable center, even if the
  // rounded midpoint equals one endpoint; this cannot be treated as a no-op.
  assert.throws(() => fitPointViewport(bounds([2 ** 53, 2 ** 53 + 2, -10, 10]), [2 ** 53, 0], extent), RangeError);
});

class Worker extends EventTarget {
  requests: ComputeInput[] = []; terminated = false;
  postMessage(message: ComputeInput) { this.requests.push(message); }
  terminate() { this.terminated = true; }
  reply(data: unknown) { this.dispatchEvent(new MessageEvent('message', { data })); }
  get evaluations() { return this.requests.filter((m): m is ComputeRequest => m.type === 'evaluate'); }
}
function setup(t: { after(fn: () => void): void }) {
  const store = createDocumentStore(withPrimary({ ...createEmptyDocument(), entities: [createNumericEntity({ kind: 'parameter', label: 'w', value: 3 }),
      createNumericEntity({ kind: 'input', label: 'x', value: 2 })] }, { source: '(100,200)', pointLabel: { text: 'P', visible: true } }));
  const workers: Worker[] = [], displays: PlotDisplay[] = [], frames = new Map<number, () => void>(); let id = 0;
  const scheduler = createComputationScheduler({ createWorker: () => { const w = new Worker(); workers.push(w); return w; }, maxAutomaticRestarts: 0 });
  const session = createPlotSession(store, scheduler, value => displays.push(value), {
    request(fn) { frames.set(++id, fn); return id; }, cancel(id) { frames.delete(id); },
  });
  t.after(() => session.dispose());
  const flush = () => { const callbacks = [...frames.values()]; frames.clear(); callbacks.forEach(fn => fn()); };
  const evaluator = createSnapshotEvaluator();
  async function result() {
    flush();
    const w = workers.at(-1)!;
    if (w.evaluations.length === 0) w.reply({ ...w.requests[0], type: 'ready' });
    const { snapshot, ...metadata } = w.evaluations.at(-1)!;
    const response = { ...metadata, type: 'result', ...await evaluator(snapshot, () => false) };
    w.reply(response); await Promise.resolve();
    return () => w.reply(response);
  }
  session.resize(extent.width, extent.height);
  return { store, session, frames, workers, displays, result, flush, scheduler };
}

test('E2.9d.1: accepted offscreen point → одна history/revision, поточний source/session/дані збережені', async t => {
  const { store, session, result, frames } = setup(t);
  const entity = store.getSnapshot().document.entities[0]; store.select(entity.id); store.setNumericDraft(entity.id, '-');
  assert.equal(session.canFitPoint(extent), false); await result();
  assert.equal(session.canFitPoint(extent), true);
  const before = store.getSnapshot(); let events = 0; store.subscribe(() => events++);
  assert.equal(session.fitPoint(extent), true);
  const after = store.getSnapshot();
  assert.deepEqual(after.document, { ...before.document, viewport: bounds([90, 110, 190, 210]) });
  assert.deepEqual(after.versions, { ...before.versions, viewportRevision: 1 });
  assert.deepEqual(after.history, { undoDepth: 1, redoDepth: 0, transactionActive: false });
  assert.deepEqual(after.session, before.session); assert.equal(events, 1); assert.equal(frames.size, 1);
  assert.equal(session.fitPoint(extent), false);
  store.setExpressionSource('(101,201)'); store.undo();
  assert.deepEqual(store.getSnapshot().document, withPrimary({ ...before.document }, { source: '(101,201)' }));
  store.redo(); assert.deepEqual(store.getSnapshot().document, withPrimary({ ...after.document }, { source: '(101,201)' }));
});

test('E2.9d.1: центрована точка з redo — no-op snapshot/revisions/публікації/Worker/rAF', async t => {
  const { store, session, result, workers, frames, scheduler } = setup(t);
  await result(); session.fitPoint(extent); await result();
  store.dispatch({ type: 'set-point-label', label: { text: 'changed', visible: true } }); store.undo();
  const before = store.getSnapshot(), traffic = workers[0].requests.length, publication = scheduler.getSnapshot();
  assert.equal(before.history.redoDepth, 1);
  for (let i = 0; i < 3; i++) assert.equal(session.fitPoint(extent), false);
  assert.strictEqual(store.getSnapshot(), before); assert.strictEqual(scheduler.getSnapshot(), publication);
  assert.equal(frames.size, 0); assert.equal(workers[0].requests.length, traffic);
  store.redo(); assert.equal(store.getSnapshot().document.pointLabel.text, 'changed');
});

test('E2.9d.1 refinement: дробовий fit атомарний, undo/redo точні, повторний no-op не витрачає Worker і redo', async t => {
  const { store, session, result, workers, frames, scheduler } = setup(t);
  const original = bounds([-0.1, 0.2, -0.1, 0.2]);
  store.replaceDocument(withPrimary({ ...store.getSnapshot().document, viewport: original }, { source: '(1,2)' }));
  await result(); const before = store.getSnapshot();
  assert.equal(session.fitPoint(extent), true);
  const fitted = store.getSnapshot();
  assert.deepEqual(fitted.document, { ...before.document, viewport: bounds([0.85, 1.15, 1.85, 2.15]) });
  assert.deepEqual(fitted.versions, { ...before.versions, viewportRevision: 1 });
  assert.deepEqual(fitted.history, { undoDepth: 1, redoDepth: 0, transactionActive: false });
  await result();
  store.dispatch({ type: 'set-point-label', label: { text: 'redo fraction', visible: true } }); store.undo();
  const saved = store.getSnapshot(), traffic = workers[0].requests.length, publication = scheduler.getSnapshot();
  for (let i = 0; i < 3; i++) assert.equal(session.fitPoint(extent), false);
  assert.strictEqual(store.getSnapshot(), saved); assert.strictEqual(scheduler.getSnapshot(), publication);
  assert.equal(frames.size, 0); assert.equal(workers[0].requests.length, traffic);
  store.redo(); assert.equal(store.getSnapshot().document.pointLabel.text, 'redo fraction');
  store.undo(); store.undo(); assert.deepEqual(store.getSnapshot().document.viewport, original);
  store.redo(); assert.deepEqual(store.getSnapshot().document.viewport, fitted.document.viewport);
  assert.equal(store.getSnapshot().document.expressionSource, '(1,2)');
});

test('E2.9d.1: execution-time source/extent/revisions/epoch fences, hidden/transaction/curve/error/dispose guards', async t => {
  const { store, session, result, workers, frames } = setup(t);
  const old = await result();
  const blocked = (size = extent) => {
    const before = store.getSnapshot();
    assert.equal(session.canFitPoint(size), false); assert.equal(session.fitPoint(size), false);
    assert.strictEqual(store.getSnapshot(), before);
  };
  store.beginTransaction(); blocked(); store.cancelTransaction(); assert.equal(session.canFitPoint(extent), true);
  store.dispatch({ type: 'set-expression-visible', visible: false }); blocked(); store.undo();
  assert.equal(session.canFitPoint(extent), true);
  blocked({ width: 801, height: 600 }); // Actual DOM extent changed before ResizeObserver.
  session.resize(801, 600); blocked(); old(); await Promise.resolve(); blocked();
  session.resize(800, 600); blocked(); await result();
  store.setExpressionSource('(3,5)'); blocked(); old(); await Promise.resolve(); blocked();
  store.setExpressionSource('(100,200)'); blocked(); await result();
  for (const entity of store.getSnapshot().document.entities) {
    store.dispatch({ type: 'set-values', values: [{ id: entity.id, value: 4 }] }); blocked(); await result();
  }
  store.dispatch({ type: 'set-viewport', viewport: bounds([-20, 20, -20, 20]) }); blocked(); old(); await Promise.resolve(); blocked(); await result();
  store.replaceDocument(store.getSnapshot().document); blocked(); old(); await Promise.resolve(); blocked(); await result();
  assert.equal(session.canFitPoint(extent), true);
  old(); await Promise.resolve(); assert.equal(session.canFitPoint(extent), true);
  assert.equal(session.fitPoint(extent), true); assert.deepEqual(store.getSnapshot().document.viewport, bounds([80, 120, 180, 220]));
  for (const source of ['x', '1+', '']) {
    store.setExpressionSource(source); blocked(); if (source) { await result(); blocked(); }
  }
  session.dispose(); blocked(); assert.ok(workers.every(w => w.terminated)); assert.equal(frames.size, 0);
});

test('E2.9d.1: accepted numeric result із неможливими bounds атомарно відхиляється без Worker', async t => {
  const { store, session, result, workers, frames } = setup(t);
  store.setExpressionSource('(100,10^{308})'); await result();
  assert.equal(session.canFitPoint(extent), true);
  const before = store.getSnapshot(), traffic = workers[0].requests.length;
  assert.throws(() => session.fitPoint(extent), /збереження масштабу/);
  assert.strictEqual(store.getSnapshot(), before); assert.equal(frames.size, 0); assert.equal(workers[0].requests.length, traffic);
});
