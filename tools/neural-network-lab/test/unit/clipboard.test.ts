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
  const fraction = prepareSingleExpressionPaste('1/2x');
  assert.equal(fraction.ok && fraction.latex.includes('\\frac{1}{2x}'), true);
});

test('single-expression paste відхиляє неповний і багатовиразний clipboard', () => {
  for (const source of ['x+1\ny-1', '\\frac{1}{2}\nx+1', '1e-', 'f(', 'f()', 'x+*y', 'NaN', '\\frac{1}{}', '\\frac{1}',
    '$x+1', 'x+1$', '\\(x+1', '\\evil{x}', '<script>alert(1)</script>']) {
    assert.equal(prepareSingleExpressionPaste(source).ok, false, source);
  }
});
