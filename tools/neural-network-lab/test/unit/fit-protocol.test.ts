import assert from 'node:assert/strict';
import test from 'node:test';
import { createCalculatorRuntime } from '../../src/calculator/dependencies.ts';
import { DOCUMENT_LIMITS } from '../../src/calculator/limits.ts';
import { REAL_LIMITS } from '../../src/math/contract.ts';
import { estimateExplicitCurveBounds } from '../../src/plot/sampling/bounds.ts';
import type { EstimatedCurveBounds } from '../../src/plot/sampling/bounds.ts';
import { fitCurveViewport } from '../../src/plot/fit-curve.ts';
import { SAMPLING_LIMITS } from '../../src/plot/sampling/contract.ts';
import { decodeFitEstimate, encodeFitEstimate, FIT_WIRE_LIMITS, isFitBoundsOutcome, isFitInput,
  isFitResponse, isFitSnapshot, matchesFitRequest } from '../../src/workers/fit-protocol.ts';
import type { FitBoundsOutcome, FitCancel, FitCancelled, FitRequest, FitResponse, FitResult } from '../../src/workers/fit-protocol.ts';
import { isComputeInput, isComputeResponse, isWireData, WIRE_LIMITS } from '../../src/workers/protocol.ts';
import { peakCases } from '../fixtures/sampling-peaks.ts';
import { powerCases, powerForms } from '../fixtures/sampling-power.ts';

type Mutable<T> = { -readonly [K in keyof T]: Mutable<T[K]> };
const request = (): Mutable<FitRequest> => ({
  type: 'fit-request', protocol: 1, purpose: 'fit', sessionId: 'fit-session', requestId: 'fit-1', intentId: 'intent-1',
  documentEpoch: 1, mathRevision: 2, inputRevision: 3, viewportRevision: 4,
  snapshot: {
    curve: { id: 'curve', source: '2x+1' }, rows: [],
    viewport: { xMin: -2, xMax: 2, yMin: -1, yMax: 1 }, extent: { width: 800, height: 600 },
    interval: { xMin: -2, xMax: 2 }, accuracy: { absoluteTolerance: 0.1, relativeTolerance: 0 },
    limits: { preparation: { ...REAL_LIMITS, ...DOCUMENT_LIMITS }, sampling: { ...SAMPLING_LIMITS } },
  },
});
// Незалежний ручний y=2x+1: [-3,5], три точні проби, нульові residuals.
const linear = (): FitBoundsOutcome => ({
  status: 'estimated', interval: { xMin: -2, xMax: 2 }, accuracy: { absoluteTolerance: 0.1, relativeTolerance: 0 },
  coverage: [{ interval: { xMin: -2, xMax: 2, xMinClosed: true, xMaxClosed: true },
    enclosure: { domain: 'valid', range: [-3, 5], slope: [2, 2] } }], coverageComplete: true,
  probes: [[-2, -3], [0, 1], [2, 5]], bounds: [-3, 5], sampleBounds: [-3, 5], residuals: [0, 0], tolerance: 0.1,
  stats: { evaluations: 3, enclosures: 1, astChecks: 3, records: 4, depth: 0, yields: 1, elapsedMs: 2 },
});
function response(r = request(), result: FitResult['result'] = linear()): Mutable<FitResult> {
  return { ...r, type: 'fit-result', snapshot: structuredClone(r.snapshot), result } as Mutable<FitResult>;
}
function cancel(r = request()): FitCancel {
  const { snapshot: _, ...identity } = r;
  return { ...identity, type: 'fit-cancel' };
}
const ack = (r = request()): FitCancelled => ({ ...cancel(r), type: 'fit-cancelled' });
// Мутації навмисно порушують schema за межами TypeScript.
type Payload = Record<string, any>;
function rejects(base: unknown, mutations: readonly ((v: Payload) => void)[], guard: (v: unknown) => boolean) {
  for (const [index, mutate] of mutations.entries()) {
    const v = structuredClone(base) as Payload;
    mutate(v); assert.equal(guard(v), false, `mutation ${index}: ${JSON.stringify(v).slice(0, 500)}`);
  }
}

