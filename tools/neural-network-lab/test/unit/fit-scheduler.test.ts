import assert from 'node:assert/strict';
import test from 'node:test';
import { ComputeEngine } from '@cortex-js/compute-engine';
import { createCalculatorRuntime } from '../../src/calculator/dependencies.ts';
import { createFitScheduler } from '../../src/workers/fit-scheduler.ts';
import type { FitCompletion, FitSchedulerOptions } from '../../src/workers/fit-scheduler.ts';
import { createFitEvaluator } from '../../src/workers/fit-evaluate.ts';
import { createFitExecutor } from '../../src/workers/fit-executor.ts';
import { matchesFitRequest } from '../../src/workers/fit-protocol.ts';
import { fitIdentity, isFitWorkerResponse } from '../../src/workers/fit-worker-protocol.ts';
import type { FitWorkerInput } from '../../src/workers/fit-worker-protocol.ts';
import type { FitWorkerResponse } from '../../src/workers/fit-worker-protocol.ts';
import type { FitRequest, FitResult } from '../../src/workers/fit-protocol.ts';
import { fitRequest, type Mutable } from '../fixtures/fit.ts';

// Actual f.1 maths, captured before fake lifecycle clocks. No synthetic success payloads.
const numeric = (await createFitEvaluator()(fitRequest().snapshot, () => false))!;
const versions = (mathRevision = 2) => ({ documentEpoch: 1, mathRevision, inputRevision: 3, viewportRevision: 4 });
const snapshot = () => fitRequest().snapshot;
const response = (r: FitRequest): Mutable<FitResult> => structuredClone({ ...r, type: 'fit-result', ...numeric }) as Mutable<FitResult>;
const ack = (r: FitRequest) => ({ ...fitIdentity(r), type: 'fit-cancelled' });
const fault = (r: FitRequest) => ({ ...fitIdentity(r), type: 'fit-task-fault', code: 'runtime-error' });
function current(done: FitCompletion) {
  assert.equal(done.status, 'current');
  if (done.status !== 'current') throw new Error('expected current');
  assert.equal(done.publication.result.status, 'estimated');
  if (done.publication.result.status === 'estimated') assert.deepEqual(done.publication.result.sampleBounds, [-3, 5]);
  return done.publication;
}
class FakeWorker extends EventTarget {
  requests: FitWorkerInput[] = [];
  terminations = 0;
  listeners = new Map<string, Set<EventListenerOrEventListenerObject>>();
  captured: { type: string; listener: EventListenerOrEventListenerObject }[] = [];
  postMessage(message: FitWorkerInput) { this.requests.push(structuredClone(message)); }
  terminate() { this.terminations++; }
  override addEventListener(type: string, listener: EventListenerOrEventListenerObject | null) {
    if (listener) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type)!.add(listener); this.captured.push({ type, listener });
    }
    super.addEventListener(type, listener);
  }
  override removeEventListener(type: string, listener: EventListenerOrEventListenerObject | null) {
    if (listener) this.listeners.get(type)?.delete(listener);
    super.removeEventListener(type, listener);
  }
  get countListeners() { return [...this.listeners.values()].reduce((n, s) => n + s.size, 0); }
  get jobs() { return this.requests.filter((r): r is FitRequest => r.type === 'fit-request'); }
  get cancels() { return this.requests.filter(r => r.type === 'fit-cancel'); }
  ready() { this.reply({ ...this.requests[0], type: 'fit-ready' }); }
  reply(data: unknown) { this.dispatchEvent(new MessageEvent('message', { data: structuredClone(data) })); }
  late(data: unknown) {
    for (const { type, listener } of this.captured) {
      const event = type === 'message' ? new MessageEvent('message', { data: structuredClone(data) }) : new Event(type);
      if (typeof listener === 'function') listener(event); else listener.handleEvent(event);
    }
  }
}
function harness(options: FitSchedulerOptions = {}) {
  const workers: FakeWorker[] = [];
  const scheduler = createFitScheduler({ createWorker: () => { const w = new FakeWorker(); workers.push(w); return w; }, ...options });
  return { scheduler, workers, submit: (n = 2) => scheduler.submit(snapshot(), versions(n), `intent-${n}`) };
}

