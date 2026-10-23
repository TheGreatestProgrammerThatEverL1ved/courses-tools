import assert from 'node:assert/strict';
import test from 'node:test';
import { ComputeEngine } from '@cortex-js/compute-engine';
import { createCalculatorRuntime } from '../../src/calculator/dependencies.ts';
import type { CalculatorRow } from '../../src/calculator/dependencies.ts';
import type { Limits } from '../../src/math/contract.ts';
import { estimateExplicitCurveBounds } from '../../src/plot/sampling/bounds.ts';
import type { BoundsAccuracy, EstimatedCurveBounds } from '../../src/plot/sampling/bounds.ts';
import { SAMPLING_LIMITS } from '../../src/plot/sampling/contract.ts';
import type { DomainInterval, SamplingBudget, SamplingRange } from '../../src/plot/sampling/contract.ts';
import { peakCases } from '../fixtures/sampling-peaks.ts';
import { powerCases, powerForms } from '../fixtures/sampling-power.ts';

const calculator = createCalculatorRuntime();
const I = { xMin: -2, xMax: 2 };
const accuracy: BoundsAccuracy = { absoluteTolerance: 1e-12, relativeTolerance: 1e-3 };
function prepared(source: string, rows: readonly CalculatorRow[] = [], budget: Partial<Limits> = {}) {
  const result = calculator.prepareExplicitCurve({ id: 'curve', source }, rows, budget);
  assert.ok(result.ok, JSON.stringify(result)); return result.value;
}
const estimate = (source: string, interval = I, a = accuracy, budget: SamplingBudget = {}) =>
  estimateExplicitCurveBounds(prepared(source), interval, a, budget);
const includes = (i: DomainInterval, x: number) => (i.xMin < x || (i.xMin === x && i.xMinClosed))
  && (x < i.xMax || (x === i.xMax && i.xMaxClosed));
function coverage(result: EstimatedCurveBounds, interval = I, budget: SamplingBudget = {}) {
  const { coverage: parts, stats } = result;
  assert.ok(parts.length > 0);
  assert.equal(parts[0].interval.xMin, interval.xMin); assert.equal(parts[0].interval.xMinClosed, true);
  assert.equal(parts.at(-1)!.interval.xMax, interval.xMax); assert.equal(parts.at(-1)!.interval.xMaxClosed, true);
  for (let j = 0; j < parts.length; j++) {
    const i = parts[j].interval;
    assert.ok(i.xMin <= i.xMax);
    if (i.xMin === i.xMax) assert.ok(i.xMinClosed && i.xMaxClosed);
    if (j) {
      const previous = parts[j - 1].interval;
      assert.equal(previous.xMax, i.xMin); assert.notEqual(previous.xMaxClosed, i.xMinClosed);
    }
  }
  for (const [x, y] of result.probes) {
    assert.ok(Number.isFinite(x) && Number.isFinite(y));
    const part = parts.filter(p => includes(p.interval, x));
    assert.equal(part.length, 1); assert.notEqual(part[0].enclosure.domain, 'invalid');
  }
  assert.ok(stats.evaluations <= (budget.maxEvaluations ?? SAMPLING_LIMITS.maxEvaluations));
  assert.ok(stats.enclosures <= (budget.maxIntervals ?? SAMPLING_LIMITS.maxIntervals));
  assert.ok(stats.records <= (budget.maxVertices ?? SAMPLING_LIMITS.maxVertices));
  assert.ok(stats.depth <= (budget.maxDepth ?? SAMPLING_LIMITS.maxDepth));
  assert.ok(stats.records >= parts.length + result.probes.length);
  if (result.coverageComplete) assert.ok(parts.every(p => p.enclosure.domain === 'invalid'
    || (p.enclosure.domain === 'valid' && p.enclosure.range.every(Number.isFinite))));
}
function success(result: EstimatedCurveBounds, expected: SamplingRange) {
  assert.equal(result.status, 'estimated', JSON.stringify(result));
  if (result.status !== 'estimated') throw new Error('expected estimated');
  const [L, U] = result.bounds, [l, u] = result.sampleBounds;
  assert.ok(result.coverageComplete && L <= l && l <= u && u <= U);
  assert.ok(L <= expected[0] && expected[1] <= U, `${expected} outside ${result.bounds}`);
  const delta = result.accuracy.absoluteTolerance + result.accuracy.relativeTolerance * (u - l);
  assert.equal(result.tolerance, delta);
  assert.deepEqual(result.residuals, [l - L, U - u]);
  assert.ok(l - L <= delta && U - u <= delta);
  assert.ok(Math.abs(L - expected[0]) <= delta + 1e-14 * Math.abs(expected[0]));
  assert.ok(Math.abs(U - expected[1]) <= delta + 1e-14 * Math.abs(expected[1]));
  assert.deepEqual([Math.min(...result.probes.map(p => p[1])), Math.max(...result.probes.map(p => p[1]))], [l, u]);
}