test('E2.9d.2e: незалежні request/result/cancel/ack, authoritative контекст та точна identity', () => {
  const r = request(), result = response(r);
  assert.ok(isFitSnapshot(r.snapshot)); assert.ok(isFitInput(r)); assert.ok(isFitResponse(result));
  assert.ok(isFitInput(cancel(r))); assert.ok(isFitResponse(ack(r)));
  assert.ok(matchesFitRequest(result, r)); assert.ok(matchesFitRequest(ack(r), r));
  const context = request();
  context.snapshot.rows = [{ id: 'a', source: 'a=2' }, { id: 'f', source: 'f(t)=a*t+1' }];
  context.snapshot.curve = { id: 'call', source: 'f(x)' };
  assert.ok(isFitInput(context)); assert.ok(matchesFitRequest(response(context), context));
  // Порядок полів не є identity; порядок authoritative rows — є.
  const reordered = { ...result, snapshot: { ...result.snapshot, curve: { source: '2x+1', id: 'curve' } } };
  assert.ok(matchesFitRequest(reordered, r));
  const wrongOrder = response(context); wrongOrder.snapshot.rows = [...context.snapshot.rows].reverse();
  assert.ok(isFitResponse(wrongOrder)); assert.equal(matchesFitRequest(wrongOrder, context), false);
  for (const key of ['sessionId', 'requestId', 'intentId', 'documentEpoch', 'mathRevision', 'inputRevision', 'viewportRevision']) {
    for (const original of [result, ack(r)]) {
      const foreign = structuredClone(original) as Payload;
      foreign[key] = typeof foreign[key] === 'number' ? foreign[key] + 1 : `${foreign[key]}-other`;
      assert.ok(isFitResponse(foreign)); assert.equal(matchesFitRequest(foreign, r), false, key);
    }
  }
  for (const mutate of [
    (v: Payload) => { v.snapshot.curve.source = '2*x+1'; }, (v: Payload) => { v.snapshot.curve.id = 'other'; },
    (v: Payload) => { v.snapshot.rows = [{ id: 'a', source: 'a=7' }]; },
    (v: Payload) => { v.snapshot.viewport.yMax = 5; }, (v: Payload) => { v.snapshot.extent.width = 801; },
    (v: Payload) => { v.snapshot.limits.preparation.maxOperations--; }, (v: Payload) => { v.snapshot.limits.sampling.maxDepth--; },
    (v: Payload) => { v.snapshot.accuracy.absoluteTolerance = v.result.accuracy.absoluteTolerance = v.result.tolerance = 0.2; },
  ]) {
    const foreign = structuredClone(result); mutate(foreign);
    assert.ok(isFitResponse(foreign)); assert.equal(matchesFitRequest(foreign, r), false);
  }
  const zero = request(); zero.snapshot.viewport.xMin = zero.snapshot.interval.xMin = -0;
  const zeroResult = response(zero); (zeroResult.result as Payload).interval.xMin = -0;
  (zeroResult.result as Payload).coverage[0].interval.xMin = -0;
  (zeroResult.result as Payload).probes[0][0] = -0;
  (zeroResult.result as Payload).probes[1][0] = 1;
  (zeroResult.result as Payload).probes[0][1] = 1;
  (zeroResult.result as Payload).probes[1][1] = 3;
  (zeroResult.result as Payload).coverage[0].enclosure.range = [1, 5];
  (zeroResult.result as Payload).bounds = (zeroResult.result as Payload).sampleBounds = [1, 5];
  assert.ok(matchesFitRequest(zeroResult, zero));
  const otherZero = structuredClone(zero); otherZero.snapshot.viewport.xMin = otherZero.snapshot.interval.xMin = 0;
  assert.equal(matchesFitRequest(zeroResult, otherZero), false);
});

