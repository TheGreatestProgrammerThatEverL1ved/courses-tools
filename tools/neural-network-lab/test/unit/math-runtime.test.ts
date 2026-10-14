import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Worker } from 'node:worker_threads';
import { once } from 'node:events';
import { createRealRuntime, REAL_LIMITS } from '../../src/math/runtime.ts';
import type { DiagnosticCode, RealExpression, Result } from '../../src/math/runtime.ts';
import { COMPUTE_ENGINE_VERSION } from '../../src/math/engine-adapter.ts';
import { prepareSingleExpressionPaste } from '../../src/calculator/editor/clipboard.ts';

const runtime = createRealRuntime();
function number(result: Result<number>, expected: number): void {
  assert.equal(result.ok, true, JSON.stringify(result));
  if (result.ok) {
    assert.ok(Number.isFinite(result.value));
    // Independent scalar oracle; absolute + relative Float64 tolerance from §W.
    assert.ok(Math.abs(result.value - expected) <= 1e-10 * (1 + Math.abs(expected)), `${result.value} != ${expected}`);
  }
}
function failure(result: Result<unknown>, code: DiagnosticCode, reason?: string): void {
  assert.equal(result.ok, false, JSON.stringify(result));
  if (!result.ok) {
    assert.equal(result.diagnostic.code, code, JSON.stringify(result));
    if (reason) assert.equal(result.diagnostic.reason, reason);
    assert.ok(result.diagnostic.message.length > 0);
    // The same instance must recover after EVERY rejection (no engine/scope reset).
    number(runtime.evaluateSource('2+3'), 5);
  }
}
function prepared(raw: unknown): RealExpression {
  return { source: 'test MathJSON', rawAst: raw, symbols: [] } as RealExpression;
}

test('production runtime використовує явний pinned Compute Engine', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../../../node_modules/@cortex-js/compute-engine/package.json', import.meta.url), 'utf8'));
  const workspace = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.version, COMPUTE_ENGINE_VERSION);
  assert.equal(workspace.dependencies['@cortex-js/compute-engine'], COMPUTE_ENGINE_VERSION);
  number(runtime.evaluateSource('\\frac{7}{2}'), 3.5);
});

test('raw domain зберігає виключені значення до спрощення й після structuredClone', () => {
  const cases: [string, Record<string, number>, string][] = [
    ['x/x', { x: 0 }, 'divide-by-zero'],
    ['0*(1/x)', { x: 0 }, 'divide-by-zero'],
    ['(\\sqrt{x})^2', { x: -4 }, 'sqrt-negative'],
    ['(x^2-1)/(x-1)', { x: 1 }, 'divide-by-zero'],
    ['0*\\sqrt{x}', { x: -1 }, 'sqrt-negative'],
    ['(1/x)^0', { x: 0 }, 'divide-by-zero'],
  ];
  for (const [source, bindings, reason] of cases) {
    const parsed = runtime.parse(source);
    assert.ok(parsed.ok, JSON.stringify(parsed));
    if (parsed.ok) {
      assert.equal(parsed.value.source, source);
      failure(runtime.evaluate(parsed.value, bindings), 'domain-error', reason);
      failure(runtime.evaluate(structuredClone(parsed.value), bindings), 'domain-error', reason);
      assert.equal(parsed.value.source, source);
    }
    failure(runtime.evaluateSource(source, bindings), 'domain-error', reason);
  }
  number(runtime.evaluateSource('x/x', { x: 2 }), 1);
  number(runtime.evaluateSource('0*(1/x)', { x: 2 }), 0);
  number(runtime.evaluateSource('(\\sqrt{x})^2', { x: 4 }), 4);
  number(runtime.evaluateSource('(x^2-1)/(x-1)', { x: 2 }), 3);
});

