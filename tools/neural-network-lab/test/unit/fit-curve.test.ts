import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCalculatorRuntime } from '../../src/calculator/dependencies.ts';
import { fitCurveViewport } from '../../src/plot/fit-curve.ts';
import type { CurveFitShape } from '../../src/plot/fit-curve.ts';
import { estimateExplicitCurveBounds } from '../../src/plot/sampling/bounds.ts';
import type { EstimatedCurveBounds } from '../../src/plot/sampling/bounds.ts';
import { isViewport } from '../../src/plot/sampling/contract.ts';
import type { SamplingRange } from '../../src/plot/sampling/contract.ts';
import type { Viewport } from '../../src/state/index.ts';

const extent = { width: 800, height: 600 };
const original = Object.freeze({ xMin: -17.30593607305937, xMax: 2.6940639269406312, yMin: -10, yMax: 10 });
const range = { kind: 'range' } as const;
function estimated(bounds: SamplingRange, viewport: Viewport = original): Extract<EstimatedCurveBounds, { status: 'estimated' }> {
  return { status: 'estimated', bounds, sampleBounds: bounds, residuals: [0, 0], tolerance: 1e-12,
    interval: { xMin: viewport.xMin, xMax: viewport.xMax }, accuracy: { absoluteTolerance: 1e-12, relativeTolerance: 0 },
    coverageComplete: true, coverage: [{ interval: { xMin: viewport.xMin, xMax: viewport.xMax, xMinClosed: true, xMaxClosed: true },
      enclosure: { domain: 'valid', range: bounds, slope: [-Infinity, Infinity] } }],
    probes: [[viewport.xMin, bounds[0]], [viewport.xMax, bounds[1]]],
    stats: { evaluations: 2, enclosures: 1, astChecks: 1, records: 3, depth: 0, yields: 1, elapsedMs: 0 } };
}
function candidate(bounds: SamplingRange, shape: CurveFitShape = range, viewport: Viewport = original) {
  const result = fitCurveViewport(viewport, estimated(bounds, viewport), extent, shape);
  assert.equal(result.status, 'candidate', JSON.stringify(result));
  if (result.status !== 'candidate') throw new Error('expected candidate');
  assert.ok(Object.is(result.viewport.xMin, viewport.xMin) && Object.is(result.viewport.xMax, viewport.xMax));
  assert.ok(isViewport({ ...result.viewport, ...extent }));
  assert.ok(result.viewport.yMin < bounds[0] && bounds[1] < result.viewport.yMax);
  return result.viewport;
}

// Independent exact rational oracle for the REAL formula on binary64 inputs.
// It neither rounds the reference span/padding nor uses the helper's tolerance.
type Q = readonly [bigint, bigint];
function exact(n: number): Q {
  assert.ok(Number.isFinite(n));
  const bits = new DataView(new ArrayBuffer(8)); bits.setFloat64(0, n);
  const raw = bits.getBigUint64(0), exponent = Number((raw >> 52n) & 2047n);
  const mantissa = (raw & ((1n << 52n) - 1n)) + (exponent ? 1n << 52n : 0n);
  const numerator = raw >> 63n ? -mantissa : mantissa, power = exponent ? exponent - 1075 : -1074;
  return power < 0 ? [numerator, 1n << BigInt(-power)] : [numerator << BigInt(power), 1n];
}
const add = (a: Q, b: Q): Q => [a[0] * b[1] + b[0] * a[1], a[1] * b[1]];
const sub = (a: Q, b: Q): Q => add(a, [-b[0], b[1]]);
const abs = (n: bigint) => n < 0 ? -n : n;
function closeExact(actual: Q, expected: Q, base: Q) {
  const difference = sub(actual, expected);
  // Strictly less than sqrt(EPSILON) in base units, checked with integers.
  assert.ok(abs(difference[0]) * base[1] * (1n << 26n) < base[0] * difference[1]);
}
function geometry(viewport: Viewport, bounds: SamplingRange, k?: number) {
  const L = exact(bounds[0]), U = exact(bounds[1]), base = k === undefined ? sub(U, L) : exact(1);
  const pad: Q = k === undefined ? [base[0], base[1] * 20n] : [11n, 20n];
  const low = sub(k === undefined ? L : exact(k), pad), high = add(k === undefined ? U : exact(k), pad);
  closeExact(exact(viewport.yMin), low, base); closeExact(exact(viewport.yMax), high, base);
  closeExact(sub(exact(viewport.yMax), exact(viewport.yMin)), sub(high, low), base);
}

