import assert from 'node:assert/strict';
import test from 'node:test';
import { createCalculatorRuntime } from '../../src/calculator/dependencies.ts';
import { createFitEvaluator } from '../../src/workers/fit-evaluate.ts';
import { createFitExecutor } from '../../src/workers/fit-executor.ts';
import { decodeFitEstimate, isFitResponse, matchesFitRequest } from '../../src/workers/fit-protocol.ts';
import type { FitResult } from '../../src/workers/fit-protocol.ts';
import { isFitWorkerInput, isFitWorkerResponse, matchesFitWorkerRequest } from '../../src/workers/fit-worker-protocol.ts';
import type { FitWorkerResponse } from '../../src/workers/fit-worker-protocol.ts';
import { fitCurveViewport } from '../../src/plot/fit-curve.ts';
import { fitCancel, fitRequest } from '../fixtures/fit.ts';

const init = { type: 'fit-init', protocol: 1, purpose: 'fit', sessionId: 'fit-session' } as const;
const pause = () => new Promise<void>(resolve => setTimeout(resolve, 1));
async function until(check: () => boolean) {
  for (let n = 0; n < 2000 && !check(); n++) await pause();
  assert.ok(check(), 'очікувана подія Worker');
}
function endpoint(factory = createFitEvaluator, post?: (m: FitWorkerResponse) => void) {
  const messages: FitWorkerResponse[] = [];
  const handle = createFitExecutor(m => { post?.(m); messages.push(structuredClone(m)); }, factory);
  handle(init);
  return { handle, messages, next: async () => {
    await until(() => messages.some(m => m.type === 'fit-result' || m.type === 'fit-cancelled' || m.type === 'fit-task-fault'));
    return messages.find(m => m.type === 'fit-result' || m.type === 'fit-cancelled' || m.type === 'fit-task-fault')!;
  } };
}
async function result(source: string, customize?: (r: ReturnType<typeof fitRequest>) => void): Promise<FitResult> {
  const r = fitRequest(source); customize?.(r);
  const e = endpoint(); e.handle(r);
  const m = await e.next(); assert.equal(m.type, 'fit-result');
  assert.ok(matchesFitRequest(m, r)); return m;
}

test('f.1: незалежні числа, authoritative definitions, Y-offscreen і preparation failures', async () => {
  for (const [source, bounds] of [['2x+1', [-3, 5]], ['x^2', [0, 4]], ['7', [7, 7]]] as const) {
    const m = await result(source);
    assert.equal(m.result.status, 'estimated');
    if (m.result.status !== 'estimated') continue;
    assert.ok(m.result.bounds[0] <= bounds[0] && m.result.bounds[1] >= bounds[1]);
    assert.ok(m.result.bounds[1] - m.result.bounds[0] <= bounds[1] - bounds[0] + 0.2);
    assert.deepEqual(m.result.sampleBounds, bounds);
  }
  const m = await result('f(x)', r => { r.snapshot.rows = [{ id: 'a', source: 'a=2' }, { id: 'f', source: 'f(t)=a*t+1' }]; });
  const offscreen = await result('f(x)', r => {
    r.snapshot.rows = JSON.parse(JSON.stringify(m.snapshot.rows)); r.snapshot.viewport.yMin = 100; r.snapshot.viewport.yMax = 200;
  });
  assert.equal(offscreen.result.status, 'estimated');
  if (m.result.status === 'estimated' && offscreen.result.status === 'estimated') assert.deepEqual(m.result.bounds, offscreen.result.bounds);
  assert.equal((await result('\\sqrt{x}', r => { r.snapshot.viewport.xMax = r.snapshot.interval.xMax = -1; })).result.status, 'empty-domain');
  for (const source of ['q+x', '(2,4)', 'x+', 'x=2']) assert.equal((await result(source)).result.status, 'preparation-failed', source);
  const cyclic = await result('a*x', r => { r.snapshot.rows = [{ id: 'a', source: 'a=b' }, { id: 'b', source: 'b=a' }]; });
  assert.equal(cyclic.result.status, 'preparation-failed');
});