test('незалежні scalar-еталони: пріоритети, дроби, степені й корені', () => {
  const cases: [string, number][] = [
    ['2+3*4', 14], ['(2+3)*4', 20], ['8/2/2', 2], ['-2^2', -4],
    ['(-2)^2', 4], ['2^{-2}', 0.25], ['2^{3^2}', 512], ['(2^3)^2', 64],
    ['\\frac{1+2}{3+3}', 0.5], ['\\frac12', 0.5], ['\\dfrac{3}{4}', 0.75],
    ['\\sqrt2', Math.SQRT2], ['\\sqrt23', 3 * Math.SQRT2],
    ['\\sqrt2^2', 2], ['\\sqrt{2^2}', 2], ['\\sqrt{1+\\sqrt{2}/2}', Math.sqrt(1 + Math.SQRT2 / 2)],
    ['\\sqrt[3]{-8}', -2], ['\\sqrt[-3]{-8}', -0.5], ['\\sqrt[4]{16}', 2],
    ['\\sqrt[3]{0.001}', 0.1], ['(-8)^{\\frac{1}{3}}', -2],
    ['(-8)^{\\frac{2}{3}}', 4], ['1.2e-3', 0.0012], ['(2.5e3)^2', 6250000],
    ['1.2\\cdot10^{-3}', 0.0012], ['.5+0.25', 0.75],
    ['\\pi+\\exponentialE', Math.PI + Math.E], ['\\mathrm{e}', Math.E],
    ['1/(1e-20)', 1e20], ['1e-300/1e-300', 1], ['(1e-300)^2', 0],
  ];
  for (const [source, expected] of cases) number(runtime.evaluateSource(source), expected);
});

test('числові bindings, implicit multiplication та const scopes ізольовані', () => {
  number(runtime.evaluateSource('2x+xy+x_1+\\theta', { x: 3, y: 4, x_1: 5, theta: 0.5 }), 23.5);
  number(runtime.evaluateSource('1/2x', { x: 4 }), 0.125);
  number(runtime.evaluateSource('1/2*x', { x: 4 }), 2);
  number(runtime.evaluateSource('2\\mathbin{\\cdot}x', { x: 4 }), 8);
  number(runtime.evaluateSource('x(x+1)', { x: 2 }), 6);
  number(runtime.evaluateSource('\\alpha_{12}+w_{ab}', { alpha_12: 2, w_ab: 3 }), 5);
  const bindings = { x: 2 };
  const parsed = runtime.parse('x+1');
  assert.ok(parsed.ok);
  if (parsed.ok) {
    number(runtime.evaluate(parsed.value, bindings), 3);
    number(runtime.evaluate(parsed.value, { x: 5 }), 6);
    failure(runtime.evaluate(parsed.value), 'unknown-symbol');
    number(runtime.evaluate(parsed.value, bindings), 3);
  }
  assert.deepEqual(bindings, { x: 2 });
  const inherited = Object.create({ x: 3 }) as Record<string, number>;
  failure(runtime.evaluateSource('x', inherited), 'unknown-symbol');
});

test('source незмінний; AST й символи незалежні від форматування та bindings', () => {
  const source = '  \\left( x/x \\right) + 0*(1/x)  \n';
  const parsed = runtime.parse(source);
  assert.ok(parsed.ok, JSON.stringify(parsed));
  if (!parsed.ok) return;
  assert.equal(parsed.value.source, source);
  assert.deepEqual(parsed.value.symbols, ['x']);
  assert.deepEqual(parsed.value.rawAst, ['Add', ['Delimiter', ['Divide', 'x', 'x']],
    ['Multiply', 0, ['Delimiter', ['Divide', 1, 'x']]]]);
  assert.ok(Object.isFrozen(parsed.value));
  assert.ok(Object.isFrozen(parsed.value.rawAst));
  const before = JSON.stringify(parsed.value);
  failure(runtime.evaluate(parsed.value, { x: 0 }), 'domain-error');
  number(runtime.evaluate(parsed.value, { x: 2 }), 1);
  assert.equal(JSON.stringify(parsed.value), before);
});

test('single-expression paste → production API: незалежні математичні очікування', () => {
  const cases: [string, number][] = [
    ['1/2x', 0.125], ['1/2*x', 2], ['-2^2', -4], ['2^-2', 0.25],
    ['1e3^2', 1000000], ['2.5e3^2', 6250000], ['1.2e-3^2', 0.00000144],
    ['sqrt(1+sqrt(2)/2)', Math.sqrt(1 + Math.SQRT2 / 2)],
    ['$$ \\frac{\n1\n}{\n2\n} $$', 0.5],
    ['$$ \\sqrt23 $$', 3 * Math.SQRT2],
  ];
  for (const [text, expected] of cases) {
    const pasted = prepareSingleExpressionPaste(text);
    assert.ok(pasted.ok, text);
    if (!pasted.ok) continue;
    const parsed = runtime.parse(pasted.latex);
    assert.ok(parsed.ok, JSON.stringify(parsed));
    if (parsed.ok) {
      assert.equal(parsed.value.source, pasted.latex);
      number(runtime.evaluate(parsed.value, { x: 4 }), expected);
    }
  }
  for (const [text, bindings, reason] of [
    ['x/x', { x: 0 }, 'divide-by-zero'], ['0*(1/x)', { x: 0 }, 'divide-by-zero'],
    ['(sqrt(x))^2', { x: -1 }, 'sqrt-negative'], ['(x^2-1)/(x-1)', { x: 1 }, 'divide-by-zero'],
  ] as const) {
    const pasted = prepareSingleExpressionPaste(text);
    assert.ok(pasted.ok);
    if (pasted.ok) failure(runtime.evaluateSource(pasted.latex, bindings), 'domain-error', reason);
  }
});

