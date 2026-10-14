import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { Worker } from 'node:worker_threads';
import { createCalculatorRuntime, DOCUMENT_LIMITS } from '../../src/calculator/dependencies.ts';
import type { CalculatorDiagnosticCode, CalculatorDocument, CalculatorRow, DocumentBudget } from '../../src/calculator/dependencies.ts';

const runtime = createCalculatorRuntime();
const rows = (...sources: string[]): CalculatorRow[] => sources.map((source, index) => ({ id: `row-${index}`, source }));
function document(input: readonly CalculatorRow[], budget: DocumentBudget = {}): CalculatorDocument {
  const result = runtime.evaluate(input, budget);
  assert.ok(result.ok, JSON.stringify(result));
  return result.value;
}
function scalar(doc: CalculatorDocument, id: string, expected: number): void {
  const row = doc.rows.find(row => row.id === id)!;
  assert.ok(row, id);
  assert.ok(row.result.ok, JSON.stringify(row));
  assert.equal(row.result.value.kind, 'scalar');
  if (row.result.value.kind === 'scalar') {
    assert.ok(Number.isFinite(row.result.value.value));
    assert.ok(Math.abs(row.result.value.value - expected) <= 1e-10 * (1 + Math.abs(expected)), JSON.stringify(row));
  }
}
function diagnostic(doc: CalculatorDocument, id: string, code: CalculatorDiagnosticCode, reason?: string): void {
  const row = doc.rows.find(row => row.id === id)!;
  assert.ok(row, id);
  assert.equal(row.result.ok, false, JSON.stringify(row));
  if (!row.result.ok) {
    assert.equal(row.result.diagnostic.code, code, JSON.stringify(row));
    if (reason) assert.equal(row.result.diagnostic.reason, reason);
  }
  scalar(document(rows('2+3')), 'row-0', 5);
}
const ordered = (doc: CalculatorDocument) => ({ ...doc, rows: [...doc.rows].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0) });

test('E2.4: s(E) класифікується за видом, включно з Greek та indexed names', () => {
  for (const symbol of ['f', 'a', 'g_1', '\\theta', 'α_1', '\\varphi']) {
    scalar(document(rows(`${symbol}(x)=x^2`, `${symbol}(3)`)), 'row-1', 9);
    scalar(document(rows(`${symbol}=2`, `${symbol}(3)`)), 'row-1', 6);
    diagnostic(document(rows(`${symbol}(3)`, '2+3')), 'row-0', 'ambiguous-call-or-product');
    diagnostic(document(rows(`${symbol}*3`)), 'row-0', 'unknown-symbol');
  }
  scalar(document(rows('a=2', 'b=1', 'c=2', 'a(b+c)')), 'row-3', 6);
  scalar(document(rows('a(t)=t^2', 'b=1', 'c=2', 'a(b+c)')), 'row-3', 9);
  scalar(document(rows('f=2', 'f(3)^2')), 'row-1', 18); // multiplication precedence
  scalar(document(rows('f(t)=t+1', 'f(3)^2')), 'row-1', 16); // call is one operand
  scalar(document(rows('f(x,y)=x+2y', 'f(2,3)')), 'row-1', 8);
  scalar(document(rows('f()=2', 'f()')), 'row-1', 2);
  diagnostic(document(rows('f(x)=x', 'f(2,3)')), 'row-1', 'invalid-arity');
  diagnostic(document(rows('f(x)=x', 'f*2')), 'row-1', 'function-requires-call');
});

test('E2.4: forward references, однакові граф і результати при переставленні', () => {
  const input = rows('f(3)+b', 'b=2a', 'f(t)=t^2+a', 'a=2');
  const expected = ordered(document(input));
  scalar(expected, 'row-0', 15);
  assert.deepEqual(expected.rows.find(row => row.id === 'row-0')!.dependencies, ['row-1', 'row-2']);
  assert.deepEqual(expected.rows.find(row => row.id === 'row-2')!.dependencies, ['row-3']);
  for (const permutation of [[...input].reverse(), [input[2], input[0], input[3], input[1]], [input[1], input[3], input[0], input[2]]]) {
    assert.deepEqual(ordered(document(permutation)), expected);
  }
});