test('E2.9d.2e: незалежне sqrt coverage — invalid, singleton endpoint, open valid interval', () => {
  const r = request(); r.snapshot.curve.source = '\\sqrt{x}';
  const v = linear() as Payload;
  v.coverage = [
    { interval: { xMin: -2, xMax: 0, xMinClosed: true, xMaxClosed: false },
      enclosure: { domain: 'invalid', range: ['-infinity', '+infinity'], slope: ['-infinity', '+infinity'] } },
    { interval: { xMin: 0, xMax: 0, xMinClosed: true, xMaxClosed: true },
      enclosure: { domain: 'valid', range: [0, 0], slope: ['-infinity', '+infinity'] } },
    { interval: { xMin: 0, xMax: 2, xMinClosed: false, xMaxClosed: true },
      enclosure: { domain: 'valid', range: [0, Math.SQRT2], slope: [0, '+infinity'] } },
  ];
  v.bounds = v.sampleBounds = [0, Math.SQRT2]; v.probes = [[0, 0], [1, 1], [2, Math.SQRT2]];
  v.stats.enclosures = 3; v.stats.records = 6;
  assert.ok(matchesFitRequest(response(r, v as FitBoundsOutcome), r));
  const decoded = decodeFitEstimate(v, r.snapshot)!;
  assert.equal(decoded.coverage[0].enclosure.domain, 'invalid');
  assert.deepEqual(decoded.coverage[0].enclosure.range, [-Infinity, Infinity]);
  assert.deepEqual(decoded.coverage[2].enclosure.slope, [0, Infinity]);
  assert.deepEqual(encodeFitEstimate(decoded, r.snapshot), v);
  rejects(v, [
    x => { x.coverage[0].interval.xMaxClosed = true; }, // подвійний endpoint
    x => { x.coverage[1].interval.xMinClosed = false; }, // singleton не може бути відкритим
    x => { x.coverage.splice(1, 1); }, // втрачений допустимий endpoint 0
    x => { x.coverage[2].interval.xMin = 0.1; }, // пропуск
    x => { x.coverage[2].interval.xMin = -0.1; }, // перетин
    x => { x.coverage[0].enclosure.domain = 'uncertain'; },
    x => { x.probes.push([-1, 0]); x.stats.records++; x.stats.evaluations++; },
    x => { x.probes.shift(); }, // закритий valid endpoint без проби
    x => { x.coverage[2].enclosure.range = [0, '+infinity']; },
    x => { x.coverage[2].enclosure.slope = ['+infinity', '-infinity']; },
  ], x => isFitBoundsOutcome(x, r.snapshot));
});

test('E2.9d.2e: invalid/uncertain не губляться, partial/budget/cancel/empty не стають success', () => {
  const r = request();
  const unknown: FitBoundsOutcome = {
    status: 'cancelled', interval: r.snapshot.interval, accuracy: r.snapshot.accuracy, coverageComplete: false,
    coverage: [{ interval: { ...r.snapshot.interval, xMinClosed: true, xMaxClosed: true },
      enclosure: { domain: 'uncertain', range: ['-infinity', '+infinity'], slope: ['-infinity', '+infinity'] } }],
    probes: [], stats: { evaluations: 0, enclosures: 0, astChecks: 0, records: 1, depth: 0, yields: 1, elapsedMs: 0 },
  };
  for (const v of [unknown, { ...unknown, status: 'unresolved', reason: 'resolution' },
    { ...unknown, status: 'budget-exhausted', reason: 'vertices' },
    { ...unknown, status: 'budget-exhausted', reason: 'point-budget', diagnostic: { code: 'operation-budget', message: 'Бюджет.' } },
    { ...unknown, status: 'unresolved', reason: 'point-runtime', diagnostic: { code: 'domain-error', message: 'Область.' } },
  ]) {
    assert.ok(isFitBoundsOutcome(v, r.snapshot)); assert.ok(isWireData(v));
    assert.equal(isFitBoundsOutcome({ ...v, status: 'estimated', bounds: [0, 0], sampleBounds: [0, 0], residuals: [0, 0], tolerance: 0.1 }, r.snapshot), false);
    assert.equal(isFitBoundsOutcome({ ...v, status: 'empty-domain', coverageComplete: true }, r.snapshot), false);
    assert.equal(isFitBoundsOutcome({ ...v, bounds: [0, 0] }, r.snapshot), false);
  }
  // Навіть повне domain coverage у зупиненій оцінці не є завершенням accuracy loop.
  const { bounds: _, sampleBounds: __, residuals: ___, tolerance: ____, ...complete } = linear() as Extract<FitBoundsOutcome, { status: 'estimated' }>;
  for (const status of ['cancelled', 'unresolved', 'budget-exhausted']) {
    const stopped = { ...complete, status, ...(status === 'unresolved' ? { reason: 'resolution' } : status === 'budget-exhausted' ? { reason: 'vertices' } : {}) };
    assert.ok(isFitBoundsOutcome(stopped, r.snapshot));
    const decoded = decodeFitEstimate(stopped, r.snapshot)!;
    assert.equal(fitCurveViewport(r.snapshot.viewport, decoded, r.snapshot.extent, { kind: 'range' }).status, 'not-estimated');
    assert.equal(isFitBoundsOutcome({ ...stopped, ...linear(), reason: 'vertices' }, r.snapshot), false);
  }
  const empty = { ...unknown, status: 'empty-domain', coverageComplete: true,
    coverage: [{ ...unknown.coverage[0], enclosure: { ...unknown.coverage[0].enclosure, domain: 'invalid' } }],
    stats: { ...unknown.stats, enclosures: 1, astChecks: 1 } };
  assert.ok(isFitBoundsOutcome(empty, r.snapshot));
  assert.equal(isFitBoundsOutcome({ ...empty, coverage: [] }, r.snapshot), false);
  assert.ok(isFitResponse(response(r, { status: 'preparation-failed', diagnostic: { code: 'unknown-symbol', message: 'Невідомий символ.' } })));
});

