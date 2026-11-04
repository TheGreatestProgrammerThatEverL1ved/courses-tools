import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { Worker } from 'node:worker_threads';
import { ComputeEngine } from '@cortex-js/compute-engine';
import { createCalculatorRuntime, DOCUMENT_LIMITS } from '../../src/calculator/dependencies.ts';
import type { CalculatorResult, CalculatorRow, DocumentBudget, PreparedExplicitCurve } from '../../src/calculator/dependencies.ts';
import type { Limits } from '../../src/math/contract.ts';

const runtime = createCalculatorRuntime();
const rows = (...sources: string[]): CalculatorRow[] => sources.map((source, i) => ({ id: `def-${i}`, source }));
function prepare(source: string, definitions: readonly CalculatorRow[] = [], budget: DocumentBudget = {}): PreparedExplicitCurve {
  const result = runtime.prepareExplicitCurve({ id: 'curve', source }, definitions, budget);
  assert.ok(result.ok, JSON.stringify(result));
  return result.value;
}
function close(result: CalculatorResult<number>, expected: number): void {
  assert.ok(result.ok, JSON.stringify(result));
  assert.ok(Number.isFinite(result.value));
  assert.ok(Math.abs(result.value - expected) <= 1e-10 * (1 + Math.abs(expected)), `${result.value} != ${expected}`);
}
function failure<T>(result: CalculatorResult<T>, code: string, reason?: string): void {
  assert.equal(result.ok, false, JSON.stringify(result));
  if (!result.ok) {
    assert.equal(result.diagnostic.code, code, JSON.stringify(result));
    if (reason) assert.equal(result.diagnostic.reason, reason);
  }
}
const point = (curve: PreparedExplicitCurve, x: number, budget: Partial<Limits> = {}) => runtime.evaluateExplicitCurve(curve, x, budget);

test('E2.7a: x², явна пряма й сталі мають незалежні числові значення', () => {
  for (const source of ['x^2', 'y=x^2']) {
    const curve = prepare(source);
    for (const [x, y] of [[-3, 9], [0, 0], [0.5, 0.25], [4, 16]]) close(point(curve, x), y);
    assert.deepEqual(curve.symbols, ['x']);
  }
  const line = prepare(' y = 2x+1 \n');
  for (const [x, y] of [[-3, -5], [0, 1], [0.5, 2], [4, 9]]) close(point(line, x), y);
  for (const source of ['y=7', '7']) {
    const curve = prepare(source);
    assert.deepEqual(curve.symbols, []);
    close(point(curve, -99), 7); close(point(curve, 99), 7);
  }
});

test('E2.7a: scalar/function залежності й переставлення зберігають вид та пріоритет', () => {
  const definitions = rows('b=2a', 'f(t)=t^2+b', 'a=3');
  const curve = prepare('y=f(x)+a', definitions);
  assert.deepEqual(curve.dependencies, ['def-1', 'def-2']);
  for (const order of [definitions, [...definitions].reverse(), [definitions[1], definitions[2], definitions[0]]]) {
    const candidate = prepare('y=f(x)+a', order);
    assert.deepEqual(candidate.rawAst, curve.rawAst);
    assert.deepEqual(candidate.dependencies, curve.dependencies);
    for (const [x, y] of [[-2, 13], [0, 9], [3, 18]]) close(point(candidate, x), y);
  }
  close(point(prepare('s(x)^2', rows('s=2')), 3), 18);
  close(point(prepare('s(x)^2', rows('s(t)=t+1')), 3), 16);
  close(point(prepare('y=α_1*x+\\theta', rows('α_1=3', 'θ=2')), 4), 14);
});

test('E2.7a: lexical scopes, shadowing та вільний x не змінюють globals', () => {
  const definitions = rows('a=3', 't=99', 'h(t)=a+t', 'f(a)=h(a)', 'g(x,y)=x+2y');
  const curve = prepare('y=f(x)+h(4)+g(x,2)', definitions);
  for (const [x, y] of [[-2, 10], [0, 14], [3, 20]]) close(point(curve, x), y);
  close(point(prepare('f(x)+a', rows('a=3', 'f(a)=a^2')), 2), 7);
  failure(runtime.prepareExplicitCurve({ id: 'c', source: 'f(x)' }, rows('f(t)=t+x')), 'dependency-error');
  const doc = runtime.evaluate([...definitions, { id: 'bare-x', source: 'x' }, { id: 'call', source: 'f(2)' }]);
  assert.ok(doc.ok);
  assert.equal(doc.value.rows.at(-2)!.kind, 'curve'); assert.equal(doc.value.rows.at(-2)!.result.ok, true);
  assert.deepEqual(doc.value.rows.at(-1)!.result, { ok: true, value: { kind: 'scalar', value: 5 } });
  assert.equal(doc.value.symbols.some(entry => entry.symbol === 'x' || entry.symbol === 'y'), false);
});

