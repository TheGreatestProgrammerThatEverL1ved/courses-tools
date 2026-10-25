import assert from 'node:assert/strict';
import test from 'node:test';
import { createCalculatorRuntime } from '../../src/calculator/dependencies.ts';
import { fitCurveViewport } from '../../src/plot/fit-curve.ts';
import { CURVE_FIT_OPTIONS } from '../../src/plot/curve-fit-ui.ts';
import { estimateExplicitCurveBounds } from '../../src/plot/sampling/bounds.ts';
import { createFitEvaluator } from '../../src/workers/fit-evaluate.ts';
import { decodeFitEstimate, isFitResponse, matchesFitRequest } from '../../src/workers/fit-protocol.ts';
import { fitRequest } from '../fixtures/fit.ts';

function request(source: string) {
  const r = fitRequest(source);
  Object.assign(r.snapshot, structuredClone(CURVE_FIT_OPTIONS));
  return r;
}

for (const [source, value, rows = []] of [
  ['10', 10], ['5+5', 10], ['100/10', 10], ['20-10', 10],
  ['\\operatorname{sigmoid}(0)*20', 10], ['-(5+5)', -10], ['20-30', -10],
  ['(2+3)*(4-2)', 10], ['100/(2+3)-10', 10],
  ['f(2+3)', 10, [{ id: 'f', source: 'f(t)=2t' }]],
] as const) test(`h refinement: доведена константа ${source} → [${value - 0.55},${value + 0.55}] за UI accuracy`, async () => {
  const r = request(source); r.snapshot.rows = [...rows];
  const valueAt = await createFitEvaluator()(r.snapshot, () => false);
  assert.ok(valueAt); assert.equal(valueAt.result.status, 'estimated', source);
  if (valueAt.result.status !== 'estimated') return;
  assert.deepEqual(valueAt.singleton, { basis: 'independent-of-x', value });
  assert.deepEqual(valueAt.result.bounds, [value, value]);
  assert.deepEqual(valueAt.result.sampleBounds, [value, value]);
  assert.deepEqual(valueAt.result.residuals, [0, 0]);
  assert.equal(valueAt.result.coverageComplete, true);
  assert.ok(valueAt.result.stats.evaluations > 0 && valueAt.result.stats.evaluations <= r.snapshot.limits.sampling.maxEvaluations);
  const message = { ...r, ...valueAt, type: 'fit-result' as const };
  assert.ok(isFitResponse(message)); assert.ok(matchesFitRequest(message, r));
  const estimate = decodeFitEstimate(valueAt.result, r.snapshot)!;
  const fitted = fitCurveViewport(r.snapshot.viewport, estimate, r.snapshot.extent, { kind: 'singleton', value });
  assert.deepEqual(fitted, { status: 'candidate', viewport: { xMin: -2, xMax: 2, yMin: value - 0.55, yMax: value + 0.55 } });
});

test('h refinement: unused arguments/raw domain, singleton-domain і tiny range не стають арифметичними константами', async () => {
  for (const source of ['f(x)', 'f(1/x)', '0*x', 'x-x', '10^{-12}x']) {
    const r = request(source); r.snapshot.rows = [{ id: 'f', source: 'f(t)=10' }];
    const m = await createFitEvaluator()(r.snapshot, () => false); assert.ok(m);
    assert.equal(m.singleton, undefined, source);
    if (source === 'f(1/x)') assert.notEqual(m.result.status, 'estimated');
    if (source === '10^{-12}x') {
      assert.equal(m.result.status, 'estimated');
      if (m.result.status === 'estimated') assert.ok(m.result.bounds[0] < 0 && m.result.bounds[1] > 0);
    }
  }
  const invalid = request('f(1/0)'); invalid.snapshot.rows = [{ id: 'f', source: 'f(t)=10' }];
  const empty = await createFitEvaluator()(invalid.snapshot, () => false);
  assert.equal(empty?.result.status, 'empty-domain'); assert.equal(empty?.singleton, undefined);
  const r = request('\\sqrt{x}'); r.snapshot.viewport.xMax = r.snapshot.interval.xMax = 0;
  const m = await createFitEvaluator()(r.snapshot, () => false);
  assert.equal(m?.result.status, 'estimated'); assert.deepEqual(m?.singleton, { basis: 'singleton-domain', x: 0, value: 0 });
});