test('E2.9d.2e: schema, coverage, числа, точність і statistics відхиляють підміни', () => {
  const r = request();
  rejects(response(r), [
    v => { v.purpose = 'plot'; }, v => { v.protocol = 2; }, v => { v.type = 'result'; },
    v => { v.extra = true; }, v => { v.result.extra = true; }, v => { v.snapshot.extra = true; },
    ...Object.keys(response(r)).map(k => (v: Payload) => { delete v[k]; }),
    ...Object.keys(linear()).map(k => (v: Payload) => { delete v.result[k]; }),
    v => { v.sessionId = ''; }, v => { v.intentId = 'x'.repeat(129); }, v => { v.requestId = null; },
    ...['documentEpoch', 'mathRevision', 'inputRevision', 'viewportRevision'].flatMap(k => [
      (v: Payload) => { v[k] = -1; }, (v: Payload) => { v[k] = Number.MAX_SAFE_INTEGER + 1; }, (v: Payload) => { delete v[k]; },
    ]),
    v => { v.result.interval.xMin = -3; }, v => { v.result.interval.extra = true; },
    v => { v.result.accuracy.absoluteTolerance = 0.2; },
    v => { v.result.coverageComplete = false; }, v => { v.result.coverageComplete = 1; },
    v => { v.result.coverage[0].interval.xMin = -1; }, v => { v.result.coverage[0].interval.xMax = 1; },
    v => { v.result.coverage[0].interval.xMinClosed = false; }, v => { v.result.coverage[0].interval.xMaxClosed = false; },
    v => { v.result.coverage[0].interval.extra = true; }, v => { v.result.coverage[0].enclosure.extra = true; },
    v => { v.result.coverage[0].enclosure.domain = 'offscreen'; }, v => { v.result.coverage[0].enclosure.domain = 'invalid'; },
    v => { v.result.coverage[0].enclosure.range = [5, -3]; }, v => { v.result.coverage[0].enclosure.range[1] = 4; },
    v => { v.result.coverage[0].enclosure.range = ['-infinity', '+infinity']; },
    v => { v.result.bounds = [-4, 5]; }, v => { v.result.bounds = [5, -3]; },
    v => { v.result.sampleBounds = [-2, 5]; }, v => { v.result.residuals = [0.1, 0]; },
    v => { v.result.tolerance = 0.2; }, v => { v.result.tolerance = -1; },
    v => { v.result.probes[1] = [3, 7]; }, v => { v.result.probes[1] = [-2, -3]; },
    v => { v.result.probes[1] = [0, 6]; }, v => { v.result.probes[1].push(2); },
    v => { v.result.stats.evaluations = 2; }, v => { v.result.stats.records = 3; },
    v => { v.result.stats.records = 4000; },
    v => { v.result.stats.enclosures = 0; }, v => { v.result.stats.depth = SAMPLING_LIMITS.maxDepth + 1; },
    v => { v.result.stats.enclosures = SAMPLING_LIMITS.maxIntervals + 1; },
    v => { v.result.stats.evaluations = SAMPLING_LIMITS.maxEvaluations + 1; },
    v => { v.result.stats.records = SAMPLING_LIMITS.maxVertices + 1; },
    v => { v.result.stats.elapsedMs = -1; }, v => { v.result.stats.yields = 0.5; },
    v => { v.result.stats.astChecks = -1; }, v => { v.result.stats.extra = 1; },
    v => { v.result.shape = { kind: 'singleton', value: 1 }; }, v => { v.result.singleton = true; },
    ...[NaN, Infinity, -Infinity].flatMap(n => [
      (v: Payload) => { v.result.bounds[0] = n; }, (v: Payload) => { v.result.probes[0][1] = n; },
      (v: Payload) => { v.result.coverage[0].enclosure.range[0] = n; },
      (v: Payload) => { v.result.coverage[0].enclosure.slope[0] = n; },
      (v: Payload) => { v.result.stats.elapsedMs = n; }, (v: Payload) => { v.result.tolerance = n; },
    ]),
  ], isFitResponse);
  const split = linear() as Payload;
  split.coverage = [
    { interval: { xMin: -2, xMax: 0, xMinClosed: true, xMaxClosed: true }, enclosure: { domain: 'valid', range: [-3, 1], slope: [2, 2] } },
    { interval: { xMin: 0, xMax: 2, xMinClosed: false, xMaxClosed: true }, enclosure: { domain: 'valid', range: [1, 5], slope: [2, 2] } },
  ];
  split.stats.records = 5; split.stats.enclosures = 3;
  assert.equal(isFitBoundsOutcome(split, r.snapshot), true);
  split.probes[1][1] = 4; // global extrema/residuals ті самі, локальний enclosure суперечить пробі.
  assert.equal(isFitBoundsOutcome(split, r.snapshot), false);
  const wide = linear() as Payload; wide.coverage[0].enclosure.range = wide.bounds = [-4, 5]; wide.residuals = [1, 0];
  assert.equal(isFitBoundsOutcome(wide, r.snapshot), false, 'residual перевищує точність');
  const relative = request(); relative.snapshot.accuracy = { absoluteTolerance: 0, relativeTolerance: 0.125 };
  wide.accuracy = relative.snapshot.accuracy; wide.tolerance = 1;
  assert.ok(isFitBoundsOutcome(wide, relative.snapshot), 'той самий residual у явному relative допуску');
  rejects(r, [
    v => { v.purpose = 'evaluate'; }, v => { v.snapshot.interval.xMin = -1; },
    v => { v.snapshot.viewport.yMax = v.snapshot.viewport.yMin; }, v => { v.snapshot.extent.width = 1.5; },
    v => { v.snapshot.extent.height = PLOT_DIMENSION_PLUS_ONE; },
    v => { v.snapshot.curve.source = () => 2; }, v => { v.snapshot.curve.ast = ['Add', 1, 1]; },
    v => { v.snapshot.rows = [{ id: 'curve', source: 'a=1' }]; },
    v => { v.snapshot.rows = [{ id: 'a', source: 'a=1' }, { id: 'a', source: 'a=2' }]; },
    v => { v.snapshot.accuracy.absoluteTolerance = v.snapshot.accuracy.relativeTolerance = 0; },
    v => { v.snapshot.accuracy.relativeTolerance = 1; }, v => { v.snapshot.accuracy.relativeTolerance = -1; },
    v => { v.snapshot.accuracy.absoluteTolerance = NaN; }, v => { v.snapshot.accuracy.units = 'pixels'; },
    ...(['preparation', 'sampling'] as const).flatMap(group => Object.keys(r.snapshot.limits[group]).flatMap(k => [
      (v: Payload) => { delete v.snapshot.limits[group][k]; },
      (v: Payload) => { v.snapshot.limits[group][k] = 0; },
      (v: Payload) => { v.snapshot.limits[group][k] = 1.5; },
      (v: Payload) => { v.snapshot.limits[group][k]++; },
    ])),
    v => { v.snapshot.limits.sampling.extra = 1; }, v => { v.snapshot.limits.preparation.extra = 1; },
  ], isFitInput);
  rejects(cancel(), [v => { v.snapshot = r.snapshot; }, v => { v.type = 'cancel'; }, v => { v.purpose = 'plot'; }], isFitInput);
  rejects(ack(), [v => { v.result = linear(); }, v => { v.type = 'cancelled'; }, v => { v.protocol = 2; }], isFitResponse);
});
const PLOT_DIMENSION_PLUS_ONE = 16_385;

