import { withPrimary } from '../fixtures/document.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPlotSession } from '../../src/plot/session.ts';
import type { PlotDisplay } from '../../src/plot/session.ts';
import { clipSegments } from '../../src/plot/clip.ts';
import { createDocumentStore, createEmptyDocument, createNumericEntity } from '../../src/state/index.ts';
import { createComputationScheduler } from '../../src/workers/scheduler.ts';
import { createSnapshotEvaluator } from '../../src/workers/evaluate.ts';
import type { ComputeInput, ComputeRequest } from '../../src/workers/protocol.ts';

const V = { xMin: -10, xMax: 10, yMin: -10, yMax: 10 };
const N = { xMin: -5, xMax: 5, yMin: -5, yMax: 5 };
class Worker extends EventTarget {
  requests: ComputeInput[] = []; terminated = false;
  postMessage(m: ComputeInput) { this.requests.push(m); }
  terminate() { this.terminated = true; }
  reply(data: unknown) { this.dispatchEvent(new MessageEvent('message', { data })); }
  ready() { this.reply({ ...this.requests[0], type: 'ready' }); }
  get evaluations() { return this.requests.filter((m): m is ComputeRequest => m.type === 'evaluate'); }
}
const evaluate = createSnapshotEvaluator();
function setup(t: { after(fn: () => void): void }, source: string, recover = false) {
  const store = createDocumentStore(withPrimary({ ...createEmptyDocument(), viewport: V, entities: [createNumericEntity({ kind: 'parameter', label: 'a', value: 1 }), createNumericEntity({ kind: 'input', label: 'b', value: 2 })] }, { source: source }));
  const workers: Worker[] = [], displays: PlotDisplay[] = [], frames = new Map<number, () => void>(); let sequence = 0;
  const scheduler = createComputationScheduler({ createWorker: () => { const w = new Worker(); workers.push(w); return w; }, maxAutomaticRestarts: recover ? 1 : 0 });
  const session = createPlotSession(store, scheduler, d => displays.push(d), {
    request(fn) { frames.set(++sequence, fn); return sequence; }, cancel(id) { frames.delete(id); },
  }, { readExtent: () => ({ width: 800, height: 600 }) });
  t.after(() => session.dispose()); session.resize(800, 600);
  const flush = () => { const pending = [...frames.values()]; frames.clear(); pending.forEach(f => f()); };
  async function respond(w = workers.at(-1)!, request = w.evaluations.at(-1)!) {
    const { snapshot, ...metadata } = request;
    const reply = { ...metadata, type: 'result', ...await evaluate(snapshot, () => false) };
    w.reply(reply); await Promise.resolve(); return () => w.reply(reply);
  }
  const render = async () => { flush(); const w = workers.at(-1)!; if (!w.evaluations.length) w.ready(); return respond(); };
  return { store, scheduler, session, workers, displays, frames, flush, respond, render, current: () => displays.at(-1)! };
}

for (const source of ['(2,4)', 'x']) test(`preview ${source}: exact accepted fence, origin numbers, memo, Fit and history/rollback/lock`, async t => {
  const h = setup(t, source); const duplicate = await h.render(); const accepted = h.current();
  const before = h.store.getSnapshot(), pub = h.scheduler.getSnapshot();
  h.store.dispatch({ type: 'set-viewport', viewport: N });
  const preview = h.current().preview!;
  assert.ok(preview); assert.equal(h.current().phase, 'waiting');
  assert.equal(h.current().point, undefined); assert.equal(h.current().curve, undefined);
  assert.equal(h.session.canFitPoint({ width: 800, height: 600 }), false); assert.equal(h.session.canFitCurve(), false);
  assert.equal(h.session.fitPoint({ width: 800, height: 600 }), false);
  assert.equal((await h.session.fitCurve({} as never)).status, 'unavailable');
  assert.strictEqual(h.scheduler.getSnapshot(), pub); // before submit the scheduler still has old current
  if (preview.kind === 'point') assert.strictEqual(preview.point, accepted.point);
  else assert.deepEqual(preview.segments.flatMap(s => s).map(p => p[1] - p[0]), preview.segments.flatMap(s => s).map(() => 0));
  const traffic = h.workers[0].requests.length;
  h.store.dispatch({ type: 'set-curve-label', label: { text: 'latest', visible: true } });
  h.store.dispatch({ type: 'set-point-style', style: { ...h.current().pointStyle, size: 9 } });
  h.store.dispatch({ type: 'set-expression-visible', visible: false });
  assert.strictEqual(h.current().preview, preview); assert.equal(h.current().visible, false);
  assert.equal(h.workers[0].requests.length, traffic);
  h.store.dispatch({ type: 'set-expression-visible', visible: true });
  duplicate(); await Promise.resolve(); assert.strictEqual(h.current().preview, preview);
  // Multiple viewport frames reuse origin, even after clipping everything away.
  h.store.dispatch({ type: 'set-viewport', viewport: { xMin: 30, xMax: 40, yMin: 30, yMax: 40 } });
  h.store.dispatch({ type: 'set-viewport', viewport: N });
  assert.strictEqual(h.current().preview!.origin, preview.origin);
  if (preview.kind === 'curve') assert.deepEqual((h.current().preview as typeof preview).segments, preview.segments);
  const history = h.store.getSnapshot().history;
  const token = h.session.viewportGestures.begin(() => {}); assert.ok(token);
  h.session.viewportGestures.preview(token, { xMin: -4, xMax: 6, yMin: -4, yMax: 6 });
  h.session.viewportLock.setLocked(true); // full rollback, current source, no new undo
  assert.deepEqual(h.store.getSnapshot().document.viewport, N);
  assert.deepEqual(h.store.getSnapshot().history, history);
  assert.ok(h.current().preview); h.store.undo(); assert.ok(h.current().preview); h.store.redo();
  assert.ok(h.current().preview); assert.equal(h.session.canFitPoint({ width: 800, height: 600 }), false);
  h.session.viewportLock.setLocked(false); await h.render();
  assert.equal(h.current().preview, undefined);
  assert.equal(h.session.canFitPoint({ width: 800, height: 600 }), source.startsWith('('));
  assert.equal(h.session.canFitCurve(), source === 'x');
  assert.equal(h.store.getSnapshot().document.expressionSource, before.document.expressionSource);
});

