import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createComputationScheduler } from '../../src/workers/scheduler.ts';
import type { Completion } from '../../src/workers/scheduler.ts';
import { isComputeInput, isComputeResponse, isComputeSnapshot, isWireData, WIRE_LIMITS } from '../../src/workers/protocol.ts';
import type { ComputeInput, ComputeRequest, ComputeSnapshot, DocumentVersions } from '../../src/workers/protocol.ts';
import { createCalculatorRuntime } from '../../src/calculator/dependencies.ts';

const versions = (mathRevision = 0, documentEpoch = 1): DocumentVersions => ({ documentEpoch, mathRevision, inputRevision: 0, viewportRevision: 0 });
const snapshot = (a = 2): ComputeSnapshot => ({ rows: [
  { id: 'a', source: `a=${a}` }, { id: 'f', source: 'f(t)=t^2+a' }, { id: 'call', source: 'f(3)' },
] });
const calculator = createCalculatorRuntime();
function response(request: ComputeRequest) {
  const { snapshot: input, type: _type, ...metadata } = request;
  return { ...metadata, type: 'result', result: calculator.evaluate(input.rows, input.budget) };
}
function scalar(completion: Completion, expected: number) {
  assert.equal(completion.status, 'current');
  if (completion.status !== 'current') return;
  const result = completion.publication.result;
  assert.ok(result.ok);
  const value = result.value.rows.find(row => row.id === 'call')!.result;
  assert.ok(value.ok && value.value.kind === 'scalar');
  assert.equal(value.value.value, expected);
}
class FakeWorker extends EventTarget {
  requests: ComputeInput[] = [];
  terminations = 0;
  listeners = new Map<string, Set<EventListenerOrEventListenerObject>>();
  captured: EventListenerOrEventListenerObject[] = [];
  postMessage(message: ComputeInput) { this.requests.push(structuredClone(message)); }
  terminate() { this.terminations++; }
  override addEventListener(type: string, listener: EventListenerOrEventListenerObject | null) {
    if (listener) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type)!.add(listener);
      if (type === 'message') this.captured.push(listener);
    }
    super.addEventListener(type, listener);
  }
  override removeEventListener(type: string, listener: EventListenerOrEventListenerObject | null) {
    if (listener) this.listeners.get(type)?.delete(listener);
    super.removeEventListener(type, listener);
  }
  get countListeners() { return [...this.listeners.values()].reduce((sum, entries) => sum + entries.size, 0); }
  get evaluations() { return this.requests.filter((request): request is ComputeRequest => request.type === 'evaluate'); }
  ready() { this.reply({ ...this.requests[0], type: 'ready' }); }
  reply(data: unknown) { this.dispatchEvent(new MessageEvent('message', { data: structuredClone(data) })); }
  late(data: unknown) {
    for (const listener of this.captured) {
      const event = new MessageEvent('message', { data: structuredClone(data) });
      if (typeof listener === 'function') listener(event); else listener.handleEvent(event);
    }
  }
}
function harness(options: Parameters<typeof createComputationScheduler>[0] = {}) {
  const workers: FakeWorker[] = [];
  const scheduler = createComputationScheduler({ createWorker: () => {
    const worker = new FakeWorker(); workers.push(worker); return worker;
  }, ...options });
  return { scheduler, workers };
}

