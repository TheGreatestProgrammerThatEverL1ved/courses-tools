import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engine, rawParse, guarded, network, activations, parserProbe } from './math.mjs';

const near = (actual, expected, tolerance = 1e-10) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected}`);
test('R1: raw AST для всіх типів; семантичний LaTeX round-trip', () => {
  const ce = engine();
  for (const row of parserProbe()) {
    assert.equal(row.raw[0], row.head, row.id);
    assert.deepEqual(ce.box(row.roundTrip).json, ce.box(row.raw).json, row.id);
  }
});
test('R1: функція, scope, індекс, piecewise, pair/list, complex, локальні помилки', () => {
  const ce = engine();
  ce.assign('f', ce.box(['Function', ['Power', 'x', 2], 'x']));
  near(ce.parse('f(3)').N().re, 9);
  near(guarded(ce, rawParse(ce, String.raw`\frac{x_1}{2}`), { x_1: 6 }).re, 3);
  const pw = rawParse(ce, String.raw`\begin{cases}\sqrt{-x}&x<0\\x&x\ge0\end{cases}`);
  near(guarded(ce, pw, { x: -4 }).re, 2);
  near(guarded(ce, pw, { x: 3 }).re, 3);
  assert.deepEqual(guarded(ce, rawParse(ce, '(1,2)')).json, ['Tuple', 1, 2]);
  assert.deepEqual(guarded(ce, rawParse(ce, '[1,2,3]')).json, ['List', 1, 2, 3]);
  near(guarded(ce, rawParse(ce, 'i^2'), {}, { complex: true }).re, -1);
  near(guarded(ce, rawParse(ce, String.raw`\sqrt{-1}`), {}, { complex: true }).im, 1);
  assert.throws(() => guarded(ce, rawParse(ce, String.raw`\sqrt{-1}`)), /domain/);
  assert.throws(() => rawParse(ce, String.raw`\frac{1}{}`), /syntax/);
  assert.throws(() => guarded(ce, rawParse(ce, 'q+1')), /unknown-symbol/);
  assert.throws(() => guarded(ce, ['Evaluate', "'alert(1)'"]), /unsupported/);
  assert.throws(() => guarded(ce, ['Add', 1, 2], {}, { maxSteps: 2 }), /budget/);
  near(guarded(ce, rawParse(ce, '2+3')).re, 5);
  ce.assign('x', 99);
  near(guarded(ce, rawParse(ce, 'x+1'), { x: 2 }).re, 3);
  near(ce.parse('x').N().re, 99);
});
test('R1: canonical/simplify НЕ визначає область початкової формули', () => {
  const ce = engine();
  assert.equal(ce.parse('x/x').json, 1); // Відтворює небезпеку кандидата.
  for (const [source, excluded, valid, expected] of [
    ['x/x', 0, 2, 1], [String.raw`\frac{x^2-1}{x-1}`, 1, 2, 3],
    [String.raw`\sqrt{x}^2`, -1, 4, 4], ['0*(1/x)', 0, 1, 0],
    [String.raw`\tan(x)`, Math.PI / 2, 0, 0], [String.raw`\ln(x)`, 0, 1, 0]
  ]) {
    const raw = rawParse(ce, source);
    assert.throws(() => guarded(ce, raw, { x: excluded }), /domain/, source);
    near(guarded(ce, raw, { x: valid }).re, expected);
  }
});
test('R1: дві сигмоїди, Identity, повернення, спільні активації', () => {
  for (const [x, h1, h2, y] of [[0, .006692851, .000000306, .006692545], [2, .993307149, .006692851, .986614298], [4, .999999694, .993307149, .006692545]]) {
    const actual = network(x);
    [actual.h[0], actual.h[1], actual.y].forEach((v, i) => near(v, [h1, h2, y][i], 1e-8));
    near(network(x, { activation: 'identity' }).y, 10);
    assert.deepEqual(network(x), actual);
  }
  const ce = engine();
  for (const x of [-1000, -10, 0, 10, 1000]) {
    for (const name of Object.keys(activations)) near(guarded(ce, [name, x]).re, activations[name](x));
  }
  assert.equal(activations.sigmoid(-1000), 0);
  assert.equal(activations.sigmoid(1000), 1);
});