test('E2.9d.2d: ручні приклади, дробові, від’ємні й несиметричні bounds без мінімального span', () => {
  for (const [bounds, expected] of [
    [[0, 4], [-0.2, 4.2]], [[-3, 5], [-3.4, 5.4]], [[0, 0.001], [-0.00005, 0.00105]],
    [[0.5, 1], [0.475, 1.025]],
    [[-5, -1], [-5.2, -0.8]], [[201, 205], [200.8, 205.2]], [[-0.1, 0.2], [-0.115, 0.215]],
  ] as const) {
    const fitted = candidate(bounds);
    for (const [actual, target] of [[fitted.yMin, expected[0]], [fitted.yMax, expected[1]]]) {
      assert.ok(Math.abs(actual - target) <= 2 * Number.EPSILON * Math.abs(target));
    }
    geometry(fitted, bounds);
  }
  assert.deepEqual(candidate([3, 3], { kind: 'singleton', value: 3 }), { ...original, yMin: 2.45, yMax: 3.55 });
});

test('i: sigmoid на поточному X та 1/x без полюса — незалежний range → padded Y', async () => {
  const calculator = createCalculatorRuntime();
  for (const [source, xMin, xMax, expected, tolerance] of [
    // Independent Math.exp endpoints at ±2 and five percent of their difference.
    ['sigmoid(x)', -2, 2, [0.08112321422432933, 0.9188767857756705], 0.001],
    ['1/x', 1, 2, [0.475, 1.025], 1e-12],
  ] as const) {
    const p = calculator.prepareExplicitCurve({ id: 'curve', source }); assert.ok(p.ok);
    const v = { xMin, xMax, yMin: 100, yMax: 200 };
    const estimate = await estimateExplicitCurveBounds(p.value, { xMin, xMax },
      { absoluteTolerance: 1e-14, relativeTolerance: 0.001 });
    assert.equal(estimate.status, 'estimated');
    const result = fitCurveViewport(v, estimate, extent, range); assert.equal(result.status, 'candidate');
    if (result.status === 'candidate') {
      assert.equal(result.viewport.xMin, xMin); assert.equal(result.viewport.xMax, xMax);
      assert.ok(Math.abs(result.viewport.yMin - expected[0]) <= tolerance);
      assert.ok(Math.abs(result.viewport.yMax - expected[1]) <= tolerance);
      // A finite current interval never substitutes the global sigmoid (0,1).
      if (source === 'sigmoid(x)') assert.ok(result.viewport.yMin > 0.08 && result.viewport.yMax < 0.92);
    }
  }
});

test('E2.9d.2d: малі/великі spans і зсунуті координати — exact rational oracle та незмінний X', () => {
  for (const bounds of [[-1e-300, 3e-300], [0, 1e-305], [-7e307, 8e307], [1e9, 1e9 + 20.1],
    [3e-20, 3.0001e-20]] as const) geometry(candidate(bounds), bounds);
  for (const exponent of [-1000, -500, -50, 0, 50, 500, 1000]) {
    for (const offset of [-1000, -0.7, 0, 1.3, 1000]) {
      const unit = 2 ** exponent, bounds: SamplingRange = [offset * unit, (offset + 0.3) * unit];
      geometry(candidate(bounds), bounds);
    }
  }
  const signedZero = Object.freeze({ ...original, xMin: -0 });
  const result = candidate([0, 4], range, signedZero);
  assert.ok(Object.is(result.xMin, -0)); assert.equal(original.xMax - original.xMin, 20.000000000000004);
});

test('E2.9d.2d: явний singleton приймає звичайне widened округлення, а не span як доказ', () => {
  for (const k of [0, -3, 0.1, 2 + 1, -100.25, 1e7]) {
    const error = 2 * Number.EPSILON * Math.abs(k), bounds: SamplingRange = [k - error, k + error];
    const fitted = candidate(bounds, { kind: 'singleton', value: k }); geometry(fitted, bounds, k);
    const result = fitCurveViewport(fitted, estimated(bounds), extent, { kind: 'singleton', value: k });
    assert.equal(result.status, 'no-op');
    if (result.status === 'no-op') assert.strictEqual(result.viewport, fitted);
  }
  for (const value of [NaN, Infinity, -Infinity, 4]) {
    assert.deepEqual(fitCurveViewport(original, estimated([3, 3]), extent, { kind: 'singleton', value }),
      { status: 'numeric-failure', reason: 'invalid-singleton' });
  }
  assert.deepEqual(fitCurveViewport(original, estimated([3, 3]), extent, range),
    { status: 'numeric-failure', reason: 'degenerate-range' });
});