test('E2.5 protocol: повний snapshot, усі версії, diagnostics й immutable cloneable document', () => {
  const request: ComputeRequest = { type: 'evaluate', requestId: '1', sessionId: 's', ...versions(), snapshot: snapshot() };
  assert.ok(isComputeInput(request));
  assert.ok(isComputeSnapshot({ rows: [], budget: undefined }));
  assert.ok(isComputeResponse(response(request)));
  for (const mutate of [
    (doc: Record<string, any>) => { doc.rows[0].result = { ok: true, value: { kind: 'scalar', value: NaN } }; },
    (doc: Record<string, any>) => { doc.rows[0].ast = ['Invented', 1]; },
    (doc: Record<string, any>) => { doc.rows[0].parameters = 123; },
    (doc: Record<string, any>) => { doc.rows[0].kind = 'unknown'; },
    (doc: Record<string, any>) => { doc.symbols[0].kind = 'unknown'; },
  ]) {
    const malformed = structuredClone(response(request));
    assert.ok(malformed.result.ok);
    mutate(malformed.result.value);
    assert.equal(isComputeResponse(malformed), false);
  }
  const domains = { ...request, snapshot: { rows: [{ id: 'bad', source: '1/0' }, { id: 'good', source: '7' }] } };
  assert.ok(isComputeResponse(response(domains)));
  assert.ok(isComputeResponse(response({ ...request, snapshot: { rows: [{ id: 'x', source: '2' }, { id: 'x', source: '3' }] } })));
  for (const key of ['requestId', 'sessionId', 'documentEpoch', 'mathRevision', 'inputRevision', 'viewportRevision']) {
    const bad = { ...request } as Record<string, unknown>;
    delete bad[key]; assert.equal(isComputeInput(bad), false, key);
    bad[key] = -1; assert.equal(isComputeInput(bad), false, key);
  }
  for (const bad of [null, {}, { type: 'ready', sessionId: 's', protocol: 99 },
    { ...response(request), result: { ok: true, value: {} } },
    { ...response(request), result: { ok: false, diagnostic: { code: 'invented', message: 'x' } } },
    { ...response(request), result: { ok: true, value: { rows: [{ id: 'a', result: { ok: true, value: Infinity } }], symbols: [] } } }]) {
    assert.equal(isComputeResponse(bad), false);
  }
  assert.equal(isComputeInput({ type: 'cancel', requestId: '1' }), false);
});

test('E2.5 protocol: accessors/cycles/prototypes/sparse/oversize/depth/invalid budgets відхилені без getter', () => {
  const accessor = { get rows() { throw new Error('getter called'); } };
  const cyclic: unknown[] = []; cyclic.push(cyclic);
  for (const value of [accessor, cyclic, new Date(), new Map(), [1, , 2], () => 1,
    { x: 'x'.repeat(WIRE_LIMITS.maxStringUnits + 1) }, new Array(WIRE_LIMITS.maxNodes + 1).fill(0)]) {
    assert.equal(isWireData(value), false);
  }
  let deep: unknown = 0;
  for (let n = 0; n <= WIRE_LIMITS.maxDepth; n++) deep = [deep];
  assert.equal(isWireData(deep), false);
  const shared = { a: [1] }; assert.ok(isWireData([shared, shared]));
  for (const value of [{ rows: [] , budget: { maxRows: 0 } }, { rows: [], budget: { invented: 1 } },
    { rows: [], budget: { maxRows: 1001 } }, { rows: [{ id: '', source: '1' }] },
    { rows: [{ id: 'a', source: 'x'.repeat(200_001) }] }, { rows: [], patch: [] }]) assert.equal(isComputeSnapshot(value), false);
});

test('E2.5: burst має одну active й лише останню pending; кожна promise завершується', async t => {
  const { scheduler, workers } = harness(); t.after(() => scheduler.dispose());
  const seen: string[] = [];
  scheduler.subscribe(() => seen.push(scheduler.getSnapshot().phase));
  const first = scheduler.submit(snapshot(), versions()); workers[0].ready();
  const tickets = Array.from({ length: 100 }, (_, index) => scheduler.submit(snapshot(index + 3), versions(index + 1)));
  assert.equal((await first.completion).status, 'superseded');
  for (const ticket of tickets.slice(0, -1)) assert.equal((await ticket.completion).status, 'superseded');
  assert.equal(workers[0].evaluations.length, 1);
  workers[0].reply(response(workers[0].evaluations[0]));
  assert.equal(workers[0].evaluations.length, 2);
  assert.equal(workers[0].evaluations[1].requestId, tickets.at(-1)!.requestId);
  workers[0].reply(response(workers[0].evaluations[1]));
  scalar(await tickets.at(-1)!.completion, 111);
  assert.equal(seen.filter(phase => phase === 'current').length, 1);
});

