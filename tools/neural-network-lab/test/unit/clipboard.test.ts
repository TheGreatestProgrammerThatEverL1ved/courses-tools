import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prepareSingleExpressionPaste } from '../../src/calculator/editor/clipboard.ts';

test('single-expression paste: базовий запис, оператори й багаторядковий дріб', () => {
  for (const source of ['1/2', 'f(x)=x^2', 'x_1', 'sigmoid(x)', 'relu(x)', 'identity(x)',
    '\\frac{\n1\n}{\n2\n}', '$\\frac{\n1\n}{\n2\n}$', '\\(\\frac{1}{2}\\)']) {
    const result = prepareSingleExpressionPaste(source);
    assert.equal(result.ok, true, source);
    if (result.ok) assert.ok(result.latex.length > 0);
  }
  const activation = prepareSingleExpressionPaste('sigmoid(x)');
  assert.equal(activation.ok && activation.latex.includes('\\operatorname{sigmoid}'), true);
  assert.deepEqual(prepareSingleExpressionPaste('\\operatorname{\\mathrm{sigmoid}}\\left(x\\right)'),
    { ok: true, latex: '\\operatorname{sigmoid}\\left(x\\right)' });
  const fraction = prepareSingleExpressionPaste('1/2x');
  assert.equal(fraction.ok && fraction.latex.includes('\\frac{1}{2x}'), true);
});

test('single-expression paste відхиляє неповний і багатовиразний clipboard', () => {
  for (const source of ['x+1\ny-1', '\\frac{1}{2}\nx+1', '1e-', 'f(', 'f()', 'x+*y', 'NaN', '\\frac{1}{}', '\\frac{1}',
    '$x+1', 'x+1$', '$$x+1$', '$$$x+1$$$', '\\(x+1', '\\evil{x}', '<script>alert(1)</script>']) {
    assert.equal(prepareSingleExpressionPaste(source).ok, false, source);
  }
});

test('текстове ділення зберігає пріоритет неявного й явного множення', () => {
  const examples = new Map([
    ['1/2(x+1)', '\\frac{1}{2\\left(x+1\\right)}'],
    ['1/2xy', '\\frac{1}{2xy}'],
    ['1/2x_1', '\\frac{1}{2x_{1}}'],
    ['(a+b)/3(x-1)y_2', '\\frac{\\left(a+b\\right)}{3\\left(x-1\\right)y_{2}}'],
    ['1/2*x', '\\frac{1}{2}\\cdot x'],
    ['2+3/4ab', '2+\\frac{3}{4ab}'],
    ['-2^2', '-2^{2}'],
    ['2^-2', '2^{-2}'],
    ['1.2e-3', '1.2\\cdot 10^{-3}'],
  ]);
  for (const [source, expected] of examples) {
    assert.deepEqual(prepareSingleExpressionPaste(source), { ok: true, latex: expected }, source);
  }
});

test('вкладений і обгорнутий некоректний clipboard відхиляється повністю', () => {
  for (const source of ['\\frac{1+}{2}', '\\frac{1}{2+}', '\\frac{1}{\\sqrt{2+}}',
    '$2**3$', '\\(2**3\\)', '\\frac{1}{2}+', '1/(2+)', '2^3^2', '0x12', '1e-']) {
    assert.equal(prepareSingleExpressionPaste(source).ok, false, source);
  }
});

test('степінь scientific token групує всю основу та зберігає знак показника', () => {
  for (const [input, expected] of [
    ['1e3^2', '\\left(1\\cdot 10^{3}\\right)^{2}'],
    ['2.5e3^2', '\\left(2.5\\cdot 10^{3}\\right)^{2}'],
    ['1.2e-3^2', '\\left(1.2\\cdot 10^{-3}\\right)^{2}'],
    ['2^-{2}', '2^{-\\left(2\\right)}'],
    ['2^-{2+1}', '2^{-\\left(2+1\\right)}'],
    ['2^{-2}', '2^{-2}'],
    ['2^-2', '2^{-2}'],
  ]) assert.deepEqual(prepareSingleExpressionPaste(input), { ok: true, latex: expected }, input);
});

test('власний MathLive clipboard та явне LaTeX-множення повторно вставляються', () => {
  for (const [input, expected] of [
    ['$$ x+1 $$', 'x+1'],
    ['$$ \\frac12 $$', '\\frac{1}{2}'],
    ['x\\cdot 2', 'x\\cdot 2'],
    ['x\\times 2', 'x\\cdot 2'],
    ['x\\cdot2', 'x\\cdot 2'],
    ['x\\times2', 'x\\cdot 2'],
    ['\\frac{1}{2}\\cdot x', '\\frac{1}{2}\\cdot x'],
    ['$$ \\left(2.5\\cdot10^3\\right)^2 $$', '\\left(2.5\\cdot 10^{3}\\right)^{2}'],
  ]) assert.deepEqual(prepareSingleExpressionPaste(input), { ok: true, latex: expected }, input);
});

test('компактний корінь читає один LaTeX-токен і зберігає межі операцій', () => {
  for (const [input, expected] of [
    ['sqrt(2)', '\\sqrt{2}'],
    ['$$ \\sqrt2 $$', '\\sqrt{2}'],
    ['\\sqrt x', '\\sqrt{x}'],
    ['\\sqrt23', '\\sqrt{2}3'],
    ['\\sqrt2x+1', '\\sqrt{2}x+1'],
    ['\\sqrt x^2', '\\sqrt{x}^{2}'],
    ['\\sqrt{x^2}', '\\sqrt{x^{2}}'],
    ['\\sqrt{x_1}', '\\sqrt{x_{1}}'],
    ['\\sqrt\\pi', '\\sqrt{\\pi}'],
    ['\\sqrt\\sqrt2', '\\sqrt{\\sqrt{2}}'],
    ['\\sqrt\\frac12', '\\sqrt{\\frac{1}{2}}'],
    ['$$ \\sqrt{1+\\sqrt2} $$', '\\sqrt{1+\\sqrt{2}}'],
    ['sqrt(1+sqrt(2)/2*x^2)', '\\sqrt{1+\\frac{\\sqrt{2}}{2}\\cdot x^{2}}'],
  ]) assert.deepEqual(prepareSingleExpressionPaste(input), { ok: true, latex: expected }, input);
});

test('неповні й непідтримувані аргументи кореня відхиляються у всьому виразі', () => {
  for (const input of ['\\sqrt', '$$ \\sqrt $$', '\\sqrt{}', '\\sqrt{2+}', '\\sqrt+', '\\sqrt-2',
    '\\sqrt^2', '\\sqrt_1', '\\sqrt[3]{2}', '\\sqrtx', '\\sqrt.5', '\\sqrt\\evil{2}',
    '\\sqrt\\sin(x)', '\\sqrt\\frac1', '\\sqrt\\sqrt', '\\sqrt{1+\\sqrt}',
    '\\frac{1}{\\sqrt}', '$$ \\sqrt{1+\\sqrt{2+}} $$']) {
    assert.equal(prepareSingleExpressionPaste(input).ok, false, input);
  }
});
