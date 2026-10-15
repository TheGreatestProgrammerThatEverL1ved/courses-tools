import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ACTIVATIONS, ACTIVATION_NAMES } from '../../src/math/activations.ts';
import { ACTIVATION_CATALOG } from '../../src/calculator/catalog.ts';
import { createRealRuntime } from '../../src/math/runtime.ts';
import { createCalculatorRuntime } from '../../src/calculator/dependencies.ts';
import type { CalculatorDocument, CalculatorDiagnosticCode } from '../../src/calculator/dependencies.ts';
import { prepareSingleExpressionPaste } from '../../src/calculator/editor/clipboard.ts';
import { isComputeResponse } from '../../src/workers/protocol.ts';

const runtime = createRealRuntime();
const calculator = createCalculatorRuntime();
const op = (name: string, argument: string) => `\\operatorname{${name}}(${argument})`;
function near(actual: number, expected: number): void {
  assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) <= 1e-14 * Math.max(1, Math.abs(expected)), `${actual} ≠ ${expected}`);
}
function value(source: string, expected: number): void {
  const result = runtime.evaluateSource(source);
  assert.ok(result.ok, JSON.stringify(result)); near(result.value, expected);
}
function document(sources: string[]): CalculatorDocument {
  const result = calculator.evaluate(sources.map((source, index) => ({ id: String(index), source })));
  assert.ok(result.ok, JSON.stringify(result)); return result.value;
}
function scalar(doc: CalculatorDocument, id: string, expected: number): void {
  const result = doc.rows.find(row => row.id === id)!.result;
  assert.ok(result.ok && result.value.kind === 'scalar', JSON.stringify(result)); near(result.value.value, expected);
}
function diagnostic(doc: CalculatorDocument, id: string, code: CalculatorDiagnosticCode): void {
  const result = doc.rows.find(row => row.id === id)!.result;
  assert.ok(!result.ok, JSON.stringify(result)); assert.equal(result.diagnostic.code, code);
}

test('E2.6: спільні entries, незалежні еталони та відсутність clamp', () => {
  assert.deepEqual(ACTIVATION_NAMES, ['identity', 'sigmoid', 'relu']);
  for (const entry of ACTIVATION_CATALOG) {
    assert.equal(entry, ACTIVATIONS[entry.name]); assert.equal(entry.arity, 1); assert.ok(Object.isFrozen(entry));
  }
  for (const [x, expected] of [[0, 0.5], [1, 0.7310585786300049], [-1, 0.2689414213699951], [1000, 1], [-1000, 0]]) {
    near(ACTIVATIONS.sigmoid.evaluate(x), expected); value(op('sigmoid', String(x)), expected);
  }
  for (const x of [-1000, -2, 0, 3, 1000, Number.MAX_VALUE]) {
    assert.equal(ACTIVATIONS.identity.evaluate(x), x); value(op('identity', String(x)), x);
    assert.equal(ACTIVATIONS.relu.evaluate(x), x < 0 ? 0 : x); value(op('relu', String(x)), x < 0 ? 0 : x);
  }
  assert.ok(Object.is(ACTIVATIONS.identity.evaluate(-0), -0));
});

test('E2.6: sigmoid не викликає exp із додатним аргументом, ±1000 без проміжного overflow', () => {
  const original = Math.exp;
  const argumentsSeen: number[] = [];
  try {
    Math.exp = x => { argumentsSeen.push(x); assert.ok(x <= 0); return original(x); };
    for (const x of [-1000, -1, 0, 1, 1000]) assert.ok(Number.isFinite(ACTIVATIONS.sigmoid.evaluate(x)));
  } finally { Math.exp = original; }
  assert.equal(argumentsSeen.length, 5);
});

test('E2.6: operatorname, MathLive nested mathrm і paste мають одну семантику', () => {
  for (const name of ACTIVATION_NAMES) {
    const expected = name === 'sigmoid' ? 0.7310585786300049 : 1;
    for (const source of [op(name, '1'), `\\mathrm{${name}}\\left(1\\right)`, `\\operatorname{\\mathrm{${name}}}(1)`]) {
      value(source, expected); scalar(document([source]), '0', expected);
      const prepared = prepareSingleExpressionPaste(`$$${source}$$`);
      assert.ok(prepared.ok); value(prepared.latex, expected);
    }
    const prepared = prepareSingleExpressionPaste(`${name}(1)`);
    assert.ok(prepared.ok); value(prepared.latex, expected);
    value(`${name}(1)`, expected);
  }
  value(op('identity', `2+${op('relu', '-3')}+2*${op('sigmoid', '0')}`), 3);
  const bound = runtime.evaluateSource(op('relu', '2a-1'), { a: 3 });
  assert.deepEqual(bound, { ok: true, value: 5 });
});

test('E2.6: variables, nested user calls, lexical scope й переставлення рядків', () => {
  const sources = [op('identity', `f(2)+${op('sigmoid', '0')}`), 'a=3', `h(t)=${op('relu', 'a+t')}`, 'f(a)=h(a)'];
  const input = sources.map((source, i) => ({ id: String(i), source }));
  const expected = document(sources); scalar(expected, '0', 5.5);
  assert.deepEqual(expected.rows[0].dependencies, ['3']);
  assert.deepEqual(expected.rows[3].dependencies, ['2']);
  const reordered = calculator.evaluate([...input].reverse());
  assert.ok(reordered.ok);
  assert.deepEqual([...reordered.value.rows].reverse(), expected.rows);
  assert.deepEqual(reordered.value.symbols, expected.symbols);
});