test('f.1: singleton лише з math-підстави, передавання до d й строгий wire guard', async () => {
  for (const [source, basis, value] of [['7', 'independent-of-x', 7], ['f(3)', 'independent-of-x', 10],
    ['\\sqrt{x}', 'singleton-domain', 0]] as const) {
    const m = await result(source, r => {
      if (source === 'f(3)') r.snapshot.rows = [{ id: 'f', source: 'f(t)=t^2+1' }];
      if (basis === 'singleton-domain') r.snapshot.viewport.xMax = r.snapshot.interval.xMax = 0;
    });
    assert.equal(m.result.status, 'estimated'); assert.equal(m.singleton?.basis, basis); assert.equal(m.singleton?.value, value);
    const estimate = decodeFitEstimate(m.result, m.snapshot)!;
    const fitted = fitCurveViewport(m.snapshot.viewport, estimate, m.snapshot.extent, { kind: 'singleton', value });
    assert.equal(fitted.status, 'candidate');
    if (fitted.status === 'candidate') { assert.equal(fitted.viewport.yMin, value - 0.55); assert.equal(fitted.viewport.yMax, value + 0.55); }
    assert.ok(isFitResponse(structuredClone(m)));
    assert.equal(isFitResponse({ ...m, singleton: { ...m.singleton, value: Infinity } }), false);
    assert.equal(isFitResponse({ ...m, singleton: { ...m.singleton, extra: 1 } }), false);
    assert.equal(isFitResponse({ ...m, singleton: { basis: 'equal-probes', value } }), false);
  }
  for (const source of ['0*x', 'x-x', '10^{-12}x', 'f(x)']) {
    const m = await result(source, r => { if (source === 'f(x)') r.snapshot.rows = [{ id: 'f', source: 'f(t)=7' }]; });
    assert.equal(m.result.status, 'estimated'); assert.equal(m.singleton, undefined, source);
  }
  const failure = await result('q');
  assert.equal(isFitResponse({ ...failure, singleton: { basis: 'independent-of-x', value: 0 } }), false);
});

test('f.1: snapshot захоплено до yield, preparation рівно один раз, той самий runtime без кешу', async () => {
  const runtime = createCalculatorRuntime(); let preparations = 0, probes = 0;
  const e = endpoint(() => createFitEvaluator({ ...runtime,
    prepareExplicitCurve: (...args) => { preparations++; return runtime.prepareExplicitCurve(...args); },
    evaluateExplicitCurve: (...args) => { probes++; return runtime.evaluateExplicitCurve(...args); },
  }));
  const r = fitRequest('a*x'); r.snapshot.rows = [{ id: 'a', source: 'a=2' }];
  const captured = structuredClone(r); e.handle(r);
  r.snapshot.rows[0].source = 'a=99'; r.snapshot.curve.source = 'q'; r.snapshot.limits.sampling.maxEvaluations = 1;
  const m = await e.next(); assert.equal(m.type, 'fit-result'); assert.ok(matchesFitRequest(m, captured));
  assert.equal(preparations, 1); assert.ok(probes >= 3);
  e.messages.length = 0;
  const next = fitRequest('a*x', 'next'); next.snapshot.rows = [{ id: 'a', source: 'a=3' }]; e.handle(next);
  const second = await e.next(); assert.equal(second.type, 'fit-result'); assert.equal(preparations, 2);
  if (second.type === 'fit-result' && second.result.status === 'estimated') assert.deepEqual(second.result.sampleBounds, [-6, 6]);
});

