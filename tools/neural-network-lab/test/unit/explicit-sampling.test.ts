import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ComputeEngine } from '@cortex-js/compute-engine';
import { createCalculatorRuntime } from '../../src/calculator/dependencies.ts';
import { createSamplingMeter, sampleExplicitCurve, sampleNumericalCurve } from '../../src/plot/sampling/explicit.ts';
import type { PlotViewport, SampledCurve, SamplingBudget } from '../../src/plot/sampling/contract.ts';
import { isPlotGeometry, isComputeResponse, isComputeSnapshot, isWireData, WIRE_LIMITS } from '../../src/workers/protocol.ts';
import { createSnapshotEvaluator } from '../../src/workers/evaluate.ts';
import { peakCases, peakError } from '../fixtures/sampling-peaks.ts';
import { createDomainCheck } from '../../src/plot/sampling/domain.ts';
import { powerCases, powerForms, powerError } from '../fixtures/sampling-power.ts';

const calculator = createCalculatorRuntime();
const view: PlotViewport = { xMin: -2, xMax: 2, yMin: -2, yMax: 5, width: 800, height: 600 };
const views = [view, { ...view, xMin: -0.13, xMax: 0.37, yMin: -1, yMax: 1, width: 1200 },
  { ...view, xMin: -10, xMax: 10, yMin: -12, yMax: 12, width: 400 }];
function prepared(source: string) {
  const p = calculator.prepareExplicitCurve({ id: 'curve', source });
  assert.ok(p.ok, JSON.stringify(p)); return p.value;
}
const sample = (source: string, v = view, budget: SamplingBudget = {}) => sampleExplicitCurve(prepared(source), v, budget);
function noBridge(geometry: SampledCurve, at: number) {
  for (const segment of geometry.segments) assert.ok(!(segment[0][0] <= at && segment.at(-1)![0] >= at), JSON.stringify(segment));
  assert.ok(geometry.gaps.some(gap => gap.xMin <= at && gap.xMax >= at), JSON.stringify(geometry.gaps));
}
function error(geometry: SampledCurve, v: PlotViewport, fn: (x: number) => number) {
  assert.ok(geometry.segments.length > 0, JSON.stringify(geometry));
  for (const segment of geometry.segments) for (let i = 1; i < segment.length; i++) {
    const [a, ya] = segment[i - 1], [b, yb] = segment[i];
    assert.ok(a < b);
    for (let j = 0; j <= 10; j++) {
      const t = j / 10, x = a * (1 - t) + b * t;
      assert.ok(Math.abs(fn(x) - (ya * (1 - t) + yb * t)) * v.height / (v.yMax - v.yMin) <= 0.505,
        `pixel error on ${a}..${b} at ${x}`);
    }
  }
}
function valid(geometry: SampledCurve, v: PlotViewport, budget: SamplingBudget = {}) {
  const meter = createSamplingMeter(budget);
  assert.ok(isPlotGeometry({ viewport: v, limits: meter.limits, curves: [{ id: 'c', source: 'x', result: { ok: true, value: geometry } }] }), JSON.stringify(geometry));
}

test('E2.7b: пряма й x², незалежна screen error у кількох viewport/zoom', async () => {
  for (const v of views) {
    for (const [source, fn] of [['2x+1', (x: number) => 2 * x + 1], ['x^2', (x: number) => x * x]] as const) {
      const g = await sample(source, v);
      assert.equal(g.status, 'sampled'); assert.ok(g.gaps.every(gap => gap.reason === 'offscreen'));
      error(g, v, fn); valid(g, v);
    }
  }
  const exact = await sample('(-8)^{1/3}+x');
  error(exact, view, x => x - 2); valid(exact, view);
});

test('E2.7b: 1/x та зміщений off-grid полюс не отримують містків', async () => {
  for (const original of views) for (const c of [0, 0.123456789]) {
    const v = { ...original, yMin: -50, yMax: 50 };
    const g = await sample(`1/(x-${c})`, v);
    noBridge(g, c); assert.notEqual(g.status, 'sampled');
    assert.ok(g.segments.some(s => s.at(-1)![0] < c));
    assert.ok(g.segments.some(s => s[0][0] > c)); valid(g, v);
    // Very steep regions are conservatively unresolved; accepted edges meet error.
    error(g, v, x => 1 / (x - c));
  }
});