test('E2.4: зміни, invalid → repaired, видалення й зміна виду без stale values', () => {
  const input = rows('a=2', 'b=3a', 'c=b+1', 'c+2', '7');
  scalar(document(input), 'row-3', 9);
  const changed = input.map(row => row.id === 'row-0' ? { ...row, source: 'a=4' } : row);
  scalar(document(changed), 'row-1', 12); scalar(document(changed), 'row-3', 15);
  for (const invalid of ['a=', 'a=(1+', 'a=1/0', 'a=q']) {
    const broken = changed.map(row => row.id === 'row-0' ? { ...row, source: invalid } : row);
    const doc = document(broken);
    diagnostic(doc, 'row-1', 'dependency-error'); diagnostic(doc, 'row-3', 'dependency-error');
    scalar(doc, 'row-4', 7);
    assert.deepEqual(ordered(document([...broken].reverse())), ordered(doc));
  }
  scalar(document(input), 'row-3', 9);
  diagnostic(document(input.slice(1)), 'row-1', 'unknown-symbol');
  scalar(document(rows('f(t)=t^2', 'f(3)')), 'row-1', 9);
  scalar(document(rows('f=2', 'f(3)')), 'row-1', 6);
});

test('E2.4: параметри локальні, free symbols та globals без capture', () => {
  const input = rows('a=3', 't=99', 'h(t)=a+t', 'f(a)=h(a)', 'f(2)', 'h(4)');
  const doc = document(input);
  scalar(doc, 'row-4', 5); scalar(doc, 'row-5', 7);
  assert.deepEqual(doc.rows[2].parameters, ['t']);
  assert.deepEqual(doc.rows[2].dependencies, ['row-0']);
  assert.deepEqual(doc.rows[3].dependencies, ['row-2']);
  scalar(document(input.map(row => row.id === 'row-0' ? { ...row, source: 'a=5' } : row)), 'row-4', 7);
  diagnostic(document(rows('f(t)=t+x', 'f(2)', '9')), 'row-0', 'unknown-symbol');
  scalar(document(rows('f(t)=t(3)', 'f(2)')), 'row-1', 6);
  diagnostic(document(rows('f(t,t)=t', 'f(2)', '9')), 'row-0', 'invalid-definition');
});

test('E2.4: duplicate/conflicting definitions локальні й не залежать від порядку', () => {
  for (const input of [rows('a=2', 'a=3', 'a+1', '7'), rows('f(t)=t', 'f(x,y)=x+y', 'f(1)', '7'),
    rows('f=2', 'f(t)=t^2', 'f(3)', '7'), rows('θ=2', '\\theta=3', 'θ+1', '7')]) {
    const doc = document(input);
    const conflict = input[0].source === 'f=2';
    diagnostic(doc, 'row-0', conflict ? 'symbol-kind-conflict' : 'duplicate-definition');
    diagnostic(doc, 'row-1', conflict ? 'symbol-kind-conflict' : 'duplicate-definition');
    diagnostic(doc, 'row-2', 'dependency-error'); scalar(doc, 'row-3', 7);
    assert.deepEqual(doc.rows[2].dependencies, ['row-0', 'row-1']);
    assert.deepEqual(ordered(document([...input].reverse())), ordered(doc));
  }
});

test('E2.4: прямі/непрямі cycles, mixed function cycle та unknown локальні', () => {
  for (const input of [rows('a=a+1', 'a+2', '7'), rows('a=b+1', 'b=a+1', 'a+2', '7'),
    rows('f(t)=g(t)', 'g(t)=f(t)', 'f(2)', '7'), rows('a=f(1)', 'f(t)=a+t', 'f(2)', '7')]) {
    const doc = document(input);
    diagnostic(doc, 'row-0', 'cyclic-dependency');
    if (input.length === 4) diagnostic(doc, 'row-1', 'cyclic-dependency');
    diagnostic(doc, `row-${input.length - 2}`, 'dependency-error');
    scalar(doc, `row-${input.length - 1}`, 7);
    assert.deepEqual(ordered(document([...input].reverse())), ordered(doc));
  }
  const unknown = document(rows('a=q+1', 'a+2', 'f(2)', '7'));
  diagnostic(unknown, 'row-0', 'unknown-symbol'); diagnostic(unknown, 'row-1', 'dependency-error');
  diagnostic(unknown, 'row-2', 'ambiguous-call-or-product'); scalar(unknown, 'row-3', 7);
});