test('E2.9d.2c: незалежні bounds констант, прямої, x², sigmoid та малої амплітуди', async () => {
  for (const [source, interval, expected] of [
    ['3', I, [3, 3]], ['2+1', I, [3, 3]], ['2x+1', I, [-3, 5]],
    ['2x+1', { xMin: 100, xMax: 102 }, [201, 205]], ['x^2', I, [0, 4]],
    ['sigmoid(x)', I, [1 / (1 + Math.exp(2)), 1 / (1 + Math.exp(-2))]],
    ['1/x', { xMin: 1, xMax: 2 }, [0.5, 1]],
  ] as const) {
    const result = await estimate(source, interval);
    coverage(result, interval); success(result, expected);
  }
  const tiny = await estimate('1e-12*(x-0.11)^2', I, { absoluteTolerance: 1e-22, relativeTolerance: 1e-4 });
  coverage(tiny); success(tiny, [0, 4.4521e-12]);
  assert.ok(tiny.stats.depth > 0, 'relative refinement must see the off-grid minimum');
  assert.ok(tiny.status === 'estimated' && tiny.sampleBounds[0] < 5e-16);
  const relativeOnly = await estimate('1e-12*x^2', I, { absoluteTolerance: 0, relativeTolerance: 1e-4 });
  coverage(relativeOnly); success(relativeOnly, [0, 4e-12]);
});

test('E2.9d.2c: sqrt зберігає domain gaps, окремий 0 та встановлену empty область', async () => {
  const mixed = await estimate('\\sqrt{x}'); coverage(mixed); success(mixed, [0, Math.SQRT2]);
  assert.deepEqual(mixed.coverage.map(p => p.enclosure.domain), ['invalid', 'valid', 'valid']);
  assert.ok(mixed.probes.some(([x, y]) => x === 0 && y === 0));
  const endpointI = { xMin: -2, xMax: 0 };
  const endpoint = await estimate('\\sqrt{x}', endpointI); coverage(endpoint, endpointI); success(endpoint, [0, 0]);
  assert.deepEqual(endpoint.probes, [[0, 0]]);
  const emptyI = { xMin: -2, xMax: -1 };
  const empty = await estimate('\\sqrt{x}', emptyI); coverage(empty, emptyI);
  assert.equal(empty.status, 'empty-domain'); assert.equal(empty.coverageComplete, true); assert.deepEqual(empty.probes, []);
  assert.equal(empty.stats.evaluations, 0);
});

test('E2.9d.2c: subdivision успадковує відкритість і не повертає виключений endpoint', async () => {
  const result = await estimate('\\sqrt{x}-\\sqrt{x}', I, { absoluteTolerance: 0.1, relativeTolerance: 0 });
  coverage(result); success(result, [0, 0]); assert.ok(result.stats.depth > 0);
  assert.equal(result.coverage.filter(p => includes(p.interval, 0)).length, 1);
  for (const { interval } of result.coverage) {
    if (interval.xMin === 0 && interval.xMax > 0) assert.equal(interval.xMinClosed, false);
    if (interval.xMax === 0 && interval.xMin < 0) assert.equal(interval.xMaxClosed, false);
  }
  assert.equal(result.probes.filter(([x]) => x === 0).length, 1);
});

test('E2.9d.2c: poles/holes, unused arguments, невідомі bounds не стають успіхом/empty', async () => {
  for (const source of ['1/x', 'x/x', '0/x', '1/(x-0.123456789)', '(x-0.123456789)/(x-0.123456789)',
    '(x^2-1)/(x-1)', '\\sqrt{x+1}', 'x^x', 'x^{1024}']) {
    const interval = source === 'x^{1024}' ? { xMin: 2, xMax: 3 } : I;
    const result = await estimate(source, interval, accuracy, { maxDepth: 5 });
    coverage(result, interval, { maxDepth: 5 });
    assert.ok(result.status === 'unresolved' || result.status === 'budget-exhausted', source);
    assert.equal('bounds' in result, false);
    assert.ok(result.coverage.some(p => p.enclosure.domain === 'uncertain'));
  }
  for (const interval of [I, { xMin: 0, xMax: 2 }, { xMin: -2, xMax: 0 }]) {
    const result = await estimate('1/x', interval, accuracy, { maxDepth: 5 }); coverage(result, interval);
    assert.ok(result.coverage.some(p => p.interval.xMin === 0 && p.interval.xMax === 0 && p.enclosure.domain === 'invalid'));
    assert.ok(result.coverage.some(p => p.enclosure.domain === 'uncertain'));
    assert.ok(result.probes.every(([x]) => x !== 0));
  }
  const unused = await estimateExplicitCurveBounds(prepared('f(1/x)', [{ id: 'f', source: 'f(t)=3' }]), I, accuracy, { maxDepth: 5 });
  coverage(unused); assert.equal(unused.status, 'budget-exhausted');
  const invalid = await estimate('0*(1/0)+x'); coverage(invalid); assert.equal(invalid.status, 'empty-domain');
});