test('E2.5: startup також зберігає лише latest pending; копія input та атомарний immutable snapshot', async t => {
  const { scheduler, workers } = harness(); t.after(() => scheduler.dispose());
  const old = scheduler.submit(snapshot(), versions());
  const input = structuredClone(snapshot(5));
  const latest = scheduler.submit(input, versions(1));
  (input.rows as unknown as { source: string }[])[0].source = 'a=900';
  assert.equal((await old.completion).status, 'superseded');
  workers[0].ready();
  assert.equal(workers[0].evaluations.length, 1);
  workers[0].reply(response(workers[0].evaluations[0]));
  const done = await latest.completion; scalar(done, 14);
  const state = scheduler.getSnapshot(); assert.equal(state.phase, 'current');
  if (state.phase !== 'current' || !state.publication.result.ok) return;
  const document = state.publication.result.value;
  assert.ok(Object.isFrozen(document.rows[0]));
  assert.throws(() => { (document as { rows: unknown }).rows = []; }, TypeError);
  const waiting = scheduler.submit(snapshot(6), versions(2));
  const pending = scheduler.getSnapshot(); assert.equal(pending.phase, 'waiting');
  if (pending.phase === 'waiting') assert.equal(pending.previous, state.publication);
  scheduler.cancel(); assert.equal((await waiting.completion).status, 'cancelled');
});

test('E2.5: old epoch/revisions/request/session і duplicate не звільняють active slot чи watchdog', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { scheduler, workers } = harness({ maxAutomaticRestarts: 0, watchdogMs: 100 }); t.after(() => scheduler.dispose());
  const first = scheduler.submit(snapshot(), versions()); workers[0].ready();
  const before = response(workers[0].evaluations[0]); workers[0].reply(before); scalar(await first.completion, 11);
  const next = scheduler.submit(snapshot(5), versions(1, 2));
  const request = workers[0].evaluations[1];
  const good = response(request);
  for (const key of ['documentEpoch', 'mathRevision', 'inputRevision', 'viewportRevision'] as const) workers[0].reply({ ...good, [key]: good[key] + 1 });
  workers[0].reply({ ...good, requestId: 'unknown' }); workers[0].reply({ ...good, sessionId: 'old-worker' });
  workers[0].reply(before); workers[0].ready();
  assert.equal(scheduler.getSnapshot().phase, 'waiting');
  t.mock.timers.tick(100);
  const done = await next.completion; assert.equal(done.status, 'error');
  if (done.status === 'error') assert.equal(done.failure.code, 'watchdog');
  assert.equal(workers[0].terminations, 1);
  assert.equal(workers[0].countListeners, 0);
});

test('E2.5: old 11 не повертається після 14; invalid input fences active', async t => {
  const { scheduler, workers } = harness(); t.after(() => scheduler.dispose());
  const first = scheduler.submit(snapshot(), versions()); workers[0].ready();
  const old = response(workers[0].evaluations[0]); workers[0].reply(old); scalar(await first.completion, 11);
  const next = scheduler.submit(snapshot(5), versions(1)); workers[0].reply(response(workers[0].evaluations[1])); scalar(await next.completion, 14);
  const state = scheduler.getSnapshot(); workers[0].reply(old); assert.equal(scheduler.getSnapshot(), state);
  const { snapshot: _snapshot, type: _type, ...oldMetadata } = workers[0].evaluations[0];
  workers[0].reply({ ...oldMetadata, type: 'fault', code: 'runtime-error' });
  assert.equal(scheduler.getSnapshot(), state); // Old failures cannot replace a newer successful publication either.
  const active = scheduler.submit(snapshot(), versions(2));
  const invalid = scheduler.submit({ rows: 'bad' } as unknown as ComputeSnapshot, versions(3));
  assert.equal((await active.completion).status, 'superseded'); assert.equal((await invalid.completion).status, 'error');
  workers[0].late(old); assert.equal(scheduler.getSnapshot().phase, 'error');
});