test('h refinement: константа доходить до numeric failure непредставимого viewport без збільшення accuracy', async () => {
  const r = request('10^{17}+5-5');
  const m = await createFitEvaluator()(r.snapshot, () => false);
  assert.equal(m?.result.status, 'estimated'); assert.equal(m?.singleton?.value, 1e17);
  const estimate = decodeFitEstimate(m!.result, r.snapshot)!;
  assert.deepEqual(fitCurveViewport(r.snapshot.viewport, estimate, r.snapshot.extent, { kind: 'singleton', value: 1e17 }),
    { status: 'numeric-failure', reason: 'unrepresentable' });
});

test('h refinement: empty symbols metadata не стирає x з raw tree або unused arguments', async () => {
  const runtime = createCalculatorRuntime();
  for (const source of ['x-x', 'f(1/x)']) {
    const prepared = runtime.prepareExplicitCurve({ id: 'curve', source }, [{ id: 'f', source: 'f(t)=10' }]);
    assert.ok(prepared.ok);
    const estimate = await estimateExplicitCurveBounds({ ...prepared.value, symbols: [] }, { xMin: -2, xMax: 2 },
      { absoluteTolerance: 1e-30, relativeTolerance: 0 }, { maxDepth: 2 });
    assert.notEqual(estimate.status, 'estimated', source);
  }
});

test('h refinement: constant path respects captured point caps, shared deadline та cancellation', async t => {
  const limited = request('5+5'); limited.snapshot.limits.sampling.maxEvaluations = 1;
  const failure = await createFitEvaluator()(limited.snapshot, () => false);
  assert.equal(failure?.result.status, 'budget-exhausted');
  if (failure?.result.status === 'budget-exhausted') assert.equal(failure.result.stats.evaluations, 1);
  const preparation = request('5+5'); preparation.snapshot.limits.preparation.maxNodes = 1;
  assert.equal((await createFitEvaluator()(preparation.snapshot, () => false))?.result.status, 'preparation-failed');
  const runtime = createCalculatorRuntime(); let cancelled = false, probes = 0;
  const evaluate = createFitEvaluator({ ...runtime, evaluateExplicitCurve: (...args) => {
    probes++; cancelled = true; return runtime.evaluateExplicitCurve(...args);
  } });
  assert.equal(await evaluate(request('5+5').snapshot, () => cancelled), undefined); assert.equal(probes, 1);
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const expired = createFitEvaluator({ ...runtime, evaluateExplicitCurve: (...args) => {
    const point = runtime.evaluateExplicitCurve(...args); now = 100; return point;
  } });
  const deadline = request('5+5'); deadline.snapshot.limits.sampling.maxTimeMs = 50;
  const result = await expired(deadline.snapshot, () => false);
  assert.equal(result?.result.status, 'budget-exhausted');
  if (result?.result.status === 'budget-exhausted') { assert.equal(result.result.reason, 'time'); assert.equal(result.result.stats.evaluations, 1); }
});

test('h refinement: deadline під час раннього raw/proof проходу повертає wire-valid budget, не runtime fault', async t => {
  const runtime = createCalculatorRuntime();
  const prepared = runtime.prepareExplicitCurve({ id: 'curve', source: '5+5' }); assert.ok(prepared.ok);
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  for (const stopAt of [4, 9]) {
    now = 0; let checks = 0;
    const r = request('5+5'); r.snapshot.limits.sampling.maxTimeMs = 50;
    const evaluate = createFitEvaluator({ ...runtime, prepareExplicitCurve: () => prepared });
    const m = await evaluate(r.snapshot, () => { if (++checks === stopAt) now = 50; return false; });
    assert.equal(m?.result.status, 'budget-exhausted', `deadline at check ${stopAt}`);
    if (m?.result.status === 'budget-exhausted') assert.equal(m.result.reason, 'time');
    assert.ok(isFitResponse({ ...r, ...m, type: 'fit-result' }));
  }
});