test('f.1: єдиний deadline звужує preparation й не поновлюється перед c', async t => {
  const runtime = createCalculatorRuntime();
  const prepared = runtime.prepareExplicitCurve({ id: 'curve', source: 'x' }); assert.ok(prepared.ok);
  let clock = 0, preparationCalls = 0;
  t.mock.method(performance, 'now', () => clock);
  const r = fitRequest('x'); r.snapshot.limits.sampling.maxTimeMs = 40;
  const evaluation = createFitEvaluator({ ...runtime, prepareExplicitCurve: (_curve, _rows, limits) => {
    preparationCalls++; assert.equal(limits!.maxTimeMs, 35); assert.equal(limits!.maxDocumentTimeMs, 35);
    assert.equal(limits!.maxNodes, r.snapshot.limits.preparation.maxNodes);
    clock = 45; return prepared;
  }, evaluateExplicitCurve: () => { assert.fail('deadline не дозволяє point call'); } });
  const pending = evaluation(r.snapshot, () => false); clock = 5;
  const m = await pending; assert.equal(preparationCalls, 1); assert.equal(m!.result.status, 'budget-exhausted');
  if (m!.result.status === 'budget-exhausted') { assert.equal(m!.result.reason, 'time'); assert.equal(m!.result.stats.evaluations, 0); }
  clock = 0; const expired = evaluation(r.snapshot, () => false); clock = 41;
  assert.equal((await expired)!.result.status, 'preparation-failed'); assert.equal(preparationCalls, 1);
});

test('f.1: усі знижені sampling caps, preparation cap й незмінний echoed snapshot', async () => {
  for (const [key, cap] of [['maxEvaluations', 1], ['maxIntervals', 1], ['maxVertices', 1], ['maxDepth', 1]] as const) {
    const m = await result('x-x', r => { r.snapshot.accuracy.absoluteTolerance = 1e-30; r.snapshot.limits.sampling[key] = cap; });
    assert.equal(m.result.status, 'budget-exhausted'); assert.equal(m.snapshot.limits.sampling[key], cap);
  }
  const m = await result('x+x', r => { r.snapshot.limits.preparation.maxNodes = 1; });
  assert.equal(m.result.status, 'preparation-failed');
  const point = await result('x+x', r => { r.snapshot.limits.preparation.maxOperations = 1; });
  assert.equal(point.result.status, 'budget-exhausted');
  if (point.result.status === 'budget-exhausted') assert.equal(point.result.reason, 'point-budget');
});

test('f.1: один active, без pending; чужі cancel не діють, точний ack і повтор', async () => {
  const runtime = createCalculatorRuntime(); let probes = 0;
  const e = endpoint(() => createFitEvaluator({ ...runtime, evaluateExplicitCurve: (...args) => {
    probes++; return runtime.evaluateExplicitCurve(...args);
  } }));
  const r = fitRequest('x-x'); r.snapshot.accuracy.absoluteTolerance = 1e-30; r.snapshot.limits.sampling.maxChunkEvaluations = 1;
  e.handle(r); await until(() => probes > 0);
  for (const key of ['sessionId', 'requestId', 'intentId', 'documentEpoch', 'mathRevision', 'inputRevision', 'viewportRevision'] as const) {
    const foreign = fitCancel(r);
    if (typeof foreign[key] === 'string') (foreign as unknown as Record<string, unknown>)[key] += '-other';
    else (foreign as unknown as Record<string, unknown>)[key] = (foreign[key] as number) + 1;
    e.handle(foreign);
  }
  for (let n = 0; n < 50; n++) e.handle(fitRequest('2x+1', `busy-${n}`));
  assert.equal(e.messages.filter(m => m.type === 'fit-task-fault' && m.code === 'busy').length, 50);
  assert.equal(e.messages.some(m => m.type === 'fit-cancelled'), false);
  const previous = probes; await until(() => probes > previous);
  e.handle(fitCancel(r)); e.handle(fitCancel(r));
  await until(() => e.messages.some(m => m.type === 'fit-cancelled'));
  assert.equal(e.messages.filter(m => m.type === 'fit-cancelled').length, 1);
  const ack = e.messages.find(m => m.type === 'fit-cancelled'); assert.ok(matchesFitRequest(ack, r));
  e.messages.length = 0; e.handle(fitCancel(r)); assert.equal(e.messages.length, 0);
  e.handle(fitRequest('2x+1', 'after-cancel')); const next = await e.next(); assert.equal(next.type, 'fit-result');
  assert.equal(e.messages.filter(m => m.type === 'fit-result').length, 1);
});