test('f.2: startup latest-only, immutable capture всіх даних і stable publication', async t => {
  const h = harness(); t.after(() => h.scheduler.dispose());
  const first = h.submit();
  const input = snapshot(), v = versions(3);
  const ticket = h.scheduler.submit(input, v, 'latest');
  input.curve.source = 'q'; input.viewport.yMax = 99; input.extent.width = 900;
  input.limits.sampling.maxDepth = 1; v.mathRevision = 999;
  assert.equal((await first.completion).status, 'superseded');
  assert.equal(h.workers[0].jobs.length, 0);
  h.workers[0].ready(); const request = h.workers[0].jobs[0];
  assert.deepEqual(request.snapshot, snapshot()); assert.equal(request.mathRevision, 3); assert.equal(request.intentId, 'latest');
  h.workers[0].reply(response(request)); const publication = current(await ticket.completion);
  assert.ok(Object.isFrozen(publication.snapshot.limits.sampling)); assert.ok(Object.isFrozen(publication.result));
  assert.throws(() => { (publication.snapshot.extent as { width: number }).width = 1; }, TypeError);
  const state = h.scheduler.getSnapshot(); h.workers[0].reply(response(request)); h.workers[0].reply(fault(request));
  assert.equal(h.scheduler.getSnapshot(), state);
});

test('f.2: burst 100, один active/latest pending, один cancel, tickets рівно раз і latest-only', async t => {
  const h = harness(); t.after(() => h.scheduler.dispose());
  const publications: string[] = [];
  h.scheduler.subscribe(() => { const s = h.scheduler.getSnapshot(); if (s.phase === 'current') publications.push(s.publication.requestId); });
  const first = h.submit(); h.workers[0].ready();
  const tickets = Array.from({ length: 100 }, (_, n) => h.submit(n + 3));
  const counts = new Map<string, number>();
  for (const ticket of [first, ...tickets]) void ticket.completion.then(() => counts.set(ticket.requestId, (counts.get(ticket.requestId) ?? 0) + 1));
  for (const ticket of [first, ...tickets.slice(0, -1)]) assert.equal((await ticket.completion).status, 'superseded');
  const w = h.workers[0]; assert.equal(w.jobs.length, 1); assert.equal(w.cancels.length, 1);
  assert.deepEqual(w.cancels[0], { ...fitIdentity(w.jobs[0]), type: 'fit-cancel' });
  w.reply(ack(w.jobs[0])); assert.equal(w.jobs.length, 2); assert.equal(w.jobs[1].requestId, tickets.at(-1)!.requestId);
  w.reply(ack(w.jobs[0])); w.reply(response(w.jobs[0])); w.reply(fault(w.jobs[0]));
  assert.equal(h.scheduler.getSnapshot().phase, 'waiting');
  w.reply(response(w.jobs[1])); current(await tickets.at(-1)!.completion);
  w.reply(response(w.jobs[1])); h.scheduler.cancel(); h.scheduler.restart(); h.scheduler.dispose(); await Promise.resolve();
  assert.deepEqual(publications, [tickets.at(-1)!.requestId]);
  assert.equal(counts.size, 101); assert.ok([...counts.values()].every(n => n === 1));
});

test('f.2: identity fences result/ack/fault, foreign purpose, unsolicited ack і duplicate ready не вимикають watchdog', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = harness({ watchdogMs: 100, maxAutomaticRestarts: 0 }); t.after(() => h.scheduler.dispose());
  const first = h.submit(); const w = h.workers[0]; w.ready();
  const r = w.jobs[0];
  const waiting = h.scheduler.getSnapshot();
  w.reply(ack(r)); assert.equal(h.scheduler.getSnapshot(), waiting); // No cancel sent.
  const latest = h.submit(3);
  for (const key of ['sessionId', 'requestId', 'intentId', 'documentEpoch', 'mathRevision', 'inputRevision', 'viewportRevision'] as const) {
    for (const m of [response(r), ack(r), fault(r)]) {
      const wrong = { ...m, [key]: typeof m[key] === 'number' ? Number(m[key]) + 1 : `${m[key]}-foreign` };
      assert.ok(isFitWorkerResponse(wrong)); w.reply(wrong);
    }
  }
  for (const m of [response(r), ack(r), fault(r)]) w.reply({ ...m, purpose: 'interactive' });
  w.ready(); assert.equal(w.jobs.length, 1); assert.equal(w.terminations, 0);
  t.mock.timers.tick(99); assert.equal(h.scheduler.getSnapshot().phase, 'waiting');
  t.mock.timers.tick(1);
  assert.equal((await first.completion).status, 'superseded');
  const done = await latest.completion; assert.equal(done.status, 'error');
  if (done.status === 'error') assert.equal(done.failure.code, 'watchdog');
  assert.equal(w.countListeners, 0); assert.equal(w.terminations, 1);
});