test('E2.9d.2e: plain bounded data, accessors/cycles/prototypes/sparse arrays та oversize', () => {
  const r = request(); let reads = 0;
  const accessor = { ...r, get snapshot() { reads++; throw new Error('getter'); } };
  const cyclic = request() as Payload; cyclic.snapshot.rows.push(cyclic);
  const sparse = request(); sparse.snapshot.rows = new Array(1);
  const symbol = request(); Object.defineProperty(symbol, Symbol('x'), { value: 1, enumerable: true });
  const hidden = request(); Object.defineProperty(hidden.snapshot, 'hidden', { value: 1 });
  const inherited = Object.assign(Object.create({ extra: true }), r);
  const revoked = Proxy.revocable({}, {}); revoked.revoke();
  const tooManyRows = request(); tooManyRows.snapshot.rows = Array.from({ length: DOCUMENT_LIMITS.maxRows }, (_, i) => ({ id: `r${i}`, source: 'a=1' }));
  const longSource = request(); longSource.snapshot.curve.source = 'x'.repeat(REAL_LIMITS.maxSourceLength + 1);
  const longTotal = request(); longTotal.snapshot.rows = Array.from({ length: 11 }, (_, i) => ({ id: `r${i}`, source: 'x'.repeat(20_000) }));
  const lower = request(); lower.snapshot.limits.preparation.maxRows = 1; lower.snapshot.rows = [{ id: 'a', source: 'a=1' }];
  const hugeProbes = response() as Payload; hugeProbes.result.probes = new Array(SAMPLING_LIMITS.maxVertices + 1).fill([0, 1]);
  const hugeCoverage = response() as Payload; hugeCoverage.result.coverage = new Array(SAMPLING_LIMITS.maxIntervals + 1).fill(hugeCoverage.result.coverage[0]);
  let deep: unknown = 1; for (let i = 0; i <= WIRE_LIMITS.maxDepth; i++) deep = [deep];
  for (const v of [accessor, cyclic, sparse, inherited, symbol, hidden, revoked.proxy, tooManyRows, longSource, longTotal, lower,
    { ...r, x: new Date() }, { ...r, x: new Map() }, { ...r, x: new Uint8Array(1) }, { ...r, x: 1n },
    { ...r, x: deep }, { ...r, x: 'x'.repeat(WIRE_LIMITS.maxStringUnits + 1) },
    { ...r, x: new Array(WIRE_LIMITS.maxNodes + 1).fill(0) }, hugeProbes, hugeCoverage]) {
    assert.equal(isFitInput(v), false); assert.equal(isFitResponse(v), false);
  }
  assert.equal(reads, 0);
  const shared = request(); shared.snapshot.rows = [{ id: 'a', source: 'a=1' }];
  const plainNull = Object.assign(Object.create(null), shared);
  assert.ok(isFitInput(plainNull)); assert.ok(isFitInput(structuredClone(shared)));
  const escaped = response(request(), { status: 'preparation-failed', diagnostic: { code: 'engine-error', message: '\0'.repeat(Math.ceil(FIT_WIRE_LIMITS.maxOutcomeBytes / 12)) } });
  assert.ok(isWireData(escaped), 'outcome cap нижчий за загальний cap'); assert.equal(isFitResponse(escaped), false);
  // Повторні посилання дозволені, цикли — ні; переповнення clone/JSON bytes не обрізається.
  assert.ok(isWireData([shared.snapshot, shared.snapshot]));
  const large = { ...r, x: '\0'.repeat(Math.floor(WIRE_LIMITS.maxBytes / 12) + 1) };
  assert.equal(isWireData(large), false); assert.equal(isFitInput(large), false);
});