test('синтаксис, невідомі конструкції й JS/TeX дають контрольовані діагностики', () => {
  for (const source of ['', '1+', '2**3', '2^3^2', '1.', '1e-', '\\frac{1}{}', '\\sqrt{}', '(2+3', '0x12']) {
    failure(runtime.evaluateSource(source), 'syntax-error');
  }
  failure(runtime.evaluateSource('q+1'), 'unknown-symbol');
  for (const source of ['\\sin(x)', '\\href{javascript:alert(1)}{2}', '\\color{red}{2}', '\\begin{cases}x\\end{cases}']) {
    failure(runtime.evaluateSource(source), 'unsupported-command');
  }
  failure(runtime.evaluateSource('x=2'), 'unsupported-node');
  failure(runtime.evaluateSource('\\operatorname{evil}(x)'), 'invalid-symbol');
  failure(runtime.evaluateSource('NaN'), 'nonfinite-number');
  failure(runtime.evaluateSource('Infinity'), 'nonfinite-number');
  failure(runtime.evaluateSource('eval("2+3")'), 'syntax-error');
  failure(runtime.evaluateSource('<script>alert(1)</script>'), 'syntax-error');
  for (const source of ['[1,2]', '(1,2)']) failure(runtime.evaluateSource(source), 'invalid-type');
});

test('типізовані domain/nonfinite відмови і recovery на тому самому runtime', () => {
  for (const [source, reason] of [
    ['1/0', 'divide-by-zero'], ['0/0', 'divide-by-zero'], ['\\sqrt{-1}', 'sqrt-negative'],
    ['\\sqrt[2]{-8}', 'root-negative'], ['\\sqrt[0]{2}', 'root-degree'],
    ['\\sqrt[2.5]{2}', 'root-degree'], ['\\sqrt[-3]{0}', 'zero-negative-power'],
    ['0^0', 'zero-to-zero'], ['0^{-1}', 'zero-negative-power'],
    ['(-1)^{0.5}', 'complex-in-real'], ['(-1e-300)^{2.5}', 'complex-in-real'],
    ['(-1e-300)^{2.3}', 'complex-in-real'], ['i^2', 'complex-in-real'], ['\\mathrm{i}', 'complex-in-real'],
  ]) failure(runtime.evaluateSource(source), 'domain-error', reason);
  for (const source of ['1e9999', '\\infty']) failure(runtime.evaluateSource(source), 'nonfinite-number');
  for (const source of ['1e308*1e308', '(1e308)^2', '1e308+1e308', '1/1e-320']) failure(runtime.evaluateSource(source), 'nonfinite-result');
  for (const value of [NaN, Infinity, -Infinity]) failure(runtime.evaluateSource('x', { x: value }), 'nonfinite-number');
  for (const value of ['2', true, [2], { re: 2, im: 0 }, () => 2]) {
    failure(runtime.evaluateSource('x', { x: value } as unknown as Record<string, number>), 'invalid-type');
  }
  failure(runtime.evaluateSource('x', { e: 1 }), 'invalid-symbol');
  const getter = Object.defineProperty({}, 'x', { enumerable: true, get() { assert.fail('getter must not run'); } });
  failure(runtime.evaluateSource('x', getter), 'invalid-type');
});