test('E2.6: reserved-name conflicts не перевизначають операцію в жодному порядку', () => {
  for (const name of ACTIVATION_NAMES) {
    for (const head of [name, `${name}(x)`, `\\operatorname{${name}}`, `\\operatorname{${name}}(x)`, `\\mathrm{${name}}`, `\\mathrm{${name}}(x)`]) {
      const input = [{ id: 'bad', source: `${head}=7` }, { id: 'call', source: op(name, '-1') }];
      for (const rows of [input, [...input].reverse()]) {
        const result = calculator.evaluate(rows); assert.ok(result.ok);
        diagnostic(result.value, 'bad', 'invalid-definition');
        scalar(result.value, 'call', name === 'identity' ? -1 : name === 'relu' ? 0 : 0.2689414213699951);
        assert.deepEqual(result.value.symbols, []);
      }
    }
  }
  diagnostic(document([`f(\\operatorname{sigmoid})=2`]), '0', 'invalid-definition');
});

test('E2.6: арність, bare functions, unknown names, types і первинні помилки аргументу', () => {
  for (const name of ACTIVATION_NAMES) {
    for (const [argument, code] of [
      ['', 'invalid-arity'], ['1,2', 'invalid-arity'], ['q', 'unknown-symbol'],
      ['1/0', 'domain-error'], ['\\sqrt{-1}', 'domain-error'], ['i', 'domain-error'],
      ['10^{1000}', 'nonfinite-result'], ['Infinity', 'nonfinite-number'], ['(1,2)', 'invalid-type'],
    ] as const) {
      const source = op(name, argument);
      const result = runtime.evaluateSource(source);
      assert.ok(!result.ok, source); assert.equal(result.diagnostic.code, code, source);
      diagnostic(document([source, '7']), '0', code);
      scalar(document([source, '7']), '1', 7);
    }
    const bare = `\\operatorname{${name}}`;
    diagnostic(document([bare]), '0', 'function-requires-call');
    diagnostic(document([name]), '0', 'function-requires-call');
    assert.deepEqual(runtime.evaluateSource(op(name, '1/0')).ok, false);
  }
  diagnostic(document(['\\operatorname{softmax}(1)']), '0', 'invalid-symbol');
  diagnostic(document(['g(1)']), '0', 'ambiguous-call-or-product');
  diagnostic(document([`f(t)=1`, `f(${op('relu', '1/0')})`]), '1', 'domain-error');
  const division = runtime.evaluateSource(op('relu', '1/0'));
  assert.ok(!division.ok); assert.equal(division.diagnostic.reason, 'divide-by-zero');
  const indexed = runtime.evaluateSource('x_{sigmoid}+x_{identity}+x_{relu}', { x_sigmoid: 1, x_identity: 2, x_relu: 3 });
  assert.deepEqual(indexed, { ok: true, value: 6 });
});

test('E2.6: exact exponent provenance зберігається без Float64 rational guessing', () => {
  for (const name of ['identity', 'relu']) value(`(-8)^{${op(name, '1/3')}}`, -2);
  scalar(document(['a=1/3', `f(t)=${op('identity', 't')}`, `(-8)^{f(a)}`]), '2', -2);
  value(`(-8)^{${op('relu', '-1/3')}}`, 1);
  for (const source of [
    `(-8)^{${op('sigmoid', '1000')}}`,
    `(-8)^{${op('identity', '0.3333333333333333')}}`,
    `(-8)^{${op('relu', '0.3333333333333333')}}`,
  ]) {
    const result = runtime.evaluateSource(source); assert.ok(!result.ok);
    assert.equal(result.diagnostic.code, 'domain-error');
    diagnostic(document([source]), '0', 'domain-error');
  }
});

test('E2.6: AST/operation/expansion budgets, whitelist, clone і protocol guards', () => {
  const source = op('sigmoid', op('identity', '0'));
  for (const budget of [{ maxNodes: 2 }, { maxOperations: 2 }, { maxDepth: 1 }]) {
    const result = runtime.evaluateSource(source, {}, budget);
    assert.ok(!result.ok); assert.match(result.diagnostic.code, /budget$/);
  }
  const expanded = calculator.evaluate([{ id: 'a', source }], { maxExpansionNodes: 2 });
  assert.ok(expanded.ok); diagnostic(expanded.value, 'a', 'node-budget');
  const parsed = runtime.parse(source); assert.ok(parsed.ok);
  assert.deepEqual(runtime.evaluate(structuredClone(parsed.value)), { ok: true, value: 0.5 });
  for (const rawAst of [['sigmoid'], ['relu', 1, 2], ['Unknown', 0], ['sigmoid', ['List', 1]]]) {
    // Public JS/Worker boundary must reject forged nodes/arity/types too.
    const result = runtime.evaluate({ source, rawAst, symbols: [] } as unknown as Parameters<typeof runtime.evaluate>[0]);
    assert.ok(!result.ok);
  }
  const response = { type: 'result', sessionId: 's', requestId: '1', documentEpoch: 1, mathRevision: 0,
    inputRevision: 0, viewportRevision: 0, result: calculator.evaluate([{ id: 'a', source }]) };
  assert.ok(isComputeResponse(structuredClone(response)));
  assert.ok(response.result.ok);
  for (const ast of [['sigmoid'], ['relu', 1, 2], ['softmax', 1]]) {
    const malformed = structuredClone(response);
    assert.ok(malformed.result.ok);
    Object.assign(malformed.result.value.rows[0], { ast });
    assert.equal(isComputeResponse(malformed), false);
  }
});