test('E2.9d.2e: round-trip справжніх estimated/empty/unresolved/budget/cancel outcomes c', async t => {
  const calculator = createCalculatorRuntime(); const statuses = new Set<string>();
  async function run(source: string, configure: (s: Payload) => void = () => {}, cancelled?: () => boolean) {
    const r = request(); r.snapshot.curve = { id: 'curve', source };
    r.snapshot.accuracy = { absoluteTolerance: 1e-12, relativeTolerance: 1e-3 }; configure(r.snapshot);
    assert.ok(isFitInput(r));
    const prepared = calculator.prepareExplicitCurve(r.snapshot.curve, r.snapshot.rows, r.snapshot.limits.preparation);
    assert.ok(prepared.ok, JSON.stringify(prepared));
    const raw = await estimateExplicitCurveBounds(prepared.value, r.snapshot.interval, r.snapshot.accuracy,
      r.snapshot.limits.sampling, { cancelled });
    statuses.add(raw.status);
    const encoded = encodeFitEstimate(raw, r.snapshot);
    assert.ok(isWireData(encoded)); assert.ok(matchesFitRequest(structuredClone(response(r, encoded)), r));
    assert.deepEqual(decodeFitEstimate(structuredClone(encoded), r.snapshot), raw);
    // JSON теж не перетворює Infinity на null (знак -0 зберігає саме structuredClone).
    assert.ok(isFitBoundsOutcome(JSON.parse(JSON.stringify(encoded)), r.snapshot));
    if (raw.coverage.some(p => !p.enclosure.range.every(Number.isFinite) || !p.enclosure.slope.every(Number.isFinite))) {
      assert.equal(isWireData(raw), false);
    }
    return raw;
  }
  for (const source of ['3', '2+1', '2x+1', 'x^2', 'sigmoid(x)', '\\sqrt{x}']) await run(source);
  for (const fixture of peakCases) {
    const raw = await run(fixture.source, s => {
      s.interval = { xMin: fixture.viewport.xMin, xMax: fixture.viewport.xMax };
      Object.assign(s.viewport, s.interval);
    });
    assert.equal(raw.status, 'estimated', fixture.name);
  }
  for (const fixture of powerCases) for (const form of powerForms(fixture)) {
    const raw = await run(form.source, s => {
      s.rows = form.rows; s.interval = { xMin: -3, xMax: -1 }; Object.assign(s.viewport, s.interval);
    });
    assert.equal(raw.status, 'estimated', form.source);
  }
  await run('0*(1/0)+x');
  for (const source of ['x/x', '0/x', '(x^2-1)/(x-1)']) await run(source, s => { s.limits.sampling.maxDepth = 2; });
  await run('f(x)', s => { s.rows = [{ id: 'a', source: 'a=2' }, { id: 'f', source: 'f(t)=a*t+1' }]; });
  for (const [a, b] of [[-2, -1], [-2, 0]]) await run('\\sqrt{x}', s => {
    s.interval = { xMin: a, xMax: b }; s.viewport.xMin = a; s.viewport.xMax = b;
  });
  for (const [limits, source, reason] of [
    [{ maxEvaluations: 1 }, 'x', 'evaluations'], [{ maxVertices: 1 }, 'x', 'vertices'],
    [{ maxIntervals: 1 }, 'x-x', 'intervals'], [{ maxDepth: 1 }, 'x-x', 'depth'],
    [{ maxIntervals: 2 }, '\\sqrt{x}', 'intervals'], [{ maxVertices: 3 }, '\\sqrt{x}', 'vertices'],
  ] as const) {
    const raw = await run(source, s => { Object.assign(s.limits.sampling, limits); });
    assert.ok(raw.status === 'budget-exhausted' && raw.reason === reason, JSON.stringify(raw));
  }
  const point = await run('x^2', s => { s.limits.preparation.maxOperations = 1; });
  assert.ok(point.status === 'budget-exhausted' && point.reason === 'point-budget');
  const pole = await run('1/x', s => { s.limits.sampling.maxDepth = 2; });
  assert.ok(pole.coverage.some(p => p.enclosure.domain === 'uncertain'));
  const unresolved = await run('x-x', s => {
    s.interval = { xMin: 1, xMax: 1 + Number.EPSILON }; s.viewport.xMin = 1; s.viewport.xMax = 1 + Number.EPSILON;
    s.accuracy = { absoluteTolerance: Number.MIN_VALUE, relativeTolerance: 0 };
  });
  assert.ok(unresolved.status === 'unresolved' && unresolved.reason === 'resolution');
  const overflow = await run('1e308*x');
  assert.ok(overflow.status === 'unresolved' && overflow.reason === 'nonfinite-arithmetic');
  await run('x', () => {}, () => true);
  let checks = 0;
  const midCancel = await run('x-x', s => { s.limits.sampling.maxChunkEvaluations = 1; }, () => ++checks >= 30);
  assert.equal(midCancel.status, 'cancelled'); assert.ok(midCancel.stats.astChecks > 0);
  let time = 0;
  const clock = t.mock.method(performance, 'now', () => ++time);
  const expired = await run('x^2', s => { s.limits.sampling.maxTimeMs = 1; });
  clock.mock.restore(); assert.ok(expired.status === 'budget-exhausted' && expired.reason === 'time');
  const bad = request(); bad.snapshot.curve.source = 'q+x';
  const preparation = calculator.prepareExplicitCurve(bad.snapshot.curve, bad.snapshot.rows, bad.snapshot.limits.preparation);
  assert.ok(!preparation.ok);
  assert.ok(matchesFitRequest(response(bad, { status: 'preparation-failed', diagnostic: preparation.diagnostic }), bad));
  assert.deepEqual([...statuses].sort(), ['budget-exhausted', 'cancelled', 'empty-domain', 'estimated', 'unresolved']);
});

