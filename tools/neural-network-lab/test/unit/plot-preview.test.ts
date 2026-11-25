import { withPrimary } from '../fixtures/document.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPlotSession } from '../../src/plot/session.ts';
import type { PlotDisplay } from '../../src/plot/session.ts';
import { createReserveLane } from '../../src/plot/reserve.ts';
import { clipSegments } from '../../src/plot/clip.ts';
import { createDocumentStore, createEmptyDocument, createNumericEntity } from '../../src/state/index.ts';
import { createMathItem } from '../../src/state/items.ts';
import { copyFeatureBinding, featureSource } from '../../src/math/analysis/feature-binding.ts';
import type { CalculatorDocument, CalculatorResult } from '../../src/calculator/dependencies.ts';
import { createComputationScheduler } from '../../src/workers/scheduler.ts';
import { createSnapshotEvaluator } from '../../src/workers/evaluate.ts';
import { evaluateReserve } from '../../src/workers/reserve-evaluate.ts';
import type { ComputeInput, ComputeRequest } from '../../src/workers/protocol.ts';
import type { PlotGeometry } from '../../src/workers/protocol.ts';
import type { ReserveRequest } from '../../src/workers/reserve-protocol.ts';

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
class ReserveWorker extends EventTarget {
  request!: ReserveRequest;
  terminated = 0;
  listeners = new Map<string,EventListenerOrEventListenerObject | null>();
  addEventListener(type:string, listener:EventListenerOrEventListenerObject | null) {
    this.listeners.set(type,listener);
    super.addEventListener(type,listener);
  }
  removeEventListener(type:string, listener:EventListenerOrEventListenerObject | null) {
    assert.strictEqual(this.listeners.get(type),listener);
    this.listeners.delete(type);
    super.removeEventListener(type,listener);
  }
  postMessage(request: ReserveRequest) { this.request = structuredClone(request); }
  terminate() { assert.equal(this.listeners.size,0); this.terminated++; }
  reply(data: unknown) { this.dispatchEvent(new MessageEvent('message', { data })); }
  async response(source?: string) {
    const geometry=await evaluateReserve(this.request.snapshot);
    return { type: 'reserve-result', requestId: this.request.requestId,
      geometry:source&&geometry?{...geometry,curves:geometry.curves.filter(row=>row.source===source),
        ...(geometry.axisLines?{axisLines:geometry.axisLines.filter(line=>geometry.curves.some(row=>row.id===line.id&&row.source===source))}: {})}:geometry };
  }
}
const evaluate = createSnapshotEvaluator();
function setup(t: { after(fn: () => void): void }, source: string, recover = false, reserve = false) {
  const store = createDocumentStore(withPrimary({ ...createEmptyDocument(), viewport: V, entities: [createNumericEntity({ kind: 'parameter', label: 'a', value: 1 }), createNumericEntity({ kind: 'input', label: 'b', value: 2 })] }, { source: source }));
  const workers: Worker[] = [], reserves: ReserveWorker[] = [], displays: PlotDisplay[] = [], frames = new Map<number, () => void>(); let sequence = 0;
  const scheduler = createComputationScheduler({ createWorker: () => { const w = new Worker(); workers.push(w); return w; }, maxAutomaticRestarts: recover ? 1 : 0 });
  const session = createPlotSession(store, scheduler, d => displays.push(d), {
    request(fn) { frames.set(++sequence, fn); return sequence; }, cancel(id) { frames.delete(id); },
  }, { readExtent: () => ({ width: 800, height: 600 }) }, undefined, reserve ? () => {
    assert.ok(['ready','partial'].includes(displays.at(-1)?.phase??'')); // exact published first
    const w = new ReserveWorker(); reserves.push(w); return w;
  } : undefined);
  t.after(() => session.dispose()); session.resize(800, 600);
  const flush = () => { const pending = [...frames.values()]; frames.clear(); pending.forEach(f => f()); };
  async function respond(w = workers.at(-1)!, request = w.evaluations.at(-1)!, changeGeometry?: (g:PlotGeometry)=>PlotGeometry,
    changeResult?: (result:CalculatorResult<CalculatorDocument>)=>CalculatorResult<CalculatorDocument>) {
    const { snapshot, ...metadata } = request;
    const exact=await evaluate(snapshot, () => false);
    const reply = { ...metadata, type: 'result', ...exact,
      ...(changeResult&&exact?{result:changeResult(exact.result)}:{}),
      ...(changeGeometry&&exact?.geometry?{geometry:changeGeometry(exact.geometry)}:{}) };
    w.reply(reply); await Promise.resolve(); return () => w.reply(reply);
  }
  const render = async (changeGeometry?: (g:PlotGeometry)=>PlotGeometry,
    changeResult?: (result:CalculatorResult<CalculatorDocument>)=>CalculatorResult<CalculatorDocument>) => {
    flush(); const w = workers.at(-1)!; if (!w.evaluations.length) w.ready();
    return respond(w,undefined,changeGeometry,changeResult);
  };
  return { store, scheduler, session, workers, reserves, displays, frames, flush, respond, render, current: () => displays.at(-1)! };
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

test('reserve is visual-only during a held exact pan/zoom and survives finish until an atomic exact swap', async t => {
  const h = setup(t, 'y=1', false, true);
  h.flush(); h.workers[0].ready();
  assert.equal(h.reserves.length, 0);
  await h.respond();
  const accepted = h.current(), exact = h.scheduler.getSnapshot();
  const w = h.reserves[0], reply = await w.response();
  assert.equal(w.listeners.size,3);
  w.reply({...reply,requestId:'reserve/0'}); // wrong identity does not consume the job
  assert.equal(w.terminated, 0);
  w.reply(reply);
  assert.equal(w.terminated, 1);
  assert.strictEqual(h.current(), accepted);
  assert.strictEqual(h.scheduler.getSnapshot(), exact);
  assert.equal(h.store.getSnapshot().history.undoDepth, 0);

  const token = h.session.viewportGestures.begin(() => {})!;
  const v = {...V,xMin:-15,xMax:5};
  h.session.viewportGestures.preview(token, v);
  const preview = h.current().preview!;
  assert.equal(preview.origin.requestId, w.request.requestId);
  assert.equal(preview.kind, 'curve'); if (preview.kind !== 'curve') return;
  assert.deepEqual(preview.segments[0][0], [-15, 1]);
  assert.deepEqual(preview.segments[0].at(-1), [5, 1]);
  assert.equal(h.current().phase, 'waiting');
  assert.equal(h.current().calculation, undefined);
  assert.equal(h.current().curve, undefined);
  assert.equal(h.session.inspectionTarget(), undefined);
  assert.equal(h.session.canFitCurve(), false);
  assert.equal(h.session.shuffleContext({width:800,height:600}), undefined);
  h.flush(); // latest exact is posted while the gesture is still held
  assert.equal(h.workers[0].evaluations.length, 2);
  assert.equal(h.reserves.length, 1);
  h.session.viewportGestures.finish(token);
  assert.strictEqual(h.current().preview, preview);
  assert.equal(h.store.getSnapshot().history.undoDepth, 1);
  await h.respond();
  assert.equal(h.current().phase, 'ready');
  assert.equal(h.current().preview, undefined);
  assert.ok(h.session.inspectionTarget());

  const scale = Math.sqrt(2), zoom = {xMin:-5-10*scale,xMax:-5+10*scale,yMin:-10*scale,yMax:10*scale};
  h.store.dispatch({type:'set-viewport',viewport:zoom});
  const widened = h.current().preview;
  assert.equal(widened?.origin.requestId, w.request.requestId);
  if (widened?.kind !== 'curve') assert.fail('expected widened reserve');
  assert.equal(widened.segments[0][0][0], zoom.xMin);
  assert.equal(widened.segments[0].at(-1)?.[0], zoom.xMax);
  h.store.dispatch({type:'set-viewport',viewport:{...V,xMin:0,xMax:21}});
  assert.equal(h.current().preview?.origin.requestId.startsWith('reserve/'), false);
  h.store.dispatch({type:'set-viewport',viewport:N}); // 2× zoom-in exceeds density
  assert.equal(h.current().preview?.origin.requestId.startsWith('reserve/'), false);
});

test('in-flight reserve is terminated before latest exact; rollback/extent ABA/retry/dispose cannot deliver old replies', async t => {
  const h = setup(t, 'y=1', false, true); await h.render();
  const late = h.reserves[0], reply = await late.response();
  const alreadyQueued=late.listeners.get('message') as EventListener;
  const token = h.session.viewportGestures.begin(() => {})!;
  h.session.viewportGestures.preview(token, N);
  assert.equal(late.terminated, 1);
  h.session.viewportGestures.cancel(token);
  alreadyQueued(new MessageEvent('message',{data:reply}));
  assert.equal(h.current().preview?.origin.requestId.startsWith('reserve/'), false);
  h.flush();
  assert.equal(h.workers[0].evaluations.length, 2);
  await h.respond();
  assert.equal(h.reserves.length, 2);
  const pending = h.reserves[1], stale = await pending.response();
  h.session.resize(900, 600); h.session.resize(800, 600);
  assert.equal(pending.terminated, 1); pending.reply(stale);
  assert.equal(h.current().preview, undefined);
  await h.render();
  const retry = h.reserves[2], beforeRetry = await retry.response();
  h.session.retry();
  assert.equal(retry.terminated, 1); retry.reply(beforeRetry);
  assert.equal(h.current().preview, undefined);
  await h.render();
  const disposed = h.reserves[3], afterDispose = await disposed.response(), count = h.displays.length;
  h.session.dispose();
  assert.equal(disposed.terminated, 1); disposed.reply(afterDispose);
  assert.equal(h.displays.length, count);
});

test('no-op mouse reservation allows the same in-flight reserve to finish without losing or replaying the attempt', async t => {
  const h=setup(t,'y=1',false,true);
  await h.render();
  const w=h.reserves[0], reply=await w.response();
  const token=h.session.viewportGestures.begin(()=>{})!;
  assert.equal(w.terminated,0);
  w.reply(reply); // Accepted exact and viewport are unchanged while pointer is down.
  assert.equal(w.terminated,1);
  assert.equal(h.session.viewportGestures.finish(token),false);
  assert.equal(h.reserves.length,1);
  assert.equal(h.store.getSnapshot().history.undoDepth,0);
  h.store.dispatch({type:'set-viewport',viewport:{...V,xMin:-16,xMax:4}});
  assert.equal(h.current().preview?.origin.requestId,w.request.requestId);
  await h.render();
  assert.equal(h.reserves.length,2); // 20% left margin would not refill with the old 12.5% inset.
  const centered=h.reserves[1]; centered.reply(await centered.response());
  const scale=Math.sqrt(2);
  h.store.dispatch({type:'set-viewport',viewport:{...V,xMin:-6-10*scale,xMax:-6+10*scale}});
  assert.equal(h.current().preview?.origin.requestId,centered.request.requestId);
});

test('reserve refills missing B while retaining the usable A from a previous subset reply', async t => {
  const h=setup(t,'y=1',false,true);
  h.store.dispatch({type:'add-items',items:[createMathItem('y=2','other')]});
  await h.render();
  const a=h.reserves[0];
  assert.deepEqual(a.request.snapshot.plot.curves.map(row=>row.source).sort(),['y=1','y=2']);
  a.reply(await a.response('y=1'));
  const nearby={...V,xMin:-11,xMax:9};
  h.store.dispatch({type:'set-viewport',viewport:nearby});
  assert.equal(h.current().plots?.find(row=>row.source==='y=1')?.preview?.origin.requestId,a.request.requestId);
  await h.render();
  assert.equal(h.reserves.length,2);
  const b=h.reserves[1];
  assert.deepEqual(b.request.snapshot.plot.curves,[{id:'other',source:'y=2'}]);
  const exact=h.current(), before=h.scheduler.getSnapshot();
  b.reply(await b.response('y=2'));
  assert.strictEqual(h.current(),exact);
  assert.strictEqual(h.scheduler.getSnapshot(),before);
  h.store.dispatch({type:'set-viewport',viewport:{...V,xMin:-14,xMax:6}});
  assert.deepEqual(Object.fromEntries(h.current().plots!.map(row=>[row.source,row.preview?.origin.requestId])),
    {'y=1':a.request.requestId,'y=2':b.request.requestId});
  await h.render();
  assert.equal(h.reserves.length,2); // Both still cover the 25% inset.
});

test('speculative families cannot run before an independent ordinary curve', async t => {
  const h=setup(t,'y=x/10+[1,2]',false,true);
  h.store.dispatch({type:'add-items',items:[createMathItem('y=0','ordinary')]});
  await h.render();
  assert.deepEqual(h.reserves[0].request.snapshot.plot.curves.map(row=>row.source),['y=0','y=x/10+[1,2]']);
});

test('same-exact no-op does not retry missing reserve rows; stale subset refill cannot repopulate after source ABA', async t => {
  const h=setup(t,'y=1',false,true);
  h.store.dispatch({type:'add-items',items:[createMathItem('y=2','other')]});
  await h.render();
  const a=h.reserves[0];
  a.reply(await a.response('y=1'));
  const token=h.session.viewportGestures.begin(()=>{})!;
  assert.equal(h.session.viewportGestures.finish(token),false);
  assert.equal(h.reserves.length,1); // B was missing even before this no-op.

  h.store.dispatch({type:'set-viewport',viewport:{...V,xMin:-11,xMax:9}});
  await h.render();
  const b=h.reserves[1], stale=await b.response('y=2'), onMessage=b.listeners.get('message') as EventListener;
  h.store.setExpressionSource('y=3'); h.store.setExpressionSource('y=1');
  assert.equal(b.terminated,1);
  await h.render();
  const replacement=h.reserves[2];
  replacement.reply(await replacement.response('y=1'));
  onMessage(new MessageEvent('message',{data:stale}));
  h.store.dispatch({type:'set-viewport',viewport:{...V,xMin:-14,xMax:6}});
  assert.equal(h.current().plots?.find(row=>row.source==='y=1')?.preview?.origin.requestId,replacement.request.requestId);
  assert.equal(h.current().plots?.find(row=>row.source==='y=2')?.preview?.origin.requestId.startsWith('reserve/'),false);
});

test('a compatible reserve survives a subset refill when the latest exact row is time-partial', async t => {
  const h=setup(t,'y=1',false,true);
  h.store.dispatch({type:'add-items',items:[createMathItem('y=2','other')]});
  await h.render();
  const a=h.reserves[0];
  a.reply(await a.response('y=1'));
  h.store.dispatch({type:'set-viewport',viewport:{...V,xMin:-11,xMax:9}});
  await h.render(geometry=>({...geometry,curves:geometry.curves.map(row=>{
    if(row.source!=='y=1'||!row.result.ok||'kind' in row.result.value)return row;
    const value=row.result.value;
    return {...row,result:{ok:true,value:{...value,status:'budget-exhausted',segments:[],
      gaps:[{xMin:geometry.viewport.xMin,xMax:geometry.viewport.xMax,reason:'time'}],
      stats:{...value.stats,vertices:0}}}};
  })}));
  assert.equal(h.current().phase,'partial');
  const b=h.reserves[1];
  assert.deepEqual(b.request.snapshot.plot.curves,[{id:'other',source:'y=2'}]);
  b.reply(await b.response('y=2'));
  h.store.dispatch({type:'set-viewport',viewport:{...V,xMin:-14,xMax:6}});
  assert.deepEqual(Object.fromEntries(h.current().plots!.map(row=>[row.source,row.preview?.origin.requestId])),
    {'y=1':a.request.requestId,'y=2':b.request.requestId});
});

test('session uses proved x=1 on a wide surface during pan and ±300 zoom without promoting reserve', async t => {
  const h=setup(t,'x=1',false,true);
  h.session.resize(1902,515);
  await h.render();
  const w=h.reserves[0],reply=await w.response();
  assert.ok(reply.geometry?.axisLines?.length);
  w.reply(reply);
  const scale=Math.sqrt(2);
  for(const v of [{...V,yMin:-15,yMax:5},...([scale,1/scale].map(s=>({xMin:-10*s,xMax:10*s,yMin:-10*s,yMax:10*s})))]){
    h.store.dispatch({type:'set-viewport',viewport:v});
    assert.equal(h.current().preview?.origin.requestId,w.request.requestId);
    assert.equal(h.current().phase,'waiting');assert.equal(h.current().curve,undefined);
    assert.equal(h.current().calculation,undefined);
  }
  h.store.dispatch({type:'set-viewport',viewport:{...V,yMin:-21,yMax:-1}});
  assert.equal(h.current().preview?.origin.requestId.startsWith('reserve/'),false);
});

test('live reserve is stale-only and does not survive a changed or failed latest projected feature', async t => {
  const h=setup(t,'y=distance(P_1,(0,0))',false,true);
  const featureBinding=copyFeatureBinding({kind:'root',symbol:'P_1',sources:['roots'],interval:[-3,3],ordinal:1,expectedCount:2});
  h.store.dispatch({type:'add-items',items:[createMathItem('y=x^2-1','roots'),
    {...createMathItem(featureSource(featureBinding),'live'),featureBinding}]});
  await h.render();
  const dependent=()=>h.current().plots?.find(row=>row.source==='y=distance(P_1,(0,0))')?.preview;
  const original=h.reserves[0],reply=await original.response(), projected=original.request.snapshot.rows.find(row=>row.id==='live');
  assert.ok(projected&&!projected.featureBinding);
  assert.ok(projected.source.startsWith('P_{1}=('));
  original.reply(reply);

  const pan=(x:number)=>h.store.dispatch({type:'set-viewport',viewport:{...V,xMin:-10+x,xMax:10+x}});
  pan(-1);
  assert.equal(dependent()?.origin.requestId,original.request.requestId);
  assert.equal(h.current().calculation,undefined);
  const value={kind:'point' as const,coordinates:[2,0] as const}; // Simulate a changed exact live projection at unchanged authored rows.
  await h.render(g=>({...g,curves:g.curves.map(row=>row.id==='live'?{...row,result:{ok:true,value}}:row)}),
    exact=>exact.ok?{ok:true,value:{...exact.value,rows:exact.value.rows.map(row=>row.id==='live'?{...row,result:{ok:true,value}}:row)}}:exact);
  assert.ok(h.current().calculation?.ok);
  const newer=h.reserves[1],newReply=await newer.response(), queued=newer.listeners.get('message') as EventListener;
  assert.equal(newer.request.snapshot.rows.find(row=>row.id==='live')?.source,'P_{1}=(2,0)');
  pan(-2);
  assert.equal(dependent()?.origin.requestId.startsWith('reserve/'),false);
  assert.equal(newer.terminated,1);

  await h.render(g=>({...g,curves:g.curves.filter(row=>row.id!=='live')}),
    exact=>exact.ok?{ok:true,value:{...exact.value,rows:exact.value.rows.map(row=>row.id==='live'
      ?{...row,result:{ok:false,diagnostic:{code:'domain-error',message:'test live failure'}}}:row)}}:exact);
  assert.equal(h.current().phase,'partial');
  assert.equal(h.reserves.length,2);
  queued(new MessageEvent('message',{data:newReply}));
  pan(-3);
  assert.equal(dependent()?.origin.requestId.startsWith('reserve/'),false);
  const live=h.store.getSnapshot().document.items.find(item=>item.id==='live');
  assert.ok(live?.kind==='math');
  assert.equal(live.source,featureSource(featureBinding));
});

test('locally depth-limited reserve extends y=1/x while preserving the real pole and visible partial status', async t => {
  const h=setup(t,'y=1/x',false,true);
  await h.render();
  const w=h.reserves[0];
  assert.ok(w);
  w.reply(await w.response());
  h.store.dispatch({type:'set-viewport',viewport:{...V,xMin:-15,xMax:5}});
  const preview=h.current().preview;
  assert.equal(preview?.origin.requestId,w.request.requestId);
  if(preview?.kind!=='curve') assert.fail('expected curve');
  assert.equal(preview.partial,true);
  assert.equal(h.current().phase,'waiting');
  assert.match(h.current().message,/неуточненими ділянками/);
  assert.ok(preview.segments.some(s=>s[0][0]<=-13&&s.at(-1)![0]>=-13));
  assert.ok(preview.segments.every(s=>s.every(([x])=>x!==0&&Math.sign(x)===Math.sign(s[0][0]))));
});

test('reserve detaches all listeners on worker error, timeout and explicit cancellation', t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const workers:ReserveWorker[]=[],lane=createReserveLane(()=>{
    const w=new ReserveWorker(); workers.push(w); return w;
  });
  const rows=[{id:'row',source:'y=1'}], snapshot={rows,plot:{curves:rows,viewport:{...V,width:651,height:477}}};
  const unexpected=()=>assert.fail('failed speculation must not publish');
  lane.start(snapshot,unexpected);
  workers[0].dispatchEvent(new Event('error',{cancelable:true}));
  lane.start(snapshot,unexpected);
  t.mock.timers.tick(1800);
  lane.start(snapshot,unexpected);
  lane.cancel();
  assert.deepEqual(workers.map(w=>w.terminated),[1,1,1]);
  assert.ok(workers.every(w=>w.listeners.size===0));
});
