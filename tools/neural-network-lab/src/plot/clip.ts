import { exact, add, sub, mul, div, rounded } from './viewport-exact.ts';
import type { PlotViewport, Point, SampledCurve } from './sampling/contract.ts';

function interpolate(a: number, b: number, t: number): number {
  // Same-sign differences are finite; opposite-sign weighted terms cannot overflow.
  return (a < 0) === (b < 0) ? a + (b - a) * t : a * (1 - t) + b * t;
}

export function clipCrossing(a: Point, b: Point, axis: 0 | 1, bound: number): Point {
  let distance = bound - a[axis], span = b[axis] - a[axis];
  if (!Number.isFinite(span)) {
    distance = bound / 2 - a[axis] / 2;
    span = b[axis] / 2 - a[axis] / 2;
  }
  const aOther = a[1 - axis], bOther = b[1 - axis];
  let other = interpolate(aOther, bOther, distance / span);
  // A narrow target through huge opposite coordinates can round t to 1/2,
  // erasing the entire visible diagonal. Use fixed-size exact geometry arithmetic
  // only on the cancellation/overflow path; ordinary clipping stays binary64.
  if (!Number.isFinite(b[axis] - a[axis]) || ((aOther < 0) !== (bOther < 0)
    && Math.abs(other) <= 16 * Number.EPSILON * Math.max(Math.abs(aOther), Math.abs(bOther)))) {
    other = rounded(add(exact(aOther), div(mul(sub(exact(bOther), exact(aOther)),
      sub(exact(bound), exact(a[axis]))), sub(exact(b[axis]), exact(a[axis])))));
  }
  return axis === 0 ? [bound, other] : [other, bound];
}

/** Clip one accepted chord against four half-planes, never between segments.
 * Assign the clipped axis exactly to the boundary, avoiding a collapsed global
 * parameter interval for a viewport tiny relative to the original chord. */
export function clipChord(a: Point, b: Point, v: PlotViewport): readonly [Point, Point] | undefined {
  for (const [axis, bound, lower] of [[0, v.xMin, true], [0, v.xMax, false],
    [1, v.yMin, true], [1, v.yMax, false]] as const) {
    const outsideA = lower ? a[axis] < bound : a[axis] > bound;
    const outsideB = lower ? b[axis] < bound : b[axis] > bound;
    if (outsideA && outsideB) return;
    if (outsideA) a = clipCrossing(a, b, axis, bound);
    else if (outsideB) b = clipCrossing(b, a, axis, bound);
  }
  return [a, b];
}

/** Reproject accepted chords only; never interpolate across a gap or reuse
 * a previously clipped frame. Each original chord contributes at most two vertices. */
export function clipSegments(segments: SampledCurve['segments'], viewport: PlotViewport): SampledCurve['segments'] {
  const result: Point[][] = [];
  for (const segment of segments) {
    let part: Point[] | undefined;
    for (let i = 1; i < segment.length; i++) {
      const chord = clipChord(segment[i - 1], segment[i], viewport);
      if (!chord || chord[0][0] >= chord[1][0] || !chord.flat().every(Number.isFinite)) { part = undefined; continue; }
      const [a, b] = chord, last = part?.at(-1);
      if (last && last[0] === a[0] && last[1] === a[1]) part!.push(b);
      else { part = [a, b]; result.push(part); }
    }
  }
  return Object.freeze(result.map(part => Object.freeze(part.map(p => Object.freeze([p[0], p[1]] as const)))));
}