test('E2.4: початкова domain і eager аргументи, включно з unused parameters', () => {
  for (const [definition, call, reason] of [
    ['f(t)=t/t', 'f(0)', 'divide-by-zero'], ['f(t)=(\\sqrt{t})^2', 'f(-1)', 'sqrt-negative'],
    ['f(t)=1', 'f(1/0)', 'divide-by-zero'], ['f(t)=0', 'f(\\sqrt{-1})', 'sqrt-negative'],
    ['f(t)=t/t', '0*f(0)', 'divide-by-zero'], ['f(t)=t/t', 'f(0)^0', 'divide-by-zero'],
    ['f(x,y)=x', 'f(2,1/0)', 'divide-by-zero'],
  ]) {
    const doc = document(rows(definition, call, '7'));
    diagnostic(doc, 'row-1', 'domain-error', reason); scalar(doc, 'row-2', 7);
  }
  diagnostic(document(rows('f(t)=1', 'f(1e308*1e308)', '7')), 'row-1', 'nonfinite-result');
  scalar(document(rows('f(t)=t/t', 'f(2)')), 'row-1', 1);
});

const provenanceCases: [string[], number][] = [
  [['a=1/3', '(-8)^a'], -2],
  [['a=1/6', 'b=a+a', '(-8)^b'], -2],
  [['g(t)=t/3', 'f(x)=(-8)^{g(x)}', 'f(1)'], -2],
  [['f(t)=t', '(-8)^{f(1/3)}'], -2],
  [['f(t)=t', '(-2)^{f(9007199254740993-9007199254740992)}'], -2],
  [['a=(0.1+0.2-0.3)*10000000000000000+1', '(-2)^a'], -2],
  [['a=1+0.2^{1000}', 'f(t)=t', '(-2)^{f(a)}'], 2],
  [['f(t)=t-t', '(-2)^{f(\\sqrt{2})}'], 1],
];
test('E2.4: точне походження показників у scalar і function композиціях', () => {
  for (const [sources, expected] of provenanceCases) scalar(document(rows(...sources)), `row-${sources.length - 1}`, expected);
  for (const literal of ['0.3333333333333334', '1.000000000000000000001']) {
    diagnostic(document(rows(`a=${literal}`, 'f(t)=t', '(-1)^{f(a)}')), 'row-2', 'domain-error', 'complex-in-real');
  }
  diagnostic(document(rows('a=\\sqrt{2}', '(-1)^a')), 'row-1', 'domain-error', 'unproven-real-power');
});

test('E2.4: Greek aliases, simple indices, source/ID та cloneable immutable snapshots', () => {
  const input = [{ id: '__proto__', source: '  α_1 = 1/3 \n' }, { id: 'fn', source: '\\lambda(θ)=θ+α_1' },
    { id: 'call', source: '\\lambda(2)' }, { id: 'power', source: '(-8)^{\\alpha_1}' }];
  const before = structuredClone(input);
  const doc = document(input);
  scalar(doc, 'call', 7 / 3); scalar(doc, 'power', -2);
  assert.deepEqual(doc.rows[1].parameters, ['theta']);
  assert.deepEqual(doc.rows[1].dependencies, ['__proto__']);
  for (let i = 0; i < input.length; i++) {
    assert.equal(doc.rows[i].source, input[i].source); assert.equal(doc.rows[i].id, input[i].id);
  }
  assert.deepEqual(input, before);
  assert.ok(Object.isFrozen(doc)); assert.ok(Object.isFrozen(doc.rows)); assert.ok(Object.isFrozen(doc.rows[1].ast));
  assert.deepEqual(document(structuredClone(input)), doc);
  assert.deepEqual(structuredClone(doc), doc);
  input[0].source = 'α_1=2';
  scalar(document(input), 'power', 64);
  scalar(doc, 'power', -2);
});