test('f.2: unsolicited ack у reentrant observer до cancel не звільняє slot; delayed result може завершити cancelled active', async t => {
  const h = harness(); t.after(() => h.scheduler.dispose());
  const first = h.submit(); const w = h.workers[0]; w.ready();
  h.scheduler.subscribe(() => { if (!w.cancels.length) w.reply(ack(w.jobs[0])); });
  const latest = h.submit(3);
  assert.equal(w.jobs.length, 1); assert.equal(w.cancels.length, 1);
  w.reply(response(w.jobs[0])); assert.equal(w.jobs.length, 2);
  w.reply(ack(w.jobs[0])); w.reply(response(w.jobs[1]));
  current(await latest.completion); assert.equal((await first.completion).status, 'superseded');
});

for (const [name, mutate] of Object.entries({
  source: (r: Mutable<FitResult>) => { r.snapshot.curve.source = '2*x+1'; },
  id: (r: Mutable<FitResult>) => { r.snapshot.curve.id = 'other'; },
  rows: (r: Mutable<FitResult>) => { r.snapshot.rows = [{ id: 'a', source: 'a=2' }]; },
  order: (r: Mutable<FitResult>) => { r.snapshot.rows.reverse(); },
  viewport: (r: Mutable<FitResult>) => { r.snapshot.viewport.yMax = 9; },
  extent: (r: Mutable<FitResult>) => { r.snapshot.extent.width++; },
  preparation: (r: Mutable<FitResult>) => { r.snapshot.limits.preparation.maxOperations--; },
  sampling: (r: Mutable<FitResult>) => { r.snapshot.limits.sampling.maxDepth--; },
  accuracy: (r: Mutable<FitResult>) => {
    r.snapshot.accuracy.absoluteTolerance = 0.2;
    if (r.result.status === 'estimated') r.result.accuracy.absoluteTolerance = r.result.tolerance = 0.2;
  },
  coverage: (r: Mutable<FitResult>) => { if (r.result.status === 'estimated') (r.result as { coverageComplete: boolean }).coverageComplete = false; },
})) test(`f.2: active snapshot/outcome ${name} не приймається як current`, async t => {
  const h = harness({ maxAutomaticRestarts: 0 }); t.after(() => h.scheduler.dispose());
  const s = snapshot(); s.rows = [{ id: 'a', source: 'a=2' }, { id: 'b', source: 'b=3' }];
  const ticket = h.scheduler.submit(s, versions(), 'snapshot'); const w = h.workers[0]; w.ready();
  const m = response(w.jobs[0]); mutate(m); w.reply(m);
  const done = await ticket.completion; assert.equal(done.status, 'error');
  if (done.status === 'error') assert.equal(done.failure.code, 'malformed-response');
  assert.equal(w.terminations, 1);
});

test('f.2: bounded replay лише latest повного snapshot; успіх/restart/cancel не поновлюють lifetime budget', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = harness({ watchdogMs: 100 }); t.after(() => h.scheduler.dispose());
  const first = h.submit(); const w = h.workers[0]; w.ready();
  const latest = h.submit(3); const old = response(w.jobs[0]);
  t.mock.timers.tick(100);
  const replacing = h.submit(4); await Promise.resolve();
  assert.equal((await first.completion).status, 'superseded'); assert.equal((await latest.completion).status, 'superseded');
  assert.equal(h.workers.length, 2); const recovered = h.workers[1]; recovered.ready();
  assert.deepEqual(recovered.jobs[0].snapshot, snapshot()); assert.equal(recovered.jobs[0].requestId, replacing.requestId);
  assert.equal(recovered.jobs[0].intentId, 'intent-4'); assert.notEqual(recovered.jobs[0].sessionId, w.jobs[0].sessionId);
  w.late(old); recovered.reply(response(recovered.jobs[0])); current(await replacing.completion);
  h.scheduler.cancel(); h.scheduler.restart();
  const hang = h.submit(5); h.workers[2].ready(); t.mock.timers.tick(100); await Promise.resolve();
  assert.equal((await hang.completion).status, 'error'); assert.equal(h.workers.length, 3);
  h.scheduler.cancel(); const refused = await h.submit(6).completion;
  assert.equal(refused.status, 'error'); if (refused.status === 'error') assert.equal(refused.failure.code, 'recovery-required');
  h.scheduler.restart(); const retry = h.submit(7); h.workers[3].ready();
  h.workers[3].reply(response(h.workers[3].jobs[0])); current(await retry.completion);
});

