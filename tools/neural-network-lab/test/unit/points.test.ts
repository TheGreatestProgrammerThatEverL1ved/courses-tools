import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCalculatorRuntime } from '../../src/calculator/dependencies.ts';
import type { CalculatorResult, CalculatorRow, DocumentBudget } from '../../src/calculator/dependencies.ts';
import { createSnapshotEvaluator } from '../../src/workers/evaluate.ts';
import { isComputeInput, isComputeResponse, isComputeSnapshot, isPlotGeometry, isWireData } from '../../src/workers/protocol.ts';
import type { ComputeSnapshot, PlotGeometry } from '../../src/workers/protocol.ts';
import { createNumericRenderer } from '../../src/plot/adapter.ts';
import type { NumericPoint } from '../../src/math/contract.ts';
import { createRealRuntime } from '../../src/math/runtime.ts';

const calculator = createCalculatorRuntime();
const prepare = (source: string, definitions: readonly CalculatorRow[] = [], budget: DocumentBudget = {}) =>
  calculator.preparePlot({ id: 'point', source }, definitions, budget);
function failure<T>(r: CalculatorResult<T>, code: string) {
  assert.equal(r.ok, false, JSON.stringify(r)); if (!r.ok) assert.equal(r.diagnostic.code, code, JSON.stringify(r));
}
function coordinates(source: string, expected: readonly number[], definitions: readonly CalculatorRow[] = [], budget: DocumentBudget = {}) {
  const r = prepare(source, definitions, budget); assert.ok(r.ok, JSON.stringify(r));
  assert.equal(r.value.kind, 'point'); if (r.value.kind !== 'point') throw new Error('Expected point');
  assert.deepEqual(r.value.coordinates, expected); assert.equal(r.value.source, source); assert.equal(r.value.id, 'point');
  assert.ok(Object.isFrozen(r.value.coordinates)); assert.deepEqual(structuredClone(r), r);
  return r.value;
}
const definitions = [{ id: 'a', source: 'a=2' }, { id: 'f', source: 'f(t)=t^2' }];
const viewport = { xMin: -10, xMax: 10, yMin: -10, yMax: 10, width: 800, height: 600 };
const snapshot = (source: string, rows: readonly CalculatorRow[] = []): ComputeSnapshot => ({ rows, plot: { curves: [{ id: 'point', source }], viewport } });
const metadata = { sessionId: 'session', requestId: 'point-request', documentEpoch: 0, mathRevision: 1, inputRevision: 0, viewportRevision: 0 };

test('E2.8a: незалежні числові еталони, source/ID, grouping та документний API', () => {
  for (const [source, expected] of [
    ['(2,4)', [2, 4]], ['((2,4))', [2, 4]], ['\\left(-1,0\\right)', [-1, 0]], ['(1+1,sigmoid(0))', [2, 0.5]],
    ['(200,-400)', [200, -400]], ['((1+1),\\frac{1}{2})', [2, 0.5]],
  ] as const) coordinates(source, expected);
  for (const source of ['(2)', '(1+1)', '2(1+1)', '(x+1)']) {
    const r = prepare(source); assert.ok(r.ok); assert.equal(r.value.kind, 'explicit-curve');
  }
  const d = calculator.evaluate([{ id: 'p', source: '(2,4)' }, { id: 's', source: '(1+1)' }]);
  assert.ok(d.ok); assert.equal(d.value.rows[0].kind, 'point');
  assert.deepEqual(d.value.rows[0].result, { ok: true, value: { kind: 'point', coordinates: [2, 4] } });
  assert.deepEqual(d.value.rows[1].result, { ok: true, value: { kind: 'scalar', value: 2 } });
  failure(calculator.prepareExplicitCurve({ id: 'p', source: '(2,4)' }), 'invalid-type');
});

test('E2.8a: чинний контекст визначень, зміна/порядок/lexical scopes та exact provenance', () => {
  const before = coordinates('(a,f(a))', [2, 4], definitions);
  coordinates('(a,f(a))', [3, 9], [{ ...definitions[0], source: 'a=3' }, definitions[1]]);
  coordinates('(a,f(a))', [2, 4], [...definitions].reverse()); assert.deepEqual(before.coordinates, [2, 4]);
  coordinates('(f(3),a)', [11, 2], [...definitions.slice(0, 1), { id: 'f', source: 'f(a)=a^2+2' }]);
  coordinates('((-8)^{1/3},(-8)^{a})', [-2, -2], [{ id: 'a', source: 'a=1/3' }]);
  coordinates('((-2)^{9007199254740993-9007199254740992},sigmoid(-1000))', [-2, 0]);
  failure(prepare('(a,f(a))', [{ id: 'a', source: 'a=1/0' }, definitions[1]]), 'dependency-error');
  failure(prepare('(a,f(a))', [{ id: 'a', source: 'a=f(1)' }, { id: 'f', source: 'f(t)=a+t' }]), 'dependency-error');
});