test('E2.7b: sqrt domain і дірки скорочуваних дробів збережені off-grid', async () => {
  for (const v of views) {
    const root = await sample('\\sqrt{x}', v);
    assert.ok(root.segments.every(s => s.every(([x]) => x >= 0)));
    error(root, v, Math.sqrt); valid(root, v);
  }
  const invalid = await sample('\\sqrt{-1}');
  assert.deepEqual(invalid.segments, []);
  assert.ok(invalid.diagnostics.some(d => d.code === 'domain-error' && d.reason === 'sqrt-negative'));
  for (const v of views) for (const c of [0, 0.123456789]) {
    const cases: [string, (x: number) => number][] = [
      [`(x-${c})/(x-${c})`, () => 1], [`(x^2-${c}^2)/(x-${c})`, x => x + c],
      [`0/(x-${c})`, () => 0], [`1/(x-${c})^2`, x => 1 / ((x - c) * (x - c))],
    ];
    for (const [source, expected] of cases) {
      const g = await sample(source, v);
      noBridge(g, c); valid(g, v);
      if (g.segments.length) error(g, v, expected);
    }
  }
});

test('E2.7b: вузький sigmoid знаходиться між стартовими точками', async () => {
  for (const v of [{ ...view, yMin: -0.1, yMax: 1.1 }, { ...view, xMin: 0.1234, xMax: 0.1235, yMin: -0.1, yMax: 1.1 }]) {
    const g = await sample('sigmoid(1000000(x-0.123456789))', v);
    assert.equal(g.status, 'sampled');
    error(g, v, x => { const z = 1e6 * (x - 0.123456789), e = Math.exp(-Math.abs(z)); return z >= 0 ? 1 / (1 + e) : e / (1 + e); });
    assert.ok(g.segments.flat().some(([x]) => Math.abs(x - 0.123456789) < 0.000005)); valid(g, v);
  }
});

test('E2.7b: test-only tan проходить справжній sampler, із off-grid poles', async () => {
  const v = { ...view, xMin: -5, xMax: 5, yMin: -8, yMax: 8 };
  let calls = 0;
  const g = await sampleNumericalCurve({ evaluate(x) { calls++; return { ok: true, value: Math.tan(x) }; },
    enclose(a, b) {
      const pole = Math.ceil((a - Math.PI / 2) / Math.PI) <= Math.floor((b - Math.PI / 2) / Math.PI);
      const lo = Math.tan(a), hi = Math.tan(b);
      return { domain: pole ? 'uncertain' : lo > v.yMax || hi < v.yMin ? 'outside' : 'valid',
        range: pole ? [-Infinity, Infinity] : [lo, hi],
        slope: pole ? [-Infinity, Infinity] : [lo <= 0 && hi >= 0 ? 1 : 1 + Math.min(lo * lo, hi * hi), 1 + Math.max(lo * lo, hi * hi)] };
    },
  }, v, createSamplingMeter());
  assert.ok(calls > 100); assert.equal(calls, g.stats.evaluations);
  for (const pole of [-3 * Math.PI / 2, -Math.PI / 2, Math.PI / 2, 3 * Math.PI / 2]) noBridge(g, pole);
  error(g, v, Math.tan); valid(g, v);
  assert.equal(calculator.prepareExplicitCurve({ id: 'c', source: '\\tan(x)' }).ok, false);
});

