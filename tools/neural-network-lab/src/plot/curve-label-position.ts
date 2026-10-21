import type { PlotViewport, Point, SampledCurve } from './sampling/contract.ts';
import { pointLabelScreenPosition } from './point-label-position.ts';

function interpolate(a: number, b: number, t: number): number {
  // Same-sign differences are finite; opposite-sign weighted terms cannot overflow.
  return (a < 0) === (b < 0) ? a + (b - a) * t : a * (1 - t) + b * t;
}

function crossing(a: Point, b: Point, axis: 0 | 1, bound: number): Point {
  let distance = bound - a[axis], span = b[axis] - a[axis];
  if (!Number.isFinite(span)) {
    distance = bound / 2 - a[axis] / 2;
    span = b[axis] / 2 - a[axis] / 2;
  }
  const other = interpolate(a[1 - axis], b[1 - axis], distance / span);
  return axis === 0 ? [bound, other] : [other, bound];
}

/** Clip one accepted chord against four half-planes, never between segments.
 * Assign the clipped axis exactly to the boundary, avoiding a collapsed global
 * parameter interval for a viewport tiny relative to the original chord. */
function clip(a: Point, b: Point, v: PlotViewport): readonly [Point, Point] | undefined {
  for (const [axis, bound, lower] of [[0, v.xMin, true], [0, v.xMax, false],
    [1, v.yMin, true], [1, v.yMax, false]] as const) {
    const outsideA = lower ? a[axis] < bound : a[axis] > bound;
    const outsideB = lower ? b[axis] < bound : b[axis] > bound;
    if (outsideA && outsideB) return;
    if (outsideA) a = crossing(a, b, axis, bound);
    else if (outsideB) b = crossing(b, a, axis, bound);
  }
  return [a, b];
}

/** First positive-length visible chord in accepted segment/vertex order.
 * Its clipped screen midpoint is a visual annotation, not a function evaluation.
 * Contract: accepted finite numeric segments and an isViewport viewport. */
export function curveLabelScreenPosition(segments: SampledCurve['segments'], v: PlotViewport): Point | undefined {
  for (const segment of segments) for (let i = 1; i < segment.length; i++) {
    const clipped = clip(segment[i - 1], segment[i], v);
    if (!clipped) continue;
    const a = pointLabelScreenPosition(clipped[0], v), b = pointLabelScreenPosition(clipped[1], v);
    if (a[0] === b[0] && a[1] === b[1]) continue;
    return [a[0] + (b[0] - a[0]) / 2, a[1] + (b[1] - a[1]) / 2];
  }
}