test('E2.5: uncloneable/proxy input завершується invalid-request без створення Worker', async () => {
  const { scheduler, workers } = harness();
  const proxy = new Proxy(snapshot(), {});
  const revoked = Proxy.revocable({}, {}); revoked.revoke();
  assert.equal(isWireData(revoked.proxy), false);
  for (const input of [proxy, revoked.proxy, { get rows() { throw new Error('getter'); } }]) {
    const done = await scheduler.submit(input as ComputeSnapshot, versions()).completion;
    assert.equal(done.status, 'error');
    if (done.status === 'error') assert.equal(done.failure.code, 'invalid-request');
  }
  assert.equal(workers.length, 0); scheduler.dispose();
});

test('E2.5: lifecycle під час startup або active завершує кожну ще актуальну promise', async () => {
  for (const ready of [false, true]) for (const action of ['cancel', 'restart', 'dispose'] as const) {
    const { scheduler, workers } = harness();
    const ticket = scheduler.submit(snapshot(), versions());
    if (ready) workers[0].ready();
    scheduler[action]();
    assert.equal((await ticket.completion).status, { cancel: 'cancelled', restart: 'restarted', dispose: 'disposed' }[action]);
    assert.equal(workers[0].countListeners, 0); assert.equal(workers[0].terminations, 1);
    scheduler.dispose();
  }
});

test('E2.5: cancel/restart/dispose settle active/pending, fence captured callbacks і cleanup', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const action of ['cancel', 'restart', 'dispose'] as const) {
    const { scheduler, workers } = harness();
    const active = scheduler.submit(snapshot(), versions()); workers[0].ready();
    const old = response(workers[0].evaluations[0]);
    const pending = scheduler.submit(snapshot(5), versions(1));
    scheduler[action]();
    assert.equal((await active.completion).status, 'superseded');
    assert.equal((await pending.completion).status, { cancel: 'cancelled', restart: 'restarted', dispose: 'disposed' }[action]);
    const state = scheduler.getSnapshot(); workers[0].late(old); t.mock.timers.tick(60_000);
    assert.equal(scheduler.getSnapshot(), state); assert.equal(workers.length, 1);
    assert.equal(workers[0].terminations, 1); assert.equal(workers[0].countListeners, 0);
    if (action !== 'dispose') {
      const next = scheduler.submit(snapshot(5), versions(1)); workers[1].ready();
      workers[0].late(old); workers[1].reply(response(workers[1].evaluations[0])); scalar(await next.completion, 14);
    } else assert.equal((await scheduler.submit(snapshot(), versions()).completion).status, 'disposed');
    scheduler.dispose(); scheduler.dispose(); assert.ok(workers.every(worker => worker.terminations === 1 && worker.countListeners === 0));
  }
});

test('E2.5: bounded watchdog recovery replay лише latest full snapshot; ready не скидає restart budget', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { scheduler, workers } = harness({ watchdogMs: 100 }); t.after(() => scheduler.dispose());
  const old = scheduler.submit(snapshot(), versions()); workers[0].ready();
  const latest = scheduler.submit(snapshot(5), versions(1, 2));
  t.mock.timers.tick(100); await Promise.resolve();
  assert.equal(workers.length, 2); assert.equal(workers[0].terminations, 1);
  workers[1].ready(); assert.deepEqual(workers[1].evaluations[0].snapshot, snapshot(5));
  assert.equal(workers[1].evaluations[0].requestId, latest.requestId);
  workers[1].reply(response(workers[1].evaluations[0])); scalar(await latest.completion, 14);
  assert.equal((await old.completion).status, 'superseded');
  const hang = scheduler.submit(snapshot(6), versions(2, 2)); t.mock.timers.tick(100); await Promise.resolve();
  assert.equal((await hang.completion).status, 'error'); assert.equal(workers.length, 2);
  scheduler.cancel();
  assert.equal((await scheduler.submit(snapshot(), versions()).completion).status, 'error');
  const refusal = scheduler.getSnapshot(); assert.equal(refusal.phase, 'error');
  if (refusal.phase === 'error') assert.equal(refusal.failure.code, 'recovery-required');
  scheduler.restart(); const retry = scheduler.submit(snapshot(5), versions(3, 2)); workers[2].ready();
  workers[2].reply(response(workers[2].evaluations[0])); scalar(await retry.completion, 14);
});