test('E2.7b: evaluations/vertices/depth/time/interval budgets дають явні gaps', async t => {
  for (const [budget, reason] of [[{ maxEvaluations: 4 }, 'evaluations'], [{ maxVertices: 2 }, 'vertices'],
    [{ maxDepth: 1 }, 'depth'], [{ maxIntervals: 1 }, 'intervals']] as const) {
    const g = await sample('1/x', view, budget);
    assert.ok(g.gaps.some(gap => gap.reason === reason), JSON.stringify(g));
    assert.ok(g.stats.evaluations <= (budget.maxEvaluations ?? 20000));
    assert.ok(g.stats.vertices <= (budget.maxVertices ?? 8192)); valid(g, view, budget);
  }
  const p = prepared('x^2'); let time = 0;
  const clock = t.mock.method(performance, 'now', () => ++time);
  const g = await sampleExplicitCurve(p, view, { maxTimeMs: 1 });
  clock.mock.restore();
  assert.equal(g.status, 'budget-exhausted'); assert.equal(g.gaps[0].reason, 'time'); valid(g, view, { maxTimeMs: 1 });
});

test('E2.7b: task yields дозволяють timer cancel, без parsing кожного семпла; clipping не змінює f(x)', async t => {
  const p = prepared('x^2');
  const parser = t.mock.method(ComputeEngine.prototype, 'parse', () => { throw new Error('per-sample parse'); });
  const g = await sampleExplicitCurve(p, view);
  assert.equal(parser.mock.callCount(), 0); assert.ok(g.stats.yields > 1); parser.mock.restore();
  let cancelled = false; setTimeout(() => { cancelled = true; }, 5);
  const aborted = await sampleExplicitCurve(p, view, { maxChunkEvaluations: 1 }, { cancelled: () => cancelled });
  assert.equal(aborted.status, 'cancelled'); assert.deepEqual(aborted.segments, []);
  assert.deepEqual(calculator.evaluateExplicitCurve(p, 10), { ok: true, value: 100 });
  const offscreen = await sampleExplicitCurve(p, { ...view, yMin: -1, yMax: 0 });
  assert.ok(offscreen.gaps.some(gap => gap.reason === 'offscreen'));
  assert.deepEqual(calculator.evaluateExplicitCurve(p, 10), { ok: true, value: 100 });
});

test('E2.7b: frame budgets спільні для кривих, source/ID/metadata і локальні відмови атомарні', async () => {
  const snapshot = { rows: [{ id: 'a', source: 'a=2' }], plot: { curves: [
    { id: 'one', source: 'a*x' }, { id: 'two', source: 'x^2' }, { id: 'bad', source: 'q+x' },
  ], viewport: view, budget: { maxEvaluations: 150 } } };
  const response = await createSnapshotEvaluator()(snapshot, () => false);
  assert.ok(response?.geometry);
  assert.ok(isComputeSnapshot(snapshot)); assert.ok(isPlotGeometry(response.geometry), JSON.stringify(response.geometry));
  assert.ok(response.geometry.curves.reduce((n, c) => {
    if (!c.result.ok) return n;
    assert.ok(!('kind' in c.result.value));
    return n + c.result.value.stats.evaluations;
  }, 0) <= 150);
  assert.equal(response.geometry.curves[2].result.ok, false);
  const envelope = { type: 'result', sessionId: 's', requestId: 'r', documentEpoch: 1, mathRevision: 0, inputRevision: 0, viewportRevision: 0, ...response };
  assert.ok(isComputeResponse(envelope));
  for (const mutate of [
    (g: any) => { g.curves[0].result.value.segments[0][0][1] = Infinity; },
    (g: any) => { g.curves[0].result.value.stats.vertices++; },
    (g: any) => { g.curves[0].result.value.segments[0][0][0] = view.xMin - 1; },
    (g: any) => { g.curves[0].result.value.segments = []; },
    (g: any) => { g.curves[0].result.value.status = 'cancelled'; },
    (g: any) => { g.curves[0].result.value.segments = [new Float64Array([0, 1])]; },
  ]) {
    const malformed: any = structuredClone(envelope); mutate(malformed.geometry); assert.equal(isComputeResponse(malformed), false);
  }
  assert.deepEqual(structuredClone(response), response);
});