test('E2.9d.2e: singleton — окрема довіра caller, рівні проби/малий span не є підставою', () => {
  const r = request(); const v = linear() as Payload;
  v.coverage[0].enclosure.range = [0, 0.001]; v.bounds = [0, 0.001];
  v.probes = [[-2, 0.0005], [0, 0.0005], [2, 0.0005]]; v.sampleBounds = [0.0005, 0.0005]; v.residuals = [0.0005, 0.0005];
  assert.equal(isFitBoundsOutcome(v, r.snapshot), true);
  const decoded = decodeFitEstimate(v, r.snapshot)!;
  assert.equal('shape' in decoded, false); assert.equal('singleton' in decoded, false);
  const fitted = fitCurveViewport(r.snapshot.viewport, decoded, r.snapshot.extent, { kind: 'range' });
  assert.equal(fitted.status, 'candidate');
  if (fitted.status === 'candidate') assert.deepEqual([fitted.viewport.yMin, fitted.viewport.yMax], [-0.00005, 0.00105]);
  v.bounds = v.coverage[0].enclosure.range = [0.0005, 0.0005]; v.residuals = [0, 0];
  const zero = decodeFitEstimate(v, r.snapshot)!;
  assert.deepEqual(fitCurveViewport(r.snapshot.viewport, zero, r.snapshot.extent, { kind: 'range' }), { status: 'numeric-failure', reason: 'degenerate-range' });
});