test('f.2: чужий I та signed-zero snapshot з реальними узгодженими outcomes відхилені', async () => {
  for (const signedZero of [false, true]) {
    const h = harness({ maxAutomaticRestarts: 0 });
    const s = snapshot();
    if (signedZero) s.interval.xMin = s.viewport.xMin = -0;
    const ticket = h.scheduler.submit(s, versions(), 'interval'); const w = h.workers[0]; w.ready();
    const r = structuredClone(w.jobs[0]) as Mutable<FitRequest>;
    r.snapshot.interval.xMin = r.snapshot.viewport.xMin = signedZero ? 0 : -1;
    const outcome = await createFitEvaluator()(r.snapshot, () => false);
    const foreign = { ...r, type: 'fit-result', ...outcome };
    assert.ok(isFitWorkerResponse(foreign)); w.reply(foreign);
    const done = await ticket.completion; assert.equal(done.status, 'error');
    if (done.status === 'error') assert.equal(done.failure.code, 'malformed-response');
    h.scheduler.dispose();
  }
});

for (const [source, code] of Object.entries({ constructor: 'constructor', 'init-post': 'post-message',
  'request-post': 'post-message', 'cancel-post': 'post-message', error: 'worker-error', messageerror: 'message-error',
  startup: 'startup-timeout', malformed: 'malformed-response', protocol: 'malformed-response',
  'startup-fault': 'startup-error', runtime: 'runtime-error', busy: 'worker-busy' })) {
  test(`f.2: ${source} explicit failure, cleanup та ручний restart`, async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    let broken = true;
    const workers: FakeWorker[] = [];
    const scheduler = createFitScheduler({ maxAutomaticRestarts: 0, startupTimeoutMs: 50, createWorker: () => {
      if (broken && source === 'constructor') throw new Error('constructor');
      const w = new FakeWorker(); workers.push(w); const post = w.postMessage.bind(w);
      w.postMessage = m => {
        if (broken && m.type === ({ 'init-post': 'fit-init', 'request-post': 'fit-request', 'cancel-post': 'fit-cancel' } as Record<string, string>)[source]) throw new Error('post');
        post(m);
      }; return w;
    } }); t.after(() => scheduler.dispose());
    let ticket = scheduler.submit(snapshot(), versions(), 'failure'); const w = workers[0];
    if (!['constructor', 'init-post', 'startup', 'startup-fault', 'protocol'].includes(source)) w.ready();
    if (source === 'cancel-post') ticket = scheduler.submit(snapshot(), versions(3), 'latest');
    if (source === 'error' || source === 'messageerror') w.dispatchEvent(new Event(source));
    if (source === 'startup') t.mock.timers.tick(50);
    if (source === 'malformed') w.reply({ type: 'fit-result' });
    if (source === 'startup-fault' || source === 'protocol') w.reply({ ...w.requests[0], type: 'fit-fault', code: source === 'protocol' ? 'protocol-error' : 'startup-error' });
    if (source === 'runtime' || source === 'busy') w.reply({ ...fault(w.jobs[0]), code: source === 'busy' ? 'busy' : 'runtime-error' });
    const done = await ticket.completion; assert.equal(done.status, 'error');
    if (done.status === 'error') assert.equal(done.failure.code, code);
    assert.ok(workers.every(w => w.terminations === 1 && w.countListeners === 0));
    broken = false; scheduler.restart(); const retry = scheduler.submit(snapshot(), versions(), 'retry');
    const next = workers.at(-1)!; next.ready(); next.reply(response(next.jobs[0])); current(await retry.completion);
  });
}