test('E2.7b: viewport/curve count/source/budget та фактичний JSON wire size обмежені', () => {
  const input = { rows: [], plot: { curves: [{ id: 'c', source: 'x' }], viewport: view } };
  for (const mutate of [
    (s: any) => { s.plot.viewport.xMin = s.plot.viewport.xMax; },
    (s: any) => { s.plot.viewport.width = 16385; },
    (s: any) => { s.plot.viewport.yMax = Infinity; },
    (s: any) => { s.plot.curves = Array.from({ length: 9 }, (_, n) => ({ id: String(n), source: 'x' })); },
    (s: any) => { s.plot.curves.push(s.plot.curves[0]); },
    (s: any) => { s.plot.curves[0].source = 'x'.repeat(200001); },
    (s: any) => { s.plot.budget = { maxEvaluations: 20001 }; },
    (s: any) => { s.plot.budget = { maxDepth: 0 }; },
    (s: any) => { Object.defineProperty(s.plot, 'budget', { get() { throw new Error('getter'); }, enumerable: true }); },
  ]) { const malformed: any = structuredClone(input); mutate(malformed); assert.equal(isComputeSnapshot(malformed), false); }
  // Escaped control characters fit the string-unit budget but exceed the
  // actual JSON UTF-16 byte envelope. The wire guard must count both.
  assert.equal(isWireData({ x: '\0'.repeat(Math.floor(WIRE_LIMITS.maxBytes / 12) + 1) }), false);
  assert.ok(isComputeSnapshot(input));
});

for (const fixture of peakCases) test(`E2.7b refinement: ${fixture.name}, незалежні точки всередині піку`, async () => {
  const p = prepared(fixture.source);
  for (const x of fixture.probes) {
    const point = calculator.evaluateExplicitCurve(p, x);
    assert.ok(point.ok);
    assert.ok(Math.abs(point.value - fixture.expected(x)) < 1e-10);
  }
  assert.equal(fixture.expected(fixture.center), 1);
  const g = await sampleExplicitCurve(p, fixture.viewport);
  peakError(g, fixture);
  assert.equal(g.status, 'sampled'); assert.deepEqual(g.gaps, []);
  error(g, fixture.viewport, fixture.expected); valid(g, fixture.viewport);
});

test('E2.7b refinement: невирішений пік має gap при вичерпанні depth/evaluations', async () => {
  for (const fixture of peakCases.slice(0, 2)) for (const budget of [{ maxDepth: 5 }, { maxEvaluations: 70 }]) {
    const g = await sample(fixture.source, fixture.viewport, budget);
    assert.equal(g.status, 'budget-exhausted');
    noBridge(g, fixture.center); valid(g, fixture.viewport, budget);
    assert.ok(g.gaps.some(gap => gap.reason === (budget.maxDepth ? 'depth' : 'evaluations')));
  }
  const unknown = await sampleNumericalCurve({
    evaluate: () => ({ ok: true, value: 0 }),
    enclose: () => ({ domain: 'valid', range: [-1, 1], slope: [-Infinity, Infinity] }),
  }, view, createSamplingMeter({ maxDepth: 3 }));
  assert.equal(unknown.status, 'budget-exhausted'); assert.deepEqual(unknown.segments, []);
  assert.ok(unknown.gaps.every(gap => gap.reason === 'depth'));
});

test('E2.7b refinement: пік поверх похилої прямої й композиція визначень', async () => {
  const fixture = peakCases[0];
  const p = calculator.prepareExplicitCurve({ id: 'c', source: '5x+f(x)' }, [
    { id: 'f', source: `f(t)=${fixture.source.replaceAll('x', 't')}` },
  ]);
  assert.ok(p.ok);
  const v = { ...fixture.viewport, yMin: -12, yMax: 12 };
  const g = await sampleExplicitCurve(p.value, v);
  const expected = (x: number) => 5 * x + fixture.expected(x);
  peakError(g, { ...fixture, expected, viewport: v });
  assert.equal(g.status, 'sampled'); error(g, v, expected);
});

