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
    resizeContainer(w: number, h: number, css: boolean) { assert.deepEqual([w, h, css], [800, 600, true]); },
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
  store.replaceDocument({ ...createEmptyDocument(), expressionSource: 'x^2', viewport }); flush();
  const epoch = workers[2].evaluations.at(-1)!; assert.equal(epoch.documentEpoch, 1);
  session.dispose(); session.dispose(); assert.ok(workers[2].terminated);
  const finalCount = displays.length; store.setExpressionSource('x'); session.resize(800, 600); flush();
  assert.equal(displays.length, finalCount); assert.equal(frames.size, 0);
});