test('E2.7a: зміна/видалення/помилка/виправлення залежності потребує нового snapshot', () => {
  const definitions = rows('a=2', 'b=3a', 'f(t)=t+b');
  const original = prepare('f(x)', definitions);
  close(point(original, 1), 7);
  definitions[0] = { ...definitions[0], source: 'a=4' };
  close(point(prepare('f(x)', definitions), 1), 13);
  close(point(original, 1), 7);
  for (const bad of ['a=', 'a=1/0', 'a=q']) {
    definitions[0] = { ...definitions[0], source: bad };
    const result = runtime.prepareExplicitCurve({ id: 'c', source: 'f(x)' }, definitions);
    failure(result, 'dependency-error');
    if (!result.ok) assert.deepEqual(result.diagnostic.causes, [{ rowId: 'def-2', code: 'dependency-error' }]);
  }
  failure(runtime.prepareExplicitCurve({ id: 'c', source: 'f(x)' }, definitions.slice(1)), 'dependency-error');
  definitions[0] = { ...definitions[0], source: 'a=5' };
  close(point(prepare('f(x)', definitions), 1), 16);
  close(point(original, 1), 7);
  close(point(prepare('f(x)', rows('f=2')), 3), 6);
  close(point(prepare('f(x)', rows('f(t)=t^2')), 3), 9);
});

test('E2.7a: початкова область, unused arguments та finite gates збережені', () => {
  const cases: [string, number, string, string][] = [
    ['1/x', 0, 'domain-error', 'divide-by-zero'],
    ['x/x', 0, 'domain-error', 'divide-by-zero'],
    ['0*(1/x)', 0, 'domain-error', 'divide-by-zero'],
    ['(1/x)^0', 0, 'domain-error', 'divide-by-zero'],
    ['\\sqrt{x}', -1, 'domain-error', 'sqrt-negative'],
    ['(\\sqrt{x})^2', -1, 'domain-error', 'sqrt-negative'],
    ['(x^2-1)/(x-1)', 1, 'domain-error', 'divide-by-zero'],
  ];
  for (const [source, x, code, reason] of cases) {
    const curve = prepare(`y=${source}`);
    for (const prepared of [curve, structuredClone(curve)]) failure(point(prepared, x), code, reason);
    close(point(curve, 2), source.includes('sqrt') ? (source.includes('^2') ? 2 : Math.SQRT2)
      : source === '1/x' ? 0.5 : source === '0*(1/x)' ? 0 : source.includes('x^2-1') ? 3 : 1);
  }
  const unused = prepare('f(1/x)', rows('f(t)=1'));
  failure(point(unused, 0), 'domain-error', 'divide-by-zero'); close(point(unused, 2), 1);
  failure(point(prepare('relu(1e308*x)'), 2), 'nonfinite-result');
  for (const x of [NaN, Infinity, -Infinity]) failure(point(prepare('7'), x), 'nonfinite-number');
  failure(point(prepare('x'), '2' as unknown as number), 'invalid-type');
});

test('E2.7a: exact provenance scalar/function/активацій не підміняється Float64', () => {
  const powers = prepare('(-8)^{f(x)}', rows('a=1/3', 'f(t)=identity(t*a)'));
  for (const [x, y] of [[1, -2], [2, 4], [-1, -0.5]]) close(point(powers, x), y);
  close(point(prepare('(-2)^a+x', rows('a=9007199254740993-9007199254740992')), 3), 1);
  close(point(prepare('(-2)^a+x', rows('a=(0.1+0.2-0.3)*10000000000000000+1')), 3), 1);
  close(point(prepare('(-2)^a', rows('a=1+0.2^{1000}')), 0), 2);
  for (const source of ['(-8)^{x}', '(-8)^{f(x)}']) {
    failure(point(prepare(source, rows('f(t)=t')), 1 / 3), 'domain-error', 'complex-in-real');
  }
  failure(point(prepare('(-8)^a', rows('a=1.000000000000000000001')), 1), 'domain-error', 'complex-in-real');
  failure(point(prepare('(-8)^{sigmoid(x)}'), 1000), 'domain-error', 'unproven-real-power');
  close(point(prepare('(-8)^{relu(x/3)}'), 1), -2);
});

