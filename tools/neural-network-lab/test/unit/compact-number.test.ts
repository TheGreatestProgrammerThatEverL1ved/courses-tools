import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compactNumber } from '../../src/ui/compact-number.ts';

test('readonly labels shorten long fractions, but keep ordinary integers and clean decimals', () => {
  assert.equal(compactNumber(1 / 3), '0.33333333');
  assert.equal(compactNumber(-1.2345678901234567), '-1.2345679');
  assert.equal(compactNumber(9.9999999999999), '10');
  assert.equal(compactNumber(123456789, 6, false), '123457000');
  for (const value of [0, -0, -42, 123456789, Number.MAX_SAFE_INTEGER, 1.25, 5e-21]) {
    assert.equal(compactNumber(value), String(value));
  }
});

test('finite extremes do not become infinity or zero under label rounding', () => {
  for (const sign of [-1, 1]) {
    const max = sign * Number.MAX_VALUE;
    assert.equal(compactNumber(max, 3), String(max)); // 1.80e+308 would overflow.
    assert.equal(compactNumber(max), `${sign < 0 ? '-' : ''}1.7976931e+308`);
    const smallest = sign * Number.MIN_VALUE;
    assert.equal(Number(compactNumber(smallest, 6)), smallest);
    const subnormal = sign * 1.234567890123456e-310;
    assert.equal(compactNumber(subnormal), `${sign < 0 ? '-' : ''}1.2345679e-310`);
    assert.equal(compactNumber(sign * 1.234567890123456e300), `${sign < 0 ? '-' : ''}1.2345679e+300`);
  }
});