test('f.1: ранній cancel; runtime, invalid-result, startup і postMessage failures не стають empty', async () => {
  const early = endpoint(); const r = fitRequest(); early.handle(r); early.handle(fitCancel(r));
  assert.equal((await early.next()).type, 'fit-cancelled');
  for (const factory of [() => async () => { throw new Error('runtime'); },
    () => async () => ({ result: { status: 'empty-domain' } } as never)]) {
    const e = endpoint(factory); e.handle(r); const m = await e.next();
    assert.equal(m.type, 'fit-task-fault'); assert.ok(matchesFitWorkerRequest(m, r));
    if (m.type === 'fit-task-fault') {
      assert.equal(m.code, 'runtime-error');
      for (const key of ['sessionId', 'requestId', 'intentId', 'documentEpoch', 'mathRevision', 'inputRevision', 'viewportRevision'] as const) {
        const foreign: Record<string, unknown> = { ...m, [key]: typeof m[key] === 'number' ? Number(m[key]) + 1 : `${m[key]}-other` };
        assert.ok(isFitWorkerResponse(foreign)); assert.equal(matchesFitWorkerRequest(foreign, r), false);
      }
    }
  }
  let failed = false;
  const transport = endpoint(createFitEvaluator, m => { if (m.type === 'fit-result' && !failed) { failed = true; throw new Error('clone/transport'); } });
  transport.handle(r); assert.equal((await transport.next()).type, 'fit-task-fault');
  transport.messages.length = 0; transport.handle(fitRequest('2x+1', 'after-transport-fault'));
  assert.equal((await transport.next()).type, 'fit-result');
  const startup = endpoint(() => { throw new Error('startup'); });
  assert.deepEqual(startup.messages, [{ ...init, type: 'fit-fault', code: 'startup-error' }]);
});

test('f.1: строгі startup/fault guards і повідомлення до init/з іншою purpose', async () => {
  const r = fitRequest(), { snapshot: _, ...id } = r;
  const messages = [init, { ...init, type: 'fit-ready' }, { ...init, type: 'fit-fault', code: 'protocol-error' },
    { ...id, type: 'fit-task-fault', code: 'runtime-error' }];
  for (const m of messages) {
    const guard = m.type === 'fit-init' ? isFitWorkerInput : isFitWorkerResponse;
    assert.ok(guard(m)); assert.ok(guard(structuredClone(m)));
    for (const bad of [{ ...m, extra: 1 }, { ...m, protocol: 2 }, { ...m, purpose: 'plot' }, { ...m, sessionId: '' },
      { ...m, sessionId: 'x'.repeat(129) }, { ...m, code: 'other' }]) assert.equal(guard(bad), false);
    for (const key of Object.keys(m)) { const bad = { ...m } as Record<string, unknown>; delete bad[key]; assert.equal(guard(bad), false, key); }
  }
  const evil = Object.defineProperty({}, 'type', { get() { assert.fail('accessor'); }, enumerable: true });
  const cycle: Record<string, unknown> = {}; cycle.self = cycle;
  for (const v of [evil, cycle, new Date(), new Proxy({}, { getPrototypeOf() { throw Error(); } })]) {
    assert.equal(isFitWorkerInput(v), false); assert.equal(isFitWorkerResponse(v), false);
  }
  const output: FitWorkerResponse[] = [], handle = createFitExecutor(m => output.push(m));
  handle(r); assert.equal(output[0].type, 'fit-fault'); handle(init); handle(init);
  handle({ ...r, purpose: 'plot' }); handle({ ...r, sessionId: 'other' });
  assert.equal(output.filter(m => m.type === 'fit-ready').length, 1);
  handle(r); await until(() => output.some(m => m.type === 'fit-result'));
});