test('E2.7a: Identity/Sigmoid/ReLU, вкладені виклики й вузький перехід', () => {
  for (const [x, sigmoid] of [[-1000, 0], [-1, 0.2689414213699951], [0, 0.5], [1, 0.7310585786300049], [1000, 1]]) {
    close(point(prepare('identity(x)'), x), x);
    close(point(prepare('relu(x)'), x), Math.max(0, x));
    close(point(prepare('sigmoid(x)'), x), sigmoid);
  }
  close(point(prepare('sigmoid(relu(identity(x))-1)'), -5), 0.2689414213699951);
  close(point(prepare('f(x)', rows('a=2', 'f(t)=relu(t-a)+sigmoid(0)')), 4), 2.5);
  const transition = prepare('y=\\operatorname{sigmoid}(1048576(x-0.125))');
  for (const [offset, y] of [[-4, 0.01798620996209156], [-1, 0.2689414213699951], [0, 0.5], [1, 0.7310585786300049], [4, 0.9820137900379085]]) {
    close(point(transition, 0.125 + offset / 1048576), y);
  }
});

test('E2.7a: unknown/cycles/conflicts локальні; незалежні помилки не блокують криву', () => {
  failure(runtime.prepareExplicitCurve({ id: 'c', source: 'x+a' }), 'unknown-symbol');
  failure(runtime.prepareExplicitCurve({ id: 'c', source: 'f(x)' }), 'ambiguous-call-or-product');
  for (const definitions of [rows('a=b+1', 'b=a+1'), rows('a=2', 'a=3'), rows('a=2', 'a(t)=t')]) {
    const result = runtime.prepareExplicitCurve({ id: 'c', source: 'a*x' }, definitions);
    failure(result, 'dependency-error');
    assert.deepEqual(result, runtime.prepareExplicitCurve({ id: 'c', source: 'a*x' }, [...definitions].reverse()));
  }
  failure(runtime.prepareExplicitCurve({ id: 'c', source: 'f(x)' }, rows('f(t)=g(t)', 'g(t)=f(t)')), 'dependency-error');
  const independent = rows('a=1/0', 'b=b+1', 'f(t)=t^2');
  close(point(prepare('f(x)', independent), 3), 9);
  close(point(prepare('relu(x)', rows('relu=77', 'x=99')), -2), 0);
});

test('E2.7a: unsupported рівняння й конструкції не стають явною кривою', () => {
  for (const source of ['x=2', 'x^2+y^2=1', 'y^2=x', 'y+0=x', '2x=y', 'a=2', 'f(x)=x^2', 'y=x=2',
    'y=y+x', '(x,2)', '[1,2]', 'y>x', 'y=x{x>0}', '\\tan(x)', '\\sin(x)', '\\begin{cases}x&x>0\\end{cases}',
    'eval("x")', '\\href{x}{2}', 'y=', 'x+', 'sigmoid()', 'sigmoid(x,2)']) {
    const result = runtime.prepareExplicitCurve({ id: 'c', source });
    assert.equal(result.ok, false, source);
    if (!result.ok) assert.equal(typeof result.diagnostic.code, 'string');
  }
  close(point(prepare('x^2'), 3), 9);
});

test('E2.7a: immutable cloneable snapshot з source/ID, без reparsing і витоку стану', t => {
  const input = { id: '__proto__', source: ' y = f(x)+a \n' };
  const definitions = [{ id: 'a', source: 'a=1/3' }, { id: 'f', source: 'f(t)=t^2' }];
  const before = structuredClone({ input, definitions });
  const result = runtime.prepareExplicitCurve(input, definitions);
  assert.ok(result.ok);
  const curve = result.value;
  assert.equal(curve.source, input.source); assert.equal(curve.id, input.id);
  assert.deepEqual(curve.definitions, definitions);
  assert.deepEqual({ input, definitions }, before);
  const frozen = (value: unknown): void => {
    if (!value || typeof value !== 'object') return;
    assert.ok(Object.isFrozen(value));
    for (const child of Object.values(value)) frozen(child);
  };
  frozen(curve);
  const clone = structuredClone(curve);
  assert.deepEqual(clone, curve);
  input.source = 'y=99'; definitions[0].source = 'a=99';
  const parse = t.mock.method(ComputeEngine.prototype, 'parse', () => { throw new Error('Point evaluation must not parse'); });
  const receiver = createCalculatorRuntime();
  for (let i = -25; i <= 25; i++) {
    close(receiver.evaluateExplicitCurve(clone, i / 2), i * i / 4 + 1 / 3);
    close(point(curve, i / 2), i * i / 4 + 1 / 3);
  }
  assert.equal(parse.mock.callCount(), 0);
  assert.deepEqual(clone, curve);
  parse.mock.restore();
  failure(point(prepare('1/x'), 0), 'domain-error');
  close(point(curve, 3), 9 + 1 / 3);
  const doc = runtime.evaluate([{ id: 'x', source: 'x' }]);
  assert.ok(doc.ok); assert.equal(doc.value.rows[0].kind, 'curve'); assert.equal(doc.value.rows[0].result.ok, true);
});