test('E2.9d.2c: відсутність midpoint/проб не доводить empty; арифметичні guards', async () => {
  const adjacent = { xMin: 1, xMax: 1 + Number.EPSILON };
  const result = await estimate('x-x', adjacent, { absoluteTolerance: Number.MIN_VALUE, relativeTolerance: 0 });
  coverage(result, adjacent); assert.equal(result.status, 'unresolved');
  assert.ok(result.status === 'unresolved' && result.reason === 'resolution');
  const subnormal = { xMin: 0, xMax: Number.MIN_VALUE };
  const noInterior = await estimate('1/x', subnormal); coverage(noInterior, subnormal);
  assert.equal(noInterior.status, 'unresolved'); assert.deepEqual(noInterior.probes, []);
  assert.ok(noInterior.coverage.some(p => p.enclosure.domain === 'uncertain'));
  const hugeI = { xMin: -Number.MAX_VALUE, xMax: Number.MAX_VALUE };
  const huge = await estimate('x', hugeI); coverage(huge, hugeI);
  assert.ok(huge.status === 'unresolved' && huge.reason === 'nonfinite-arithmetic');
  const zero = await estimate('0', I, { absoluteTolerance: 0, relativeTolerance: 0.1 }); coverage(zero); success(zero, [0, 0]);
});

test('E2.9d.2c: незалежні sigmoid/ReLU extrema та плечі наявних peak fixtures', async () => {
  for (const fixture of peakCases) {
    const { xMin, xMax } = fixture.viewport, interval = { xMin, xMax };
    const result = await estimate(fixture.source, interval); coverage(result, interval);
    // Extrema from tanh identity / direct ReLU parabola, never estimator probes.
    const extrema: SamplingRange = [Math.min(fixture.expected(xMin), fixture.expected(xMax)), fixture.expected(fixture.center)];
    success(result, extrema);
    assert.ok(result.stats.depth > 0, fixture.name);
    if (result.status === 'estimated') for (const x of fixture.probes) {
      const y = fixture.expected(x);
      assert.ok(result.bounds[0] <= y && y <= result.bounds[1], `${fixture.name} at ${x}`);
    }
    const limited = await estimate(fixture.source, interval, accuracy, { maxDepth: 1 });
    coverage(limited, interval); assert.equal(limited.status, 'budget-exhausted');
  }
});

test('E2.9d.2c: один бюджет для проб, AST-проходів, покриття й записів', async t => {
  for (const [budget, reason, source] of [
    [{ maxEvaluations: 1 }, 'evaluations', 'x'], [{ maxVertices: 1 }, 'vertices', 'x'],
    [{ maxIntervals: 1 }, 'intervals', 'x-x'], [{ maxDepth: 1 }, 'depth', 'x-x'],
    [{ maxIntervals: 2 }, 'intervals', '\\sqrt{x}'],
    [{ maxEvaluations: 2 }, 'evaluations', '\\sqrt{x}'],
    [{ maxVertices: 3 }, 'vertices', '\\sqrt{x}'],
    [{ maxIntervals: 5 }, 'intervals', '\\sqrt{x}-\\sqrt{x}'],
  ] as const) {
    const result = await estimate(source, I, accuracy, budget); coverage(result, I, budget);
    assert.ok(result.status === 'budget-exhausted' && result.reason === reason, JSON.stringify(result));
  }
  // Initial partition is metered too; aborted partition leaves the whole I.
  const partitionStop = await estimate('\\sqrt{x}', I, accuracy, { maxIntervals: 2 });
  assert.equal(partitionStop.coverage.length, 1); assert.equal(partitionStop.coverage[0].enclosure.domain, 'uncertain');
  const p = prepared('x^2', [], { maxOperations: 1 });
  const point = await estimateExplicitCurveBounds(p, I, accuracy); coverage(point);
  assert.ok(point.status === 'budget-exhausted' && point.reason === 'point-budget' && point.diagnostic?.code === 'operation-budget');
  const normal = prepared('x^2'); let time = 0;
  const clock = t.mock.method(performance, 'now', () => ++time);
  const expired = await estimateExplicitCurveBounds(normal, I, accuracy, { maxTimeMs: 1 });
  clock.mock.restore(); coverage(expired, I, { maxTimeMs: 1 });
  assert.ok(expired.status === 'budget-exhausted' && expired.reason === 'time');
  const largeAst = prepared(Array.from({ length: 50 }, () => '(x+1)').join('+'));
  time = 0;
  const astClock = t.mock.method(performance, 'now', () => ++time);
  const astExpired = await estimateExplicitCurveBounds(largeAst, I, accuracy, { maxTimeMs: 20 });
  astClock.mock.restore(); coverage(astExpired, I, { maxTimeMs: 20 });
  assert.ok(astExpired.status === 'budget-exhausted' && astExpired.reason === 'time');
  assert.equal(astExpired.stats.enclosures, 1); assert.ok(astExpired.stats.astChecks > 0);
  assert.equal(astExpired.stats.evaluations, 0, 'deadline interrupts the AST pass itself');
});