test('E2.9d.2d: однакові проби й малий outer span не вмикають singleton', () => {
  const estimate = { ...estimated([3, 3.00000001]), sampleBounds: [3, 3] as const,
    residuals: [0, 1e-8] as const, tolerance: 1e-7, probes: [[original.xMin, 3], [original.xMax, 3]] as const };
  // At these coordinates, the real amplitude is too small to fit accurately;
  // fail explicitly instead of concealing it in a width-1.1 constant window.
  assert.equal(fitCurveViewport(original, estimate, extent, range).status, 'numeric-failure');
  const tiny = { ...estimated([0, 1e-12]), sampleBounds: [0, 0] as const,
    residuals: [0, 1e-12] as const, probes: [[original.xMin, 0], [original.xMax, 0]] as const };
  const result = fitCurveViewport(original, tiny, extent, range); assert.equal(result.status, 'candidate');
  if (result.status === 'candidate') {
    geometry(result.viewport, tiny.bounds); assert.ok(result.viewport.yMax - result.viewport.yMin < 2e-12);
  }
});

test('E2.9d.2d: сумісність зі справжніми estimated — константи, вироджений domain, мала реальна амплітуда', async () => {
  const calculator = createCalculatorRuntime();
  for (const [source, xMin, xMax, shape] of [
    ['3', -2, 2, { kind: 'singleton', value: 3 }], ['2+1', -2, 2, { kind: 'singleton', value: 3 }],
    ['\\sqrt{x}', -2, 0, { kind: 'singleton', value: 0 }], ['1e-12*x^2', -2, 2, range],
  ] as const) {
    const prepared = calculator.prepareExplicitCurve({ id: 'curve', source }); assert.ok(prepared.ok);
    const v = { ...original, xMin, xMax };
    const estimate = await estimateExplicitCurveBounds(prepared.value, { xMin, xMax },
      { absoluteTolerance: shape.kind === 'singleton' ? 1e-12 : 1e-22, relativeTolerance: 1e-4 });
    assert.equal(estimate.status, 'estimated');
    const result = fitCurveViewport(v, estimate, extent, shape); assert.equal(result.status, 'candidate');
    if (result.status === 'candidate' && estimate.status === 'estimated') {
      geometry(result.viewport, estimate.bounds, shape.kind === 'singleton' ? shape.value : undefined);
      if (shape.kind === 'range') assert.ok(result.viewport.yMax - result.viewport.yMin < 5e-12);
    }
  }
});

test('E2.9d.2d: округлені наявні bounds — повторний no-op повертає ту саму адресу без дрейфу', () => {
  for (const [bounds, shape, fitted] of [
    [[-0.1, 0.2], range, { ...original, yMin: -0.115, yMax: 0.215 }],
    [[3, 3], { kind: 'singleton', value: 3 }, { ...original, yMin: 2.45, yMax: 3.55 }],
    [[1e9, 1e9 + 20.1], range, candidate([1e9, 1e9 + 20.1])],
  ] as const) {
    Object.freeze(fitted); const estimate = Object.freeze(estimated(bounds));
    for (let i = 0; i < 100; i++) {
      const result = fitCurveViewport(fitted, estimate, extent, shape);
      assert.equal(result.status, 'no-op');
      if (result.status === 'no-op') assert.strictEqual(result.viewport, fitted);
    }
  }
  const nearby = { ...original, yMin: -0.2 - Number.EPSILON, yMax: 4.2 + Number.EPSILON };
  const result = fitCurveViewport(nearby, estimated([0, 4]), extent, range);
  assert.equal(result.status, 'no-op'); if (result.status === 'no-op') assert.strictEqual(result.viewport, nearby);
});

test('E2.9d.2d: допуск не приховує значущої зміни, втрати containment або padding з будь-якого боку', () => {
  for (const [yMin, yMax] of [[0, 4.2], [-0.2, 4], [-0.19, 4.2], [-0.2, 4.19],
    [-0.2 + 1e-8, 4.2], [-0.2, 4.2 + 1e-8], [-0.3, 4.3], [100, 200]]) {
    const v = Object.freeze({ ...original, yMin, yMax });
    const result = fitCurveViewport(v, estimated([0, 4]), extent, range);
    assert.equal(result.status, 'candidate');
    if (result.status === 'candidate') assert.deepEqual(result.viewport, { ...original, yMin: -0.2, yMax: 4.2 });
  }
  const v = { ...original, yMin: -5e-14, yMax: 1.05e-12 + 1e-20 };
  assert.equal(fitCurveViewport(v, estimated([0, 1e-12]), extent, range).status, 'candidate');
  const constant = { ...original, yMin: 2.45, yMax: 3.54 };
  assert.equal(fitCurveViewport(constant, estimated([3, 3]), extent, { kind: 'singleton', value: 3 }).status, 'candidate');
});