test('E2.4: reserved/unsupported syntax, accessors, shape та ізоляція документа', () => {
  for (const source of ['x=2', 'y=2', 'π=2', 'e=2', 'i=2', 'f(π)=2', 'f(x+x)=2', 'ab=2']) {
    diagnostic(document(rows(source, '7')), 'row-0', 'invalid-definition');
  }
  for (const source of ['eval("2+3")', '<script>2</script>', '\\href{x}{2}', '\\sin(2)', 'a=1=2']) {
    const doc = document(rows(source, '7'));
    assert.equal(doc.rows[0].result.ok, false); scalar(doc, 'row-1', 7);
  }
  diagnostic(document(rows('f(t)=1', 'f(\\operatorname{evil}(2))', '7')), 'row-1', 'invalid-symbol');
  scalar(document(rows('f(t)=t^2', 'f(3)')), 'row-1', 9);
  diagnostic(document(rows('f(3)')), 'row-0', 'ambiguous-call-or-product');
  scalar(document(rows('f=2', 'f(3)')), 'row-1', 6);
  const accessor = Object.defineProperty({ id: 'getter' }, 'source', { enumerable: true, get() { assert.fail('source getter must not run'); } });
  assert.equal(runtime.evaluate([accessor as CalculatorRow]).ok, false);
  const duplicate = runtime.evaluate([{ id: 'same', source: '2' }, { id: 'same', source: '3' }]);
  assert.ok(!duplicate.ok); assert.equal(duplicate.diagnostic.code, 'duplicate-row-id');
  assert.equal(runtime.evaluate(null as unknown as CalculatorRow[]).ok, false);
  scalar(document(rows('2+3')), 'row-0', 5);
});

test('E2.4: real та document budgets обмежують AST, source, calls і expansion', () => {
  diagnostic(document(rows('2^3', '7'), { maxAbsExponent: 2 }), 'row-0', 'operation-budget');
  diagnostic(document(rows('(-8)^{1/3}', '7'), { maxRationalSteps: 1 }), 'row-0', 'operation-budget');
  diagnostic(document(rows('1+2', '7'), { maxOperations: 2 }), 'row-0', 'operation-budget');
  diagnostic(document(rows('1+2', '7'), { maxNodes: 2 }), 'row-0', 'node-budget');
  diagnostic(document(rows('123', '7'), { maxSourceLength: 2 }), 'row-0', 'source-budget');
  diagnostic(document(rows('f(t)=t', 'f(f(2))', '7'), { maxFunctionCalls: 1 }), 'row-1', 'operation-budget');
  diagnostic(document(rows('f(t)=t+t', 'f(2)', '7'), { maxExpansionNodes: 3 }), 'row-1', 'node-budget');
  diagnostic(document(rows('f(t)=t', 'f(f(2))', '7'), { maxDepth: 2 }), 'row-1', 'depth-budget');
  diagnostic(document(rows('f(x)=x+1', '7'), { maxSyntaxTokens: 7 }), 'row-0', 'syntax-budget');
  diagnostic(document(rows('f(t)=t', 'f(2)', '7'), { maxParameters: 1, maxNodes: 3 }), 'row-0', 'node-budget');
  diagnostic(document(rows('f(x,y)=x+y', '7'), { maxParameters: 1 }), 'row-0', 'operation-budget');
  for (const [input, budget] of [
    [rows('2', '3'), { maxRows: 1 }], [rows('12', '34'), { maxTotalSourceLength: 3 }],
    [rows('1+2', '3+4'), { maxTotalNodes: 5 }], [rows('a=2', 'a+1', 'a+2'), { maxDependencies: 1 }],
  ] as [CalculatorRow[], DocumentBudget][]) {
    const result = runtime.evaluate(input, budget); assert.ok(!result.ok); assert.equal(result.diagnostic.code, 'document-budget');
    scalar(document(rows('2+3')), 'row-0', 5);
  }
  for (const budget of [{ maxRows: DOCUMENT_LIMITS.maxRows + 1 }, { maxTimeMs: 0 }, { unknown: 1 }]) {
    const result = runtime.evaluate(rows('7'), budget); assert.ok(!result.ok); assert.equal(result.diagnostic.code, 'invalid-budget');
  }
  const prototypeKey = runtime.evaluate(rows('7'), JSON.parse('{"__proto__": 1}'));
  assert.ok(!prototypeKey.ok); assert.equal(prototypeKey.diagnostic.code, 'invalid-budget');
  const accessor = Object.defineProperty({}, 'maxRows', { enumerable: true, get() { assert.fail('budget getter must not run'); } });
  const getter = runtime.evaluate(rows('7'), accessor);
  assert.ok(!getter.ok); assert.equal(getter.diagnostic.code, 'invalid-budget');
});