test('E2.7a: source/AST/expansion/calls/document та point budgets, malformed data', () => {
  const curveInput = { id: 'c', source: 'y=f(x)' };
  for (const [source, definitions, budget, code] of [
    ['x+x', [], { maxSourceLength: 2 }, 'source-budget'],
    ['y=x+x', [], { maxSyntaxTokens: 4 }, 'syntax-budget'],
    ['x+x', [], { maxNodes: 2 }, 'node-budget'],
    ['x+x', [], { maxExpansionNodes: 2 }, 'node-budget'],
    ['((x+1)+1)+1', [], { maxDepth: 1 }, 'depth-budget'],
    ['f(f(x))', rows('f(t)=t'), { maxFunctionCalls: 1 }, 'operation-budget'],
    ['x', rows('a=2'), { maxRows: 1 }, 'document-budget'],
    ['x+1', [], { maxTotalSourceLength: 1 }, 'document-budget'],
    ['a*x', rows('a=2'), { maxDependencies: 1, maxTotalNodes: 2 }, 'document-budget'],
  ] as [string, CalculatorRow[], DocumentBudget, string][]) {
    failure(runtime.prepareExplicitCurve({ id: 'c', source }, definitions, budget), code);
  }
  const bounded = prepare('x+x', [], { maxOperations: 2 });
  failure(point(bounded, 1), 'operation-budget');
  failure(point(structuredClone(bounded), 1, { maxOperations: 100 }), 'operation-budget');
  close(point(prepare('x+x'), 1), 2);
  failure(point(prepare('x+x'), 1, { maxOperations: 2 }), 'operation-budget');
  failure(point(prepare('x^3'), 2, { maxAbsExponent: 2 }), 'operation-budget');
  failure(point(prepare('(-8)^{x/3}'), 1, { maxRationalSteps: 1 }), 'operation-budget');
  failure(runtime.prepareExplicitCurve(curveInput, rows('f(t)=t'), { maxRows: DOCUMENT_LIMITS.maxRows + 1 }), 'invalid-budget');
  failure(point(prepare('x'), 1, { maxNodes: 0 }), 'invalid-budget');
  failure(runtime.prepareExplicitCurve({ id: 'c', source: 'x' }, [{ id: 'c', source: 'a=2' }]), 'duplicate-row-id');
  const accessor = { id: 'bad', get source(): string { throw new Error('Must not read accessor'); } };
  failure(runtime.prepareExplicitCurve(accessor), 'invalid-input');
  failure(runtime.prepareExplicitCurve(curveInput, [accessor]), 'invalid-input');
  failure(runtime.prepareExplicitCurve(curveInput, null as unknown as CalculatorRow[]), 'invalid-input');
  failure(runtime.evaluateExplicitCurve(null as unknown as PreparedExplicitCurve, 1), 'invalid-input');
  const cloned = structuredClone(prepare('x'));
  failure(point({ ...cloned, rawAst: ['Execute' as 'Add', 'x'] }, 1), 'unsupported-node');
  failure(point({ ...cloned, rawAst: Infinity }, 1), 'nonfinite-number');
  close(point(cloned, 2), 2);
});

test('E2.7a: детерміновані кооперативні часові gates та recovery', t => {
  const curve = prepare('x+1');
  let elapsed = 0;
  const clock = t.mock.method(performance, 'now', () => elapsed += 2);
  failure(point(curve, 1, { maxTimeMs: 1 }), 'time-budget');
  failure(runtime.prepareExplicitCurve({ id: 'c', source: 'x+1' }, [], { maxTimeMs: 1 }), 'time-budget');
  failure(runtime.prepareExplicitCurve({ id: 'c', source: 'x+1' }, [], { maxDocumentTimeMs: 1 }), 'document-budget');
  clock.mock.restore();
  close(point(curve, 2), 3);
});

test('E2.7a: prepared дані обчислюються після передачі у справжній Worker без DOM', { timeout: 15_000 }, async () => {
  const worker = new Worker(new URL('./fixtures/explicit-curve.worker.mjs', import.meta.url));
  try {
    const response = once(worker, 'message');
    worker.postMessage({ curve: prepare('f(x)', rows('a=1/3', 'f(t)=(-8)^{t*a}')), xs: [1, 2, -1, 0] });
    const [result] = await response;
    assert.equal(result.hasDom, false);
    assert.equal(result.unchanged, true);
    for (const [index, expected] of [-2, 4, -0.5, 1].entries()) close(result.values[index], expected);
    failure(result.domain, 'domain-error', 'divide-by-zero');
    close(result.recovery, 9);
  } finally { await worker.terminate(); }
});