test('E2.9d.2d: overflow, collapse, нульовий/ulp padding та надмірна нормована похибка — явна відмова', () => {
  for (const bounds of [[-Number.MAX_VALUE, Number.MAX_VALUE], [1.6e308, Number.MAX_VALUE], [-8.5e307, 8.5e307],
    [0, Number.MIN_VALUE], [1, 1 + Number.EPSILON], [1e12, 1e12 + 20.1]] as const) {
    assert.deepEqual(fitCurveViewport(original, estimated(bounds), extent, range), { status: 'numeric-failure', reason: 'unrepresentable' });
  }
  for (const value of [1e9, Number.MAX_VALUE]) {
    assert.deepEqual(fitCurveViewport(original, estimated([value, value]), extent, { kind: 'singleton', value }),
      { status: 'numeric-failure', reason: 'unrepresentable' });
  }
  // A pre-existing coarse window cannot rescue an unrepresentable formula.
  const v = { ...original, yMin: 1 - Number.EPSILON, yMax: 1 + 2 * Number.EPSILON };
  assert.equal(fitCurveViewport(v, estimated([1, 1 + Number.EPSILON]), extent, range).status, 'numeric-failure');
});

test('E2.9d.2d: чинний isViewport перевіряє старий і повний новий viewport разом з extent', () => {
  for (const invalid of [{ width: 0, height: 600 }, { width: 800, height: 0 }, { width: 1.5, height: 600 },
    { width: 800, height: NaN }, { width: Infinity, height: 600 }, { width: 16385, height: 600 }]) {
    assert.deepEqual(fitCurveViewport(original, estimated([0, 4]), invalid, range), { status: 'numeric-failure', reason: 'invalid-viewport' });
  }
  for (const change of [{ xMin: NaN }, { xMax: original.xMin }, { yMin: 10 }, { yMax: Infinity },
    { xMin: -Number.MAX_VALUE, xMax: Number.MAX_VALUE }, { yMin: 0, yMax: Number.MIN_VALUE }]) {
    const v = { ...original, ...change };
    assert.deepEqual(fitCurveViewport(v, estimated([0, 4], v), extent, range), { status: 'numeric-failure', reason: 'invalid-viewport' });
  }
  // Finite, ordered endpoints/padding still fail when the NEW projection overflows.
  assert.equal(fitCurveViewport(original, estimated([0, 1e-308]), extent, range).status, 'numeric-failure');
  const result = fitCurveViewport(original, estimated([0, 1e-308]), { width: 1, height: 1 }, range);
  assert.equal(result.status, 'candidate');
});

test('E2.9d.2d: невалідні bounds, неповна оцінка та інший X відхиляються до кандидата', () => {
  for (const bounds of [[NaN, 4], [0, NaN], [-Infinity, 4], [0, Infinity], [4, 0]] as const) {
    assert.deepEqual(fitCurveViewport(original, estimated(bounds), extent, range), { status: 'numeric-failure', reason: 'invalid-estimate' });
  }
  for (const bounds of [[], [0], [0, 4, 5], null, undefined]) {
    const malformed = { ...estimated([0, 4]), bounds } as unknown as EstimatedCurveBounds;
    assert.deepEqual(fitCurveViewport(original, malformed, extent, range), { status: 'numeric-failure', reason: 'invalid-estimate' });
  }
  const incomplete = { ...estimated([0, 4]), coverageComplete: false } as unknown as EstimatedCurveBounds;
  assert.equal(fitCurveViewport(original, incomplete, extent, range).status, 'numeric-failure');
  const otherX = { ...estimated([0, 4]), interval: { xMin: -2, xMax: 2 } };
  assert.deepEqual(fitCurveViewport(original, otherX, extent, range), { status: 'numeric-failure', reason: 'invalid-estimate' });
  assert.equal(fitCurveViewport(original, estimated([0, 4]), extent, { kind: 'singleton', value: 2 }).status, 'numeric-failure');
});

test('E2.9d.2d: empty/unresolved/budget/cancel не стають fit навіть із доданими bounds і complete=true', () => {
  for (const outcome of [
    { status: 'empty-domain' }, { status: 'unresolved', reason: 'resolution' },
    { status: 'budget-exhausted', reason: 'depth' }, { status: 'cancelled' },
  ] as const) {
    const estimate = { ...estimated([0, 4]), ...outcome };
    for (const shape of [range, { kind: 'singleton', value: 2 }] as const) {
      assert.deepEqual(fitCurveViewport(original, estimate, extent, shape), { status: 'not-estimated', outcome: outcome.status });
    }
  }
});