test('E2.7b refinement: AST bounds містять незалежні значення й secant slopes', () => {
  const cases: [string, number, number, (x: number) => number][] = [
    ['2x+1', -2, 2, x => 2 * x + 1], ['x^2', -2, 2, x => x * x],
    ['x*x*x', -2, 1, x => x ** 3], ['1/(x-0.11)', 0.12, 0.3, x => 1 / (x - 0.11)],
    ['\\sqrt{x}', 0, 3, Math.sqrt], ['\\sqrt[3]{x}', -3, -0.1, Math.cbrt],
    ['x^{2/3}', -3, -0.1, x => Math.cbrt(x) ** 2], ['2^x', -2, 2, x => 2 ** x],
    ['x^x', 0.1, 2, x => x ** x], ['relu(1-10000(x-0.11)^2)', 0.09, 0.13, x => Math.max(0, 1 - 10000 * (x - 0.11) ** 2)],
    ['sigmoid(10x)', -0.5, 0.7, x => (1 + Math.tanh(5 * x)) / 2],
  ];
  for (const [source, a, b, expected] of cases) {
    const p = prepared(source), enclosure = createDomainCheck(p.rawAst, () => {}, { ...view, yMin: -1000, yMax: 1000 }, p.limits)(a, b);
    assert.equal(enclosure.domain, 'valid', source);
    for (let i = 0; i < 40; i++) {
      const x = a + (b - a) * i / 40, next = a + (b - a) * (i + 1) / 40;
      const y = expected(x), slope = (expected(next) - y) / (next - x);
      assert.ok(enclosure.range[0] <= y + 1e-12 && y - 1e-12 <= enclosure.range[1], source);
      assert.ok(enclosure.slope[0] <= slope + 1e-10 && slope - 1e-10 <= enclosure.slope[1], source);
    }
  }
});

for (const fixture of powerCases) for (const form of powerForms(fixture)) {
  test(`E2.7b Power: ${fixture.name}, ${form.name}, point/range/slope`, () => {
    const result = calculator.prepareExplicitCurve({ id: 'c', source: form.source }, form.rows);
    assert.ok(result.ok);
    const p = result.value;
    const enclosure = createDomainCheck(p.rawAst, () => {}, fixture.viewport, p.limits)(2, 3);
    assert.deepEqual(calculator.evaluateExplicitCurve(p, 3), { ok: true, value: fixture.atThree });
    for (const x of [2, 2.1, 2.5, 2.9, 3]) {
      const point = calculator.evaluateExplicitCurve(p, x);
      assert.ok(point.ok); assert.ok(Math.abs(point.value - fixture.expected(x)) < 1e-12);
      const slope = fixture.numeric * Math.exp((fixture.numeric - 1) * Math.log(x));
      assert.ok(enclosure.range[0] <= point.value && point.value <= enclosure.range[1], JSON.stringify(enclosure));
      assert.ok(enclosure.slope[0] <= slope && slope <= enclosure.slope[1], JSON.stringify(enclosure));
    }
    for (const [a, b] of [[2, 2.1], [2.3, 2.7], [2.9, 3]]) {
      const secant = (fixture.expected(b) - fixture.expected(a)) / (b - a);
      assert.ok(enclosure.slope[0] <= secant && secant <= enclosure.slope[1], JSON.stringify(enclosure));
    }
    assert.equal(enclosure.domain, 'valid');
  });
  test(`E2.7b Power: ${fixture.name}, ${form.name}, visible geometry`, async () => {
    const result = calculator.prepareExplicitCurve({ id: 'c', source: form.source }, form.rows);
    assert.ok(result.ok);
    const g = await sampleExplicitCurve(result.value, fixture.viewport);
    powerError(g, fixture); error(g, fixture.viewport, fixture.expected); valid(g, fixture.viewport);
  });
}