test('f.2: startup timeout/constructor recovery bounded; заміна з recovery observer та dispose queued microtask', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const maxAutomaticRestarts of [0, 1, 2]) {
    let attempts = 0;
    const failing = createFitScheduler({ maxAutomaticRestarts, createWorker: () => { attempts++; throw new Error('constructor'); } });
    const dead = failing.submit(snapshot(), versions(), 'dead');
    assert.equal((await dead.completion).status, 'error'); assert.equal(attempts, maxAutomaticRestarts + 1); failing.dispose();
  }
  for (const action of ['cancel', 'restart', 'dispose'] as const) {
    const h = harness({ startupTimeoutMs: 10 });
    const ticket = h.submit(); t.mock.timers.tick(10); h.scheduler[action](); await Promise.resolve();
    assert.equal((await ticket.completion).status, { cancel: 'cancelled', restart: 'restarted', dispose: 'disposed' }[action]);
    assert.equal(h.workers.length, 1); t.mock.timers.tick(60_000); h.scheduler.dispose();
  }
  const h = harness({ startupTimeoutMs: 10 }); t.after(() => h.scheduler.dispose());
  let replacement: ReturnType<typeof h.submit> | undefined;
  h.scheduler.subscribe(() => {
    const s = h.scheduler.getSnapshot();
    if (s.phase === 'waiting' && s.recovery && !replacement) replacement = h.submit(3);
  });
  const ticket = h.submit(); t.mock.timers.tick(10); await Promise.resolve();
  assert.equal((await ticket.completion).status, 'superseded'); assert.equal(h.workers.length, 2);
  const w = h.workers[1]; w.ready(); w.reply(response(w.jobs[0])); current(await replacement!.completion);
});

test('f.2: cancel/restart/dispose при startup, active/pending; late callbacks та timers fenced', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const ready of [false, true]) for (const action of ['cancel', 'restart', 'dispose'] as const) {
    const h = harness(); const first = h.submit(); const w = h.workers[0];
    if (ready) w.ready();
    const latest = h.submit(3); const old = ready ? response(w.jobs[0]) : { ...w.requests[0], type: 'fit-ready' };
    h.scheduler[action](); const state = h.scheduler.getSnapshot();
    assert.equal((await first.completion).status, 'superseded');
    assert.equal((await latest.completion).status, { cancel: 'cancelled', restart: 'restarted', dispose: 'disposed' }[action]);
    w.late(old); t.mock.timers.tick(60_000); await Promise.resolve(); assert.equal(h.scheduler.getSnapshot(), state);
    assert.equal(w.terminations, 1); assert.equal(w.countListeners, 0); assert.equal(h.workers.length, 1);
    if (action === 'dispose') assert.equal((await h.submit(4).completion).status, 'disposed');
    else { const retry = h.submit(4); h.workers[1].ready(); h.workers[1].reply(response(h.workers[1].jobs[0])); current(await retry.completion); }
    h.scheduler.dispose(); h.scheduler.dispose(); assert.ok(h.workers.every(w => w.terminations === 1 && w.countListeners === 0));
  }
});

test('f.2: reentrant/throwing observers, unsubscribe, current→submit, disposal during publication', async () => {
  for (const action of ['cancel', 'restart', 'dispose', 'submit'] as const) {
    const h = harness(); let once = false, replacement: ReturnType<typeof h.submit> | undefined;
    h.scheduler.subscribe(() => { throw new Error('observer'); });
    h.scheduler.subscribe(() => { if (!once) { once = true; if (action === 'submit') replacement = h.submit(3); else h.scheduler[action](); } });
    const ticket = h.submit();
    assert.equal((await ticket.completion).status, { cancel: 'cancelled', restart: 'restarted', dispose: 'disposed', submit: 'superseded' }[action]);
    if (replacement) { const w = h.workers[0]; w.ready(); assert.equal(w.jobs.length, 1); w.reply(response(w.jobs[0])); current(await replacement.completion); }
    else assert.equal(h.workers.length, 0);
    h.scheduler.dispose();
  }
  const h = harness(); let calls = 0, next: ReturnType<typeof h.submit> | undefined;
  const off = h.scheduler.subscribe(() => { calls++; }); off();
  h.scheduler.subscribe(() => { if (h.scheduler.getSnapshot().phase === 'current' && !next) next = h.submit(3); });
  const first = h.submit(); const w = h.workers[0]; w.ready(); w.reply(response(w.jobs[0]));
  current(await first.completion); assert.equal(w.jobs.length, 2); h.scheduler.dispose();
  assert.equal((await next!.completion).status, 'disposed'); assert.equal(calls, 0);
});