test('E2.4: кооперативний часовий budget та recovery детерміновані', t => {
  let elapsed = 0;
  const clock = t.mock.method(performance, 'now', () => elapsed += 2);
  const result = runtime.evaluate(rows('2+3'), { maxDocumentTimeMs: 1 });
  clock.mock.restore();
  assert.ok(!result.ok); assert.equal(result.diagnostic.code, 'document-budget');
  elapsed = 0;
  const rowClock = t.mock.method(performance, 'now', () => elapsed += 0.25);
  const local = runtime.evaluate(rows('2+3'), { maxTimeMs: 1 });
  rowClock.mock.restore();
  assert.ok(local.ok); diagnostic(local.value, 'row-0', 'time-budget');
  scalar(document(rows('2+3')), 'row-0', 5);
});

test('E2.4: production API через structuredClone і справжній Worker без DOM', async () => {
  const inputs = [rows('f(x)=x^2', 'f(3)'), rows('f=2', 'f(3)'), rows('f(3)', '7'),
    rows('a=2', 'b=1', 'c=2', 'a(b+c)'), rows('f(t)=t/t', 'f(0)', '7'),
    rows('a=b', 'b=a', 'a+1', '7'), rows('θ=2', '\\theta=3', 'θ', '7'),
    ...provenanceCases.map(([sources]) => rows(...sources)),
    rows('a=2', 'b=2a', 'c=b+1', '7'), rows('a=', 'b=2a', 'c=b+1', '7'),
    rows('a=4', 'b=2a', 'c=b+1', '7'), rows('f=2', 'f(t)=t', 'f(3)', '7'),
    rows('f(3)+a', 'f(t)=t^2', 'a=2')];
  const before = structuredClone(inputs);
  const expected = inputs.map(input => document(input));
  const worker = new Worker(new URL('./fixtures/calculator.worker.mjs', import.meta.url));
  try {
    const message = once(worker, 'message'); worker.postMessage(structuredClone(inputs));
    const [response] = await message;
    assert.equal(response.hasDom, false); assert.equal(response.inputsUnchanged, true);
    assert.deepEqual(response.results, expected.map(value => ({ ok: true, value })));
    scalar(response.results[0].value, 'row-1', 9);
    scalar(response.results[1].value, 'row-1', 6);
    diagnostic(response.results[2].value, 'row-0', 'ambiguous-call-or-product');
    scalar(response.results[3].value, 'row-3', 6);
    diagnostic(response.results[4].value, 'row-1', 'domain-error', 'divide-by-zero');
    for (let i = 0; i < provenanceCases.length; i++) {
      const [sources, value] = provenanceCases[i];
      scalar(response.results[7 + i].value, `row-${sources.length - 1}`, value);
    }
    const updates = 7 + provenanceCases.length;
    scalar(response.results[updates].value, 'row-2', 5);
    diagnostic(response.results[updates + 1].value, 'row-2', 'dependency-error');
    scalar(response.results[updates + 1].value, 'row-3', 7);
    scalar(response.results[updates + 2].value, 'row-2', 9);
    diagnostic(response.results[updates + 3].value, 'row-0', 'symbol-kind-conflict');
    diagnostic(response.results[updates + 3].value, 'row-2', 'dependency-error');
    scalar(response.results[updates + 4].value, 'row-0', 11);
    scalar(response.recovery.value, 'row-0', 5);
  } finally { await worker.terminate(); }
  assert.deepEqual(inputs, before);
});