test('E2.7b Power: negative exact branch, zero and mixed branches', async () => {
  for (const fixture of powerCases) for (const form of powerForms(fixture)) {
    const result = calculator.prepareExplicitCurve({ id: 'c', source: form.source }, form.rows);
    assert.ok(result.ok);
    const p = result.value, v = { ...view, yMin: -5, yMax: 5 };
    const enclose = createDomainCheck(p.rawAst, () => {}, v, p.limits);
    for (const x of [-3, -2, -1]) assert.deepEqual(calculator.evaluateExplicitCurve(p, x), { ok: true, value: x });
    const negative = enclose(-3, -1);
    assert.equal(negative.domain, 'valid');
    assert.ok(negative.range[0] <= -3 && negative.range[1] >= -1);
    assert.ok(negative.slope[0] <= 1 && negative.slope[1] >= 1);
    const zero = calculator.evaluateExplicitCurve(p, 0);
    assert.equal(zero.ok, fixture.numeric > 0);
    assert.equal(enclose(0, 0).domain, fixture.numeric > 0 ? 'valid' : 'invalid');
    assert.equal(enclose(-1, 1).domain, 'uncertain');
    if (fixture.numeric === 0) {
      const g = await sampleExplicitCurve(p, v);
      noBridge(g, 0);
      assert.ok(g.segments.some(s => s[0][0] > 0));
      assert.ok(g.segments.some(s => s.at(-1)![0] < 0));
    }
  }
  for (const [source, expected, slope] of [
    ['x^{1+0.2^{1000}}', 2, -1], ['x^{2/3}', Math.cbrt(4), -2 / (3 * Math.cbrt(2))],
  ] as const) {
    const p = prepared(source), e = createDomainCheck(p.rawAst, () => {}, view, p.limits)(-2.1, -1.9);
    const point = calculator.evaluateExplicitCurve(p, -2); assert.ok(point.ok);
    assert.ok(Math.abs(point.value - expected) < 1e-12);
    assert.equal(e.domain, 'valid');
    assert.ok(e.range[0] <= expected && expected <= e.range[1]);
    assert.ok(e.slope[0] <= slope && slope <= e.slope[1]);
  }
  const even = prepared('x^{1.00000000000000000000001}');
  assert.equal(createDomainCheck(even.rawAst, () => {}, view, even.limits)(-3, -1).domain, 'invalid');
  for (const exponent of ['0', '-1', '1', '2', '1/3']) {
    const p = prepared(`x^{${exponent}}`), e = createDomainCheck(p.rawAst, () => {}, view, p.limits)(0, 0);
    const point = calculator.evaluateExplicitCurve(p, 0);
    assert.equal(e.domain, point.ok ? 'valid' : 'invalid');
    if (point.ok) assert.ok(e.range[0] <= point.value && point.value <= e.range[1]);
  }
});

test('E2.7b Power: constant numeric evaluation preserves raw holes, arguments and budgets', async () => {
  const cases = [
    { source: 'x^{0*(1/0)+1}', rows: [], reason: 'divide-by-zero' },
    { source: 'x^{f(1/0)}', rows: [{ id: 'f', source: 'f(t)=1' }], reason: 'divide-by-zero' },
  ];
  for (const { source, rows, reason } of cases) {
    const result = calculator.prepareExplicitCurve({ id: 'c', source }, rows);
    assert.ok(result.ok);
    const p = result.value, point = calculator.evaluateExplicitCurve(p, 2);
    assert.equal(point.ok, false);
    if (!point.ok) assert.equal(point.diagnostic.reason, reason);
    const g = await sampleExplicitCurve(p, view);
    assert.deepEqual(g.segments, []);
    assert.ok(g.gaps.every(gap => gap.reason === 'domain'));
  }
  // Exact proofs must neither consume the positive branch's rational budget
  // nor silently certify a negative branch that point evaluation rejects.
  for (const [source, budget] of [
    ['x^{1+0.2^{1000}}', { maxRationalBits: 32 }],
    ['x^{9007199254740993-9007199254739968}', { maxAbsExponent: 1024 }],
  ] as const) {
    const result = calculator.prepareExplicitCurve({ id: 'c', source }, [], budget);
    assert.ok(result.ok);
    const p = result.value;
    const positive = calculator.evaluateExplicitCurve(p, 1);
    assert.ok(positive.ok);
    assert.equal(calculator.evaluateExplicitCurve(p, -1).ok, false);
    const enclose = createDomainCheck(p.rawAst, () => {}, view, p.limits);
    assert.equal(enclose(1, 1).domain, 'valid');
    assert.equal(enclose(-1, -1).domain, 'uncertain');
  }
});
