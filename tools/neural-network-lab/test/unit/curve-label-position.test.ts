import assert from 'node:assert/strict';
import { test } from 'node:test';
import { curveLabelScreenPosition as position } from '../../src/plot/curve-label-position.ts';
import { isViewport } from '../../src/plot/sampling/contract.ts';
import type { PlotViewport, SampledCurve } from '../../src/plot/sampling/contract.ts';

const v = { xMin: -2, xMax: 2, yMin: -2, yMax: 2, width: 800, height: 600 };
function check(segments: SampledCurve['segments'], viewport: PlotViewport, expected: readonly number[] | undefined) {
  assert.ok(isViewport(viewport));
  const before = structuredClone(segments), bounds = { ...viewport };
  const result = position(segments, viewport);
  if (!expected) assert.equal(result, undefined);
  else {
    assert.ok(result);
    assert.ok(result.every(Number.isFinite));
    result.forEach((n, i) => assert.ok(Math.abs(n - expected[i]) < 1e-9, `${result} != ${expected}`));
    assert.ok(result[0] >= 0 && result[0] <= viewport.width && result[1] >= 0 && result[1] <= viewport.height);
  }
  assert.deepEqual(segments, before); assert.deepEqual(viewport, bounds);
}

test('E2.8f: independent line/x²/1/x chord midpoints; segment ordering, no gaps or imaginary poles', () => {
  check([[[-2, -2], [0, 0], [2, 2]]], v, [200, 450]);
  // y=x²: first chord (-2,4)→(-1,1) is visible from (-4/3,2).
  check([[[-2, 4], [-1, 1], [0, 0], [1, 1], [2, 4]]], v, [500 / 3, 75]);
  check([[[-2, -0.5], [-1, -1]], [[1, 1], [2, 0.5]]], v, [100, 412.5]);
  // Offscreen branches must not be joined through the viewport across a gap.
  check([[[-1, -5], [-0.1, -10]], [[0.1, 10], [1, 5]]], v, undefined);
  check([[[-1, -5], [-0.1, -10]], [[1, 1], [2, 0.5]]], v, [700, 187.5]);
});

test('E2.8f: clip both offscreen endpoints, all sides, tangency, empty/degenerate and later visible chords', () => {
  check([[[-1, -4], [1, 4]]], v, [400, 300]);
  check([[[-4, -1], [4, 1]]], v, [400, 300]);
  check([[[-4, -4], [4, 4]]], v, [400, 300]);
  check([[[-4, 0], [0, 4]]], v, undefined); // touches only one corner
  check([[[-2, -4], [-2, 4]]], v, [0, 300]); // lies on boundary
  check([[], [[0, 0]], [[0, 0], [0, 0]]], v, undefined);
  check([[[-2, 4], [-1, 3], [0, 0]]], v, [1000 / 3, 150]);
  check([[[-4, 3], [4, 3]]], v, undefined);
  check([], v, undefined);
});

test('E2.8f: finite screen coordinates on wide/tiny/offset viewports and overflowing chord differences', () => {
  check([[[-1e307, -1e307], [1e307, 1e307]]],
    { ...v, xMin: -1e307, xMax: 1e307, yMin: -1e307, yMax: 1e307 }, [400, 300]);
  check([[[-1, -Number.MAX_VALUE], [1, Number.MAX_VALUE]]], v, [400, 300]);
  check([[[0, 0], [1e-300, 1e-300]]], { ...v, xMin: 0, xMax: 1e-300, yMin: 0, yMax: 1e-300 }, [400, 300]);
  check([[[1e300, 1e300], [1.5e300, 1.5e300]]],
    { ...v, xMin: 1e300, xMax: 1.5e300, yMin: 1e300, yMax: 1.5e300 }, [400, 300]);
});
