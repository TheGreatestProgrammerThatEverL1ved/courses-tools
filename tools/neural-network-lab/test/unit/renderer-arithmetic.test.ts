import assert from 'node:assert/strict';
import { test } from 'node:test';
import { axisScreenLine } from '../../src/plot/renderer-arithmetic.ts';

test('axis screen intersections retain finite coordinates near Float64 maximum', () => {
  // y=256: the right-border homogeneous numerator overflows although y is small.
  const line = [-(2 ** 1022), 0, 2 ** 1014];
  const fixed = axisScreenLine(line, 800, 600, 10);
  assert.deepEqual(fixed, [-256, 0, 1]);
  assert.equal(-fixed[0] / fixed[2], 256);
  assert.equal((fixed[0] + fixed[2] * 810) / fixed[2], 554);
  assert.deepEqual(line, [-(2 ** 1022), 0, 2 ** 1014]);
  const vertical = axisScreenLine([-(2 ** 1022), 2 ** 1014, 0], 800, 600);
  assert.deepEqual(vertical, [-256, 1, 0]);
});

test('axis normalization handles signs, asymmetric extents and only the overflow path', () => {
  assert.deepEqual(axisScreenLine([2 ** 1022, 0, -(2 ** 1014)], 600, 800), [256, 0, -1]);
  for (const line of [[-256,0,1], [-1e300,0,1e297], [0,0,0], [-1e308,1,1]]) {
    assert.equal(axisScreenLine(line,800,600),line);
  }
});
