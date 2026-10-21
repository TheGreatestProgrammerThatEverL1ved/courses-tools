import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pointLabelScreenPosition } from '../../src/plot/point-label-position.ts';
import { isViewport, PLOT_LIMITS } from '../../src/plot/sampling/contract.ts';
import type { PlotViewport, Point } from '../../src/plot/sampling/contract.ts';

function check(viewport: PlotViewport, point: Point, expected: Point) {
  assert.equal(isViewport(viewport), true, 'fixture lies within the unchanged viewport contract');
  const before = structuredClone({ viewport, point });
  const actual = pointLabelScreenPosition(Object.freeze(point), Object.freeze(viewport));
  assert.deepEqual({ viewport, point }, before);
  actual.forEach((value, axis) => {
    assert.ok(Number.isFinite(value));
    assert.ok(value >= 0 && value <= (axis === 0 ? viewport.width : viewport.height));
    const tolerance = Math.abs(expected[axis]) * 8 * Number.EPSILON;
    assert.ok(Math.abs(value - expected[axis]) <= tolerance, `${axis}: ${value} ≠ ${expected[axis]}`);
  });
  return actual;
}

test('E2.8e refinement: overflow regression for X and reversed Y, with independent 3/4 screen positions', () => {
  const viewport = { xMin: -1e307, xMax: 1e307, yMin: -10, yMax: 10, width: 800, height: 600 };
  // Three quarters across 800 px is 600, independent of the projection code.
  assert.deepEqual(check(viewport, [5e306, 0], [600, 300]), [600, 300]);
  assert.deepEqual(check({ ...viewport, xMin: -10, xMax: 10, yMin: -1e307, yMax: 1e307 },
    [0, -5e306], [400, 450]), [400, 450]);
  check({ ...viewport, yMin: -1e307, yMax: 1e307 }, [5e306, -5e306], [600, 450]);
});

test('E2.8e refinement: finite extreme ranges, large same-sign offsets, endpoints and maximum dimensions', () => {
  const max = Number.MAX_VALUE, dimension = PLOT_LIMITS.maxDimension;
  const viewports: PlotViewport[] = [
    { xMin: -max / 2, xMax: max / 2, yMin: -max / 2, yMax: max / 2, width: 800, height: 600 },
    { xMin: max / 2, xMax: max, yMin: -max, yMax: -max / 2, width: dimension, height: dimension },
    { xMin: 8e307, xMax: 1.6e308, yMin: -1.6e308, yMax: -8e307, width: 1024, height: 512 },
    { xMin: -max / 2, xMax: max / 2, yMin: -max / 2, yMax: max / 2, width: 1, height: 1 },
  ];
  for (const v of viewports) {
    assert.deepEqual(check(v, [v.xMin, v.yMax], [0, 0]), [0, 0]);
    assert.deepEqual(check(v, [v.xMax, v.yMin], [v.width, v.height]), [v.width, v.height]);
    check(v, [v.xMin / 2 + v.xMax / 2, v.yMin / 2 + v.yMax / 2], [v.width / 2, v.height / 2]);
  }
  // Exact binary powers make the 1/4 and 3/4 expectations independent of decimal rounding.
  const unit = 2 ** 1020;
  check({ xMin: -unit, xMax: 3 * unit, yMin: -3 * unit, yMax: unit, width: 1024, height: 512 },
    [0, -2 * unit], [256, 384]);
  const base = 2 ** 1023, step = 2 ** 971;
  const adjacent = { xMin: base, xMax: base + step, yMin: -base - step, yMax: -base, width: 800, height: 600 };
  assert.deepEqual(check(adjacent, [base, -base], [0, 0]), [0, 0]);
  assert.deepEqual(check(adjacent, [base + step, -base - step], [800, 600]), [800, 600]);
});

test('E2.8e refinement: ordinary teaching scales and tiny accepted spans/subpixel coordinates', () => {
  const ordinary = { xMin: -10, xMax: 10, yMin: -10, yMax: 10, width: 800, height: 600 };
  check(ordinary, [2, 4], [480, 180]);
  check(ordinary, [-1, 0], [360, 300]);
  check({ xMin: -2, xMax: 6, yMin: -3, yMax: 1, width: 390, height: 264 }, [0, -2], [97.5, 198]);
  check({ xMin: -0.125, xMax: 0.375, yMin: 0.25, yMax: 0.75, width: 1024, height: 512 },
    [0.25, 0.375], [768, 384]);
  check({ xMin: 0, xMax: 1e-308, yMin: -1e-308, yMax: 0, width: 1, height: 1 },
    [5e-309, -5e-309], [0.5, 0.5]);
  // Dividing MIN_VALUE by 2 first would lose a representable screen distance.
  const tiny = Number.MIN_VALUE;
  const v = { xMin: 0, xMax: 2, yMin: -2, yMax: 0, width: 800, height: 600 };
  assert.deepEqual(check(v, [tiny, -tiny], [400 * tiny, 300 * tiny]), [400 * tiny, 300 * tiny]);
});