test('повний whitelist перевіряється до обчислення, навіть в анульованих гілках', () => {
  for (const node of [['Assign', 'x', 10], ['Function', 'x', 'x'], ['Random'], ['Sin', 2], ['evil', 1]]) {
    failure(runtime.evaluate(prepared(['Multiply', 0, node])), 'unsupported-node');
  }
  for (const node of [true, null, {}, { str: 'hello' }, { num: '2', extra: 1 }, { num: '2+2' }, ['List', 1], 'True']) {
    failure(runtime.evaluate(prepared(['Multiply', 0, node])), 'invalid-type');
  }
  failure(runtime.evaluate(prepared(['Divide', 1])), 'invalid-arity');
  failure(runtime.evaluate(prepared(['Add', 1, 2, ['Sqrt', 1, 2]])), 'invalid-arity');
  failure(runtime.evaluate(prepared(['Multiply', 0, 'q'])), 'unknown-symbol');
  number(runtime.evaluate(prepared({ num: '1.25e-2' })), 0.0125);
  const parsed = runtime.parse('x/x');
  assert.ok(parsed.ok);
  if (parsed.ok) {
    const clone = structuredClone(parsed.value);
    (clone as { rawAst: unknown }).rawAst = ['Multiply', 0, ['Assign', 'x', 10]];
    failure(runtime.evaluate(clone), 'unsupported-node');
  }
});

test('source/token/AST/depth/operation/exponent budgets та межі без обрізання', () => {
  failure(runtime.parse('123', { maxSourceLength: 2 }), 'source-budget');
  number(runtime.evaluateSource('12', {}, { maxSourceLength: 2 }), 12);
  failure(runtime.parse('1+2', { maxSyntaxTokens: 2 }), 'syntax-budget');
  number(runtime.evaluateSource('1+2', {}, { maxSyntaxTokens: 3 }), 3);
  failure(runtime.parse('1+2', { maxNodes: 2 }), 'node-budget');
  number(runtime.evaluateSource('1+2', {}, { maxNodes: 3 }), 3);
  failure(runtime.parse('(1+(2+3))', { maxDepth: 1 }), 'depth-budget');
  let deep: unknown = 1;
  for (let i = 0; i <= REAL_LIMITS.maxDepth; i++) deep = ['Negate', deep];
  failure(runtime.evaluate(prepared(deep)), 'depth-budget');
  failure(runtime.parse('\\sqrt'.repeat(REAL_LIMITS.maxDepth + 1) + '2'), 'depth-budget');
  failure(runtime.parse('\\frac1'.repeat(400) + '2'), 'depth-budget');
  const cyclic: unknown[] = ['Negate']; cyclic.push(cyclic);
  failure(runtime.evaluate(prepared(cyclic)), 'depth-budget');
  failure(runtime.evaluate(prepared(['Add', ...Array(REAL_LIMITS.maxNodes).fill(1)])), 'node-budget');
  failure(runtime.evaluateSource('1+2', {}, { maxOperations: 2 }), 'operation-budget');
  number(runtime.evaluateSource('1+2', {}, { maxOperations: 3 }), 3);
  failure(runtime.evaluateSource('1^{1025}'), 'operation-budget');
  failure(runtime.evaluateSource('\\sqrt[1025]{1}'), 'operation-budget');
  failure(runtime.evaluateSource('2^3', {}, { maxAbsExponent: 2 }), 'operation-budget');
  number(runtime.evaluateSource('2^3', {}, { maxAbsExponent: 3 }), 8);
  failure(runtime.evaluateSource('2^3', {}, { maxNodes: Infinity }), 'invalid-budget');
  failure(runtime.evaluateSource('2^3', {}, { maxTimeMs: 0 }), 'invalid-budget');
  failure(runtime.evaluateSource('2^3', {}, { maxOperations: REAL_LIMITS.maxOperations + 1 }), 'invalid-budget');
});

test('часовий бюджет детермінований; наступний виклик працює', t => {
  const original = performance.now.bind(performance);
  let elapsed = 0;
  const clock = t.mock.method(performance, 'now', () => elapsed += 2);
  const result = runtime.evaluateSource('2+3', {}, { maxTimeMs: 1 });
  clock.mock.restore();
  assert.ok(original() > 0);
  failure(result, 'time-budget');
});

test('production API без DOM у справжньому Worker; дані й recovery переносні', async () => {
  const worker = new Worker(new URL('./fixtures/real-runtime.worker.mjs', import.meta.url));
  try {
    const parsed = runtime.parse(' 0*(1/x) ');
    assert.ok(parsed.ok);
    if (!parsed.ok) return;
    const message = once(worker, 'message');
    worker.postMessage(parsed.value);
    const [response] = await message;
    assert.equal(response.hasDom, false);
    assert.equal(response.source, parsed.value.source);
    assert.equal(response.undefined.ok, false);
    assert.equal(response.undefined.diagnostic.reason, 'divide-by-zero');
    number(response.valid, 0);
    number(response.next, 3.5);
  } finally { await worker.terminate(); }
});