test('E2.8a: неповні/зайві координати, unknown та заборонені контейнери локальні', () => {
  for (const source of ['(2,)', '(,4)', '(2,4', '(2,4,6)', '(2,,4)', '(2,(3,4))', '[2,4]', '(2,4)+1', 'y=(2,4)', 'a=(2,4)', 'sigmoid((2,4))']) {
    assert.equal(prepare(source).ok, false, source);
  }
  failure(prepare('(q,4)'), 'unknown-symbol'); failure(prepare('(x,4)'), 'unknown-symbol');
  failure(prepare('(2,f(3))'), 'ambiguous-call-or-product');
  const d = calculator.evaluate([{ id: 'bad', source: '(q,4)' }, { id: 'good', source: '(2,4)' }]);
  assert.ok(d.ok); assert.equal(d.value.rows[0].result.ok, false); assert.equal(d.value.rows[1].result.ok, true);
});

test('E2.8a: raw domain/unused arguments, finite gates та атомарна відмова всієї точки', () => {
  for (const source of ['(1/0,2)', '(2,0*(1/0))', '(2,(\\sqrt{-1})^2)', '(2,(-2)^{0.5})']) failure(prepare(source), 'domain-error');
  failure(prepare('(2,f(1/0))', [{ id: 'f', source: 'f(t)=7' }]), 'domain-error');
  failure(prepare('(2,10^{400})'), 'nonfinite-result'); failure(prepare('(1e309,2)'), 'nonfinite-number');
  coordinates('(2,4)', [2, 4]);
});

test('E2.8a: обидві координати поділяють operation/exact/AST/expansion та source бюджети', () => {
  failure(prepare('(1+1,2+2)', [], { maxOperations: 6 }), 'operation-budget');
  coordinates('(1+1,2+2)', [2, 4], [], { maxOperations: 7 });
  coordinates('((-8)^{1/3},0)', [-2, 0], [], { maxRationalSteps: 20 });
  failure(prepare('((-8)^{1/3},(-8)^{1/3})', [], { maxRationalSteps: 39 }), 'operation-budget');
  coordinates('((-8)^{1/3},(-8)^{1/3})', [-2, -2], [], { maxRationalSteps: 40 });
  failure(prepare('(2,4)', [], { maxSourceLength: 4 }), 'source-budget');
  failure(prepare('(2,4)', [], { maxSyntaxTokens: 3 }), 'syntax-budget');
  failure(prepare('(2,4)', [], { maxNodes: 2 }), 'node-budget');
  failure(prepare('(1+1,2+2)', [], { maxTotalNodes: 6 }), 'document-budget');
  failure(prepare('(f(2),f(3))', [{ id: 'f', source: 'f(t)=t+t' }], { maxExpansionNodes: 8 }), 'node-budget');
  failure(prepare('(2,4)', [], { maxOperations: 10001 }), 'invalid-budget');
});

test('E2.8a: Worker evaluator, cloneable protocol та source/ID, viewport не обрізає числа', async () => {
  const evaluate = createSnapshotEvaluator();
  for (const [source, expected, rows] of [['(2,4)', [2, 4], []], ['(-1,0)', [-1, 0], []], ['(1+1,sigmoid(0))', [2, 0.5], []], ['(a,f(a))', [2, 4], definitions], ['(200,400)', [200, 400], []]] as const) {
    const input = snapshot(source, rows); assert.ok(isComputeSnapshot(input));
    assert.ok(isComputeInput({ ...metadata, type: 'evaluate', snapshot: input }));
    const response = await evaluate(structuredClone(input), () => false); assert.ok(response?.geometry);
    assert.ok(isPlotGeometry(response.geometry));
    assert.deepEqual(response.geometry.curves[0], { id: 'point', source, result: { ok: true, value: { kind: 'point', coordinates: expected } } });
    const message = { ...metadata, type: 'result', ...response }; assert.ok(isComputeResponse(message)); assert.deepEqual(structuredClone(message), message);
  }
  assert.equal(await evaluate(snapshot('(2,4)'), () => true), undefined);
  let checks = 0; assert.equal(await evaluate(snapshot('(2,4)'), () => ++checks >= 2), undefined);
  const d = await evaluate(snapshot('(a,f(a))', [{ ...definitions[0], source: 'a=3' }, definitions[1]]), () => false);
  assert.deepEqual(d!.geometry!.curves[0].result, { ok: true, value: { kind: 'point', coordinates: [3, 9] } });
});