test('E2.9d.2c: task cancellation після початку AST-роботи та відсутність повторного parsing', async t => {
  const p = prepared(peakCases[0].source);
  const parser = t.mock.method(ComputeEngine.prototype, 'parse', () => { throw new Error('unexpected parse'); });
  let checks = 0, cancelled = false, timer: ReturnType<typeof setTimeout> | undefined;
  const aborted = await estimateExplicitCurveBounds(p, I, accuracy, { maxChunkEvaluations: 1 }, { cancelled: () => {
    if (++checks === 30) timer = setTimeout(() => { cancelled = true; }, 0);
    return cancelled;
  } });
  if (timer) clearTimeout(timer);
  assert.equal(aborted.status, 'cancelled'); assert.ok(aborted.stats.enclosures > 0 && aborted.stats.astChecks > 0);
  assert.ok(aborted.stats.yields >= 2); coverage(aborted);
  const result = await estimateExplicitCurveBounds(p, I, accuracy); coverage(result); success(result, [0, 1]);
  assert.equal(parser.mock.callCount(), 0); parser.mock.restore();
  assert.deepEqual(calculator.evaluateExplicitCurve(p, 2), { ok: true, value: 0 });
});

test('E2.9d.2c: завершений повтор детермінований і не залежить від Y/source metadata', async () => {
  const p = prepared(peakCases[1].source), interval = { ...I, yMin: -1, yMax: 1 };
  const first = await estimateExplicitCurveBounds(p, interval, accuracy); coverage(first); success(first, [0, 1]);
  const clone = { ...structuredClone(p), source: 'not parsed' }, otherY = { ...interval, yMin: 100, yMax: 101 };
  const second = await estimateExplicitCurveBounds(clone, otherY, accuracy);
  const omitTiming = (r: EstimatedCurveBounds) => ({ ...r, stats: { ...r.stats, elapsedMs: 0, yields: 0 } });
  assert.deepEqual(omitTiming(second), omitTiming(first));
  assert.deepEqual(interval, { ...I, yMin: -1, yMax: 1 });
});

test('E2.9d.2c: lexical/exact та numerical Power через підготовлений runtime', async () => {
  for (const fixture of powerCases) for (const form of powerForms(fixture)) {
    const p = prepared(form.source, form.rows), positive = { xMin: 2, xMax: 3 };
    const result = await estimateExplicitCurveBounds(p, positive, accuracy); coverage(result, positive);
    success(result, [fixture.expected(2), fixture.expected(3)]);
    const negative = { xMin: -3, xMax: -1 };
    const neg = await estimateExplicitCurveBounds(p, negative, accuracy); coverage(neg, negative); success(neg, [-3, -1]);
  }
  const lexical = prepared('f(x)', [{ id: 'a', source: 'a=5' }, { id: 'h', source: 'h(t)=t+a' }, { id: 'f', source: 'f(a)=h(a)' }]);
  success(await estimateExplicitCurveBounds(lexical, I, accuracy), [3, 7]);
});

test('E2.9d.2c: guards інтервалу, явної точності й незмінних верхніх лімітів', async () => {
  const p = prepared('x');
  for (const interval of [{ xMin: 0, xMax: 0 }, { xMin: 2, xMax: 1 }, { xMin: NaN, xMax: 1 }, { xMin: 0, xMax: Infinity }]) {
    await assert.rejects(estimateExplicitCurveBounds(p, interval, accuracy), RangeError);
  }
  for (const a of [undefined, {}, { absoluteTolerance: -1, relativeTolerance: 0.1 },
    { absoluteTolerance: 0, relativeTolerance: 0 }, { absoluteTolerance: 0, relativeTolerance: 1 },
    { absoluteTolerance: Infinity, relativeTolerance: 0.1 }, { absoluteTolerance: 1, relativeTolerance: NaN }]) {
    await assert.rejects(estimateExplicitCurveBounds(p, I, a as BoundsAccuracy), RangeError);
  }
  for (const [name, value] of Object.entries(SAMPLING_LIMITS)) {
    await assert.rejects(estimateExplicitCurveBounds(p, I, accuracy, { [name]: value + 1 }), RangeError);
  }
});