for (const fence of ['source-return', 'extent-return', 'epoch', 'math', 'input', 'retry', 'restart', 'cancel', 'error', 'dispose'] as const) {
  test(`preview hard invalidation ${fence}: before rAF, no resurrection or stale acceptance`, async t => {
    const h = setup(t, '(2,4)'); const duplicate = await h.render();
    h.store.dispatch({ type: 'set-viewport', viewport: N }); assert.ok(h.current().preview);
    switch (fence) {
      case 'source-return': h.store.setExpressionSource('(3,5)'); h.store.setExpressionSource('(2,4)'); break;
      case 'extent-return': h.session.resize(900, 600); h.session.resize(800, 600); break;
      case 'epoch': h.store.replaceDocument(h.store.getSnapshot().document); break;
      case 'math': case 'input': h.store.dispatch({ type: 'set-values', values: [{ id: h.store.getSnapshot().document.entities[fence === 'math' ? 0 : 1].id, value: 7 }] }); break;
      case 'retry': h.session.retry(); break;
      case 'restart': h.scheduler.restart(); break;
      case 'cancel': h.scheduler.cancel(); break;
      case 'error': h.workers[0].dispatchEvent(new Event('error')); break;
      case 'dispose': h.session.dispose(); break;
    }
    if (fence === 'dispose') {
      const count = h.displays.length; duplicate(); h.flush(); await Promise.resolve(); assert.equal(h.displays.length, count); return;
    }
    assert.equal(h.current().preview, undefined); assert.equal(h.current().point, undefined);
    duplicate(); await Promise.resolve(); assert.equal(h.current().point, undefined); assert.equal(h.current().preview, undefined);
    h.store.dispatch({ type: 'set-point-label', label: { text: 'must not resurrect', visible: true } });
    h.store.dispatch({ type: 'set-viewport', viewport: V });
    assert.equal(h.current().preview, undefined);
    if (!['restart', 'cancel', 'error'].includes(fence)) { await h.render(); assert.ok(h.current().point); }
  });
}

test('preview recovery: revoke immediately, retain latest pending submit and accept recovered current result', async t => {
  const h = setup(t, 'x', true); await h.render();
  h.store.dispatch({ type: 'set-viewport', viewport: N }); h.flush();
  h.workers[0].dispatchEvent(new Event('error'));
  assert.equal(h.current().preview, undefined); assert.match(h.current().message, /Відновлення/);
  await Promise.resolve(); h.workers[1].ready(); await h.respond(); assert.ok(h.current().curve);
  h.store.dispatch({ type: 'set-viewport', viewport: V }); assert.ok(h.current().preview);
  h.session.retry(); await h.render(); assert.ok(h.current().curve);
});

test('preview settled promise cannot resurrect geometry after same-target restart before continuation', async t => {
  const h = setup(t, 'x'); h.flush(); const w = h.workers[0]; w.ready();
  const request = w.evaluations[0], { snapshot, ...metadata } = request;
  const reply = { ...metadata, type: 'result', ...await evaluate(snapshot, () => false) };
  w.reply(reply); h.scheduler.restart(); await Promise.resolve();
  assert.equal(h.current().curve, undefined); assert.equal(h.current().preview, undefined);
  h.store.dispatch({ type: 'set-viewport', viewport: N }); assert.equal(h.current().preview, undefined);
});