test('f.2: dispose з current/recovery observer термінальний та зупиняє решту callbacks', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const phase of ['current', 'recovery']) {
    const h = harness({ watchdogMs: 10 }); let lateObservers = 0;
    h.scheduler.subscribe(() => {
      const s = h.scheduler.getSnapshot();
      if (s.phase === 'current' || (s.phase === 'waiting' && s.recovery)) h.scheduler.dispose();
    });
    h.scheduler.subscribe(() => { if (h.scheduler.getSnapshot().phase === 'disposed') lateObservers++; });
    const ticket = h.submit(); const w = h.workers[0]; w.ready();
    if (phase === 'current') w.reply(response(w.jobs[0])); else t.mock.timers.tick(10);
    await Promise.resolve(); const done = await ticket.completion;
    assert.equal(done.status, phase === 'current' ? 'current' : 'disposed');
    assert.equal(h.scheduler.getSnapshot().phase, 'disposed'); assert.equal(lateObservers, 0);
    w.late(response(w.jobs[0])); t.mock.timers.tick(60_000); await Promise.resolve();
    assert.equal(h.workers.length, 1); assert.equal(w.terminations, 1); assert.equal(w.countListeners, 0);
  }
});

test('f.2: invalid public data fences active/recovery, без getter/Worker; options guards', async t => {
  const h = harness(); t.after(() => h.scheduler.dispose());
  for (const invalid of [new Proxy(snapshot(), {}), { get curve() { throw new Error('getter'); } }, { ...snapshot(), extent: { width: NaN, height: 1 } }]) {
    const done = await h.scheduler.submit(invalid as FitRequest['snapshot'], versions(), 'bad').completion;
    assert.equal(done.status, 'error'); if (done.status === 'error') assert.equal(done.failure.code, 'invalid-request');
  }
  assert.equal(h.workers.length, 0);
  const first = h.submit(); h.workers[0].ready();
  const invalid = await h.scheduler.submit(snapshot(), versions(), '').completion;
  assert.equal((await first.completion).status, 'superseded'); assert.equal(invalid.status, 'error');
  const retry = h.submit(3); h.workers[1].ready(); h.workers[1].reply(response(h.workers[1].jobs[0])); current(await retry.completion);
  for (const options of [{ startupTimeoutMs: 0 }, { watchdogMs: 60_001 }, { maxAutomaticRestarts: 3 }, { watchdogMs: NaN }, { maxAutomaticRestarts: 0.5 }]) {
    assert.throws(() => createFitScheduler(options), RangeError);
  }
});

test('f.2: mathematical outcomes залишаються current без transport recovery', async t => {
  const h = harness(); t.after(() => h.scheduler.dispose());
  for (const [source, expected] of [['q+x', 'preparation-failed'], ['\\sqrt{x}', 'empty-domain'], ['x-x', 'budget-exhausted']]) {
    const s = snapshot(); s.curve.source = source;
    if (expected === 'empty-domain') s.interval.xMax = s.viewport.xMax = -1;
    if (expected === 'budget-exhausted') { s.limits.sampling.maxEvaluations = 1; s.accuracy.absoluteTolerance = 1e-30; }
    const ticket = h.scheduler.submit(s, versions(), source); const w = h.workers[0]; if (!w.jobs.length) w.ready();
    const r = w.jobs.at(-1)!; const outcome = await createFitEvaluator()(r.snapshot, () => false);
    w.reply({ ...r, type: 'fit-result', ...outcome });
    const done = await ticket.completion; assert.equal(done.status, 'current');
    if (done.status === 'current') assert.equal(done.publication.result.status, expected);
    assert.equal(w.terminations, 0); assert.equal(h.workers.length, 1);
  }
});