for (const source of ['constructor', 'init-post', 'evaluate-post', 'error', 'messageerror', 'startup-timeout', 'malformed', 'wrong-rows', 'fault'] as const) {
  test(`E2.5: ${source} controlled failure, latest settled та explicit recovery`, async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    let broken = true;
    const workers: FakeWorker[] = [];
    const scheduler = createComputationScheduler({ maxAutomaticRestarts: 0, startupTimeoutMs: 50, createWorker: () => {
      if (broken && source === 'constructor') throw new Error('constructor');
      const worker = new FakeWorker(); workers.push(worker);
      if (broken && (source === 'init-post' || source === 'evaluate-post')) {
        const post = worker.postMessage.bind(worker);
        worker.postMessage = message => { if (message.type === (source === 'init-post' ? 'init' : 'evaluate')) throw new Error('post'); post(message); };
      }
      return worker;
    } }); t.after(() => scheduler.dispose());
    const ticket = scheduler.submit(snapshot(), versions());
    const worker = workers[0];
    if (!['constructor', 'init-post', 'startup-timeout'].includes(source)) worker.ready();
    if (source === 'error' || source === 'messageerror') worker.dispatchEvent(new Event(source));
    if (source === 'startup-timeout') t.mock.timers.tick(50);
    if (source === 'malformed') worker.reply({ type: 'result' });
    if (source === 'wrong-rows') worker.reply({ ...response(worker.evaluations[0]), result: { ok: true, value: { rows: [], symbols: [] } } });
    if (source === 'fault') {
      const { snapshot: _snapshot, type: _type, ...metadata } = worker.evaluations[0];
      worker.reply({ ...metadata, type: 'fault', code: 'runtime-error' });
    }
    const done = await ticket.completion;
    assert.equal(done.status, 'error'); assert.equal(scheduler.getSnapshot().phase, 'error');
    assert.ok(workers.every(worker => worker.terminations === 1 && worker.countListeners === 0));
    broken = false; scheduler.restart();
    const retry = scheduler.submit(snapshot(5), versions(1)); const recovered = workers.at(-1)!; recovered.ready();
    recovered.reply(response(recovered.evaluations[0])); scalar(await retry.completion, 14);
  });
}

test('E2.5: repeated startup failure bounded, queued recovery fenced by dispose, throwing/reentrant subscriptions', async t => {
  let attempts = 0;
  const failing = createComputationScheduler({ createWorker: () => { attempts++; throw new Error('unavailable'); } });
  const request = failing.submit(snapshot(), versions()); await Promise.resolve();
  assert.equal((await request.completion).status, 'error'); assert.equal(attempts, 2); failing.dispose();
  const { scheduler, workers } = harness({ watchdogMs: 10 }); t.after(() => scheduler.dispose());
  t.mock.timers.enable({ apis: ['setTimeout'] });
  scheduler.subscribe(() => { throw new Error('observer'); });
  const pending = scheduler.submit(snapshot(), versions()); workers[0].ready();
  t.mock.timers.tick(10); scheduler.dispose(); await Promise.resolve();
  assert.equal((await pending.completion).status, 'disposed'); assert.equal(workers.length, 1);
  const other = harness();
  let once = false;
  other.scheduler.subscribe(() => { if (!once) { once = true; other.scheduler.cancel(); } });
  assert.equal((await other.scheduler.submit(snapshot(), versions()).completion).status, 'cancelled');
  other.scheduler.dispose();
});