test('clipping: independent literal X/Y intersections, gaps, exit/reentry, immutable origin and extreme differences', () => {
  const v = { ...N, width: 800, height: 600 };
  const origin = Object.freeze([Object.freeze([[-10, -10] as const, [0, 0] as const, [10, 10] as const]),
    Object.freeze([[-8, 2] as const, [-6, 2] as const])]);
  assert.deepEqual(clipSegments(origin, v), [[[-5, -5], [0, 0], [5, 5]]]);
  assert.deepEqual(origin[0][0], [-10, -10]);
  assert.deepEqual(clipSegments([[[-4, 0], [-2, 10], [0, 0], [2, 10], [4, 0]]], v),
    [[[-4, 0], [-3, 5]], [[-1, 5], [0, 0], [1, 5]], [[3, 5], [4, 0]]]);
  assert.deepEqual(clipSegments([[[-1e308, -1e308], [1e308, 1e308]]], v), [[[-5, -5], [5, 5]]]);
  assert.deepEqual(clipSegments([[[-8, 0], [-6, 0]], [[6, 0], [8, 0]]], v), []);
});

test('partial origin gaps persist; new X/Y are not extrapolated; accepted empty terminates prior preview', async t => {
  const h = setup(t, '1/x'); await h.render(); const old = h.current().curve!;
  h.store.dispatch({ type: 'set-viewport', viewport: N }); const preview = h.current().preview!;
  assert.equal(preview.kind, 'curve'); if (preview.kind !== 'curve') return;
  assert.strictEqual(preview.gaps, old.gaps); assert.strictEqual(preview.diagnostics, old.diagnostics);
  assert.equal(preview.partial, old.status !== 'sampled');
  assert.ok(preview.segments.every(s => s.every(p => Math.sign(p[0]) === Math.sign(s[0][0]))));
  h.store.dispatch({ type: 'set-viewport', viewport: { xMin: 100, xMax: 200, yMin: 10, yMax: 20 } });
  assert.deepEqual((h.current().preview as typeof preview).segments, []);
  await h.render(); assert.equal(h.current().preview, undefined); assert.deepEqual(h.current().curve!.segments, []);
  h.store.dispatch({ type: 'set-viewport', viewport: V }); assert.deepEqual((h.current().preview as typeof preview).segments, []);
});

test('source edit during preview gesture: rollback keeps current source and cannot revive original base', async t => {
  const h = setup(t, 'x'); await h.render();
  const token = h.session.viewportGestures.begin(() => {}); assert.ok(token);
  h.session.viewportGestures.preview(token, N); assert.ok(h.current().preview);
  h.store.setExpressionSource('x+1'); assert.equal(h.current().preview, undefined);
  h.session.viewportGestures.cancel(token);
  assert.equal(h.store.getSnapshot().document.expressionSource, 'x+1');
  assert.deepEqual(h.store.getSnapshot().document.viewport, V); assert.equal(h.current().preview, undefined);
  assert.equal(h.store.getSnapshot().history.undoDepth, 0);
  await h.render(); assert.ok(h.current().curve);
});

test('recovery before latest coalesced submit cannot lose the new target frame', async t => {
  const h = setup(t, 'x', true); await h.render();
  h.store.dispatch({ type: 'set-viewport', viewport: N }); h.flush(); // active held request
  h.store.dispatch({ type: 'set-viewport', viewport: V }); // newer UI target, no submit yet
  h.workers[0].dispatchEvent(new Event('error'));
  assert.equal(h.current().preview, undefined); assert.equal(h.frames.size, 1);
  await Promise.resolve();
  await h.render(); assert.ok(h.current().curve); assert.deepEqual(h.current().viewport, { ...V,width:800,height:600 });
});

test('terminal Worker failure before newest submit revokes preview without presenting an old-target error as current', async t => {
  const h = setup(t, 'x'); await h.render();
  h.store.dispatch({ type:'set-viewport',viewport:N }); h.flush();
  h.store.dispatch({ type:'set-viewport',viewport:V }); assert.ok(h.current().preview);
  h.workers[0].dispatchEvent(new Event('error'));
  assert.equal(h.current().preview, undefined); assert.equal(h.current().phase, 'waiting');
  assert.equal(h.frames.size, 1);
  h.flush(); await Promise.resolve(); assert.equal(h.current().phase, 'error');
  h.session.retry(); await h.render(); assert.ok(h.current().curve);
});

test('a failed ticket continuation cannot invalidate a same-target explicit retry', async t => {
  const h = setup(t, 'x'); await h.render();
  h.store.dispatch({ type:'set-viewport',viewport:N }); h.flush();
  h.workers[0].dispatchEvent(new Event('error')); // error completion queued, not yet continued
  h.session.retry(); await h.render();
  assert.equal(h.current().phase, 'ready'); assert.ok(h.current().curve);
  h.store.dispatch({ type:'set-viewport',viewport:V }); assert.ok(h.current().preview);
});