test('E2.8a: pair API перевіряє форму й часові бюджети лишаються чинними', t => {
  const real = createRealRuntime();
  for (const pair of [null, [2], [2, 4, 6]]) failure(real.evaluateCoordinates('(2,4)', pair as any), 'invalid-arity');
  let elapsed = 0;
  t.mock.method(performance, 'now', () => elapsed += 2);
  failure(real.evaluateCoordinates('(2,4)', [2, 4], { maxTimeMs: 1 }), 'time-budget');
  failure(prepare('(2,4)', [], { maxTimeMs: 1 }), 'time-budget');
  failure(prepare('(2,4)', [], { maxDocumentTimeMs: 1 }), 'document-budget');
});

test('E2.8a: protocol відхиляє forged point, NaN/Infinity, AST/source/callback і завеликий frame', async () => {
  const response = (await createSnapshotEvaluator()(snapshot('(2,4)'), () => false))!;
  assert.ok(isPlotGeometry(response.geometry));
  for (const bad of [
    { kind: 'point', coordinates: [2] }, { kind: 'point', coordinates: [2, 4, 6] },
    { kind: 'point', coordinates: [2, NaN] }, { kind: 'point', coordinates: [Infinity, 4] },
    { kind: 'point', coordinates: ['2', 4] }, { kind: 'point', coordinates: [2, () => 4] },
    { kind: 'point', coordinates: [2, 4], source: 'evil' }, { kind: 'point', coordinates: [2, 4], rawAst: ['Add', 2, 2] },
    { kind: 'unknown', coordinates: [2, 4] },
  ]) {
    const geometry: PlotGeometry = structuredClone(response.geometry!); (geometry.curves[0].result as any).value = bad;
    assert.equal(isPlotGeometry(geometry), false, String(bad.coordinates));
  }
  const getter = { kind: 'point', get coordinates() { throw new Error('accessor'); } }; assert.equal(isWireData(getter), false);
  const duplicate = structuredClone(response.geometry!); (duplicate.curves as any[]).push(duplicate.curves[0]); assert.equal(isPlotGeometry(duplicate), false);
  const oversized = structuredClone(response.geometry!); (oversized.curves[0] as any).source = 'x'.repeat(200001); assert.equal(isPlotGeometry(oversized), false);
});

test('E2.8a: mixed frame спільно обмежує точки, evaluations та vertices', async () => {
  const input = snapshot('(2,4)');
  const limited = { ...input, plot: { ...input.plot!, curves: [{ id: 'p1', source: '(2,4)' }, { id: 'p2', source: '(3,9)' }], budget: { maxVertices: 1, maxEvaluations: 1 } } };
  const response = (await createSnapshotEvaluator()(limited, () => false))!;
  assert.ok(isPlotGeometry(response.geometry)); assert.equal(response.geometry!.curves[0].result.ok, true);
  assert.equal(response.geometry!.curves[1].result.ok, false);
  const forged = structuredClone(response.geometry!); (forged.curves[1] as any).result = forged.curves[0].result;
  assert.equal(isPlotGeometry(forged), false);
});

test('E2.8a: numeric renderer curve → point → error → curve, захист даних та dispose', () => {
  const live = new Set<object>(); const calls: { kind: string; parents: unknown; attr: Record<string, unknown> }[] = [];
  let freed = 0, suspended = 0;
  const renderer = createNumericRenderer({
    create(kind, parents, attr) { calls.push({ kind, parents, attr }); const o = { setAttribute() {} }; live.add(o); return o; },
    removeObject(o) { assert.ok(live.delete(o)); }, suspendUpdate() { suspended++; }, unsuspendUpdate() { suspended--; },
    resizeContainer() {}, setBoundingBox() {},
  }, () => freed++);
  renderer.render([[[0, 0], [1, 1]]], viewport); assert.equal(live.size, 1);
  const point: NumericPoint = Object.freeze({ kind: 'point', coordinates: Object.freeze([2, 4] as const) });
  renderer.render(point, viewport); assert.equal(live.size, 1); assert.equal(calls.at(-1)!.kind, 'point');
  assert.deepEqual(calls.at(-1)!.parents, [2, 4]); assert.notEqual(calls.at(-1)!.parents, point.coordinates);
  assert.equal(calls.at(-1)!.attr.fixed, true); assert.equal(calls.at(-1)!.attr.withLabel, false);
  assert.ok(Object.values(calls.at(-1)!.attr).every(v => typeof v !== 'function'));
  for (const coordinates of [[2, NaN], [Infinity, 4], [2], ['2', 4]]) assert.throws(() => renderer.render({ kind: 'point', coordinates } as unknown as NumericPoint), RangeError);
  assert.equal(live.size, 1);
  renderer.render([]); assert.equal(live.size, 0);
  renderer.render([[[0, 0], [1, 1]]]); assert.equal(live.size, 1);
  renderer.dispose(); renderer.dispose(); renderer.render(point); assert.equal(live.size, 0); assert.equal(freed, 1); assert.equal(suspended, 0);
});