test('E2.9d.2e: чинні scalar/plot guards сумісні та відокремлені від fit purpose', () => {
  const scalar = { type: 'evaluate', sessionId: 'scalar', requestId: 's1', documentEpoch: 0, mathRevision: 0, inputRevision: 0, viewportRevision: 0,
    snapshot: { rows: [{ id: 'one', source: '1' }] } };
  assert.ok(isComputeInput(scalar)); assert.equal(isFitInput(scalar), false);
  const scalarResult = { ...scalar, type: 'result', snapshot: undefined, result: { ok: false, diagnostic: { code: 'engine-error', message: 'Помилка.' } } } as Payload;
  delete scalarResult.snapshot;
  assert.ok(isComputeResponse(scalarResult)); assert.equal(isFitResponse(scalarResult), false);
  assert.ok(isComputeInput({ ...scalar, snapshot: { rows: [], plot: { curves: [{ id: 'curve', source: 'x' }], viewport: { ...request().snapshot.viewport, ...request().snapshot.extent } } } }));
  for (const v of [request(), cancel()]) assert.equal(isComputeInput(v), false);
  for (const v of [response(), ack()]) assert.equal(isComputeResponse(v), false);
  assert.equal(decodeFitEstimate({ ...linear(), bounds: [NaN, 1] }, request().snapshot), undefined);
  assert.throws(() => encodeFitEstimate({ ...linear(), bounds: [NaN, 1] } as EstimatedCurveBounds, request().snapshot), RangeError);
  const throwing = new Proxy({}, { getPrototypeOf() { throw new Error('proxy'); } });
  for (const v of [throwing, undefined, null, 1, 'x']) {
    assert.equal(isFitSnapshot(v), false); assert.equal(isFitResponse(v), false); assert.equal(isFitInput(v), false);
    assert.equal(matchesFitRequest(v, request()), false);
  }
  assert.equal(matchesFitRequest(response(), throwing as FitRequest), false);
  // Неправильна підстава математично правдоподібна: guard не парсить source і не доводить range.
  const structurallyPlausible: FitResponse = response({ ...request(), snapshot: { ...request().snapshot, curve: { id: 'curve', source: 'x^2' } } });
  assert.ok(isFitResponse(structurallyPlausible));
});