test('i: preparation deadline після restart зберігає typed identity; наступний job має власний deadline без recovery', async t => {
  const runtime = createCalculatorRuntime();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let clock = 0, expirePreparation = true, points = 0;
  t.mock.method(performance, 'now', () => clock);
  const parse = ComputeEngine.prototype.parse;
  t.mock.method(ComputeEngine.prototype, 'parse', function (this: ComputeEngine, ...args: Parameters<typeof parse>) {
    const value = Reflect.apply(parse, this, args);
    // Час спливає після справжнього parsing, до чинного preparation gate.
    if (expirePreparation) clock += 1001;
    return value;
  });
  const preparationCaps: unknown[] = [];
  const evaluate = createFitEvaluator({ ...runtime, prepareExplicitCurve: (curve, rows, limits) => {
    preparationCaps.push({ real: limits?.maxTimeMs, document: limits?.maxDocumentTimeMs });
    return runtime.prepareExplicitCurve(curve, rows, limits);
  }, evaluateExplicitCurve: (...args) => { points++; return runtime.evaluateExplicitCurve(...args); } });
  const h = harness(); t.after(() => h.scheduler.dispose());
  const old = h.submit(), retired = h.workers[0]; retired.ready();
  h.scheduler.restart(); assert.equal((await old.completion).status, 'restarted');
  assert.equal(retired.terminations, 1); assert.equal(retired.countListeners, 0);
  const failed = h.submit(), worker = h.workers[1], messages: FitWorkerResponse[] = [];
  const endpoint = createFitExecutor(m => { messages.push(structuredClone(m)); worker.reply(m); }, () => evaluate);
  endpoint(worker.requests[0]);
  async function run(request: FitRequest) {
    endpoint(request); clock += 5;
    // Лише виконуємо заплановані fake tasks/microtasks; endpoint викликано один раз.
    for (let n = 0; n < 100 && !messages.some(m => m.type === 'fit-result' && m.requestId === request.requestId); n++) {
      t.mock.timers.tick(0); await Promise.resolve();
    }
    const m = messages.find(m => m.type === 'fit-result' && m.requestId === request.requestId);
    assert.ok(m?.type === 'fit-result', 'endpoint має завершити один job'); return m;
  }
  const request = worker.jobs[0], timeout = await run(request);
  assert.notEqual(request.sessionId, retired.jobs[0].sessionId);
  assert.ok(matchesFitRequest(timeout, request)); assert.deepEqual(timeout.snapshot, snapshot());
  assert.deepEqual(timeout.result, { status: 'preparation-failed',
    diagnostic: { code: 'time-budget', message: 'Перевищено час обчислення.' } });
  assert.equal(points, 0); assert.deepEqual(preparationCaps, [{ real: 1000, document: 1495 }]);
  const done = await failed.completion; assert.equal(done.status, 'current');
  if (done.status === 'current') assert.deepEqual(done.publication, timeout);
  t.mock.timers.tick(60_000); assert.equal(h.workers.length, 2); assert.equal(worker.terminations, 0);
  assert.equal(h.scheduler.getSnapshot().phase, 'current');
  expirePreparation = false; clock += 1501; // Пізніше за весь deadline першого job.
  const next = h.submit(3), nextRequest = worker.jobs[1], waiting = h.scheduler.getSnapshot();
  assert.notEqual(nextRequest.requestId, request.requestId);
  worker.reply(timeout); retired.late(response(retired.jobs[0]));
  assert.equal(h.scheduler.getSnapshot(), waiting);
  const success = await run(nextRequest);
  assert.ok(matchesFitRequest(success, nextRequest)); current(await next.completion);
  assert.equal(success.result.status, 'estimated'); assert.equal(points, 3);
  assert.deepEqual(preparationCaps, [{ real: 1000, document: 1495 }, { real: 1000, document: 1495 }]);
  const accepted = h.scheduler.getSnapshot(); worker.reply(timeout); t.mock.timers.tick(60_000);
  assert.equal(h.scheduler.getSnapshot(), accepted); assert.equal(h.workers.length, 2);
  h.scheduler.dispose();
  assert.ok(h.workers.every(w => w.terminations === 1 && w.countListeners === 0));
});
