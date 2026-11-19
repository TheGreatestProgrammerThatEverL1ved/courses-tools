import { displayViewport, displayPoint } from './coordinates/transform.ts';
import type { PlotViewport, Point, SampledCurve } from './sampling/contract.ts';
import { clipChord } from './clip.ts';
import { pointLabelScreenPosition } from './point-label-position.ts';

/** First positive-length visible chord in accepted segment/vertex order.
 * Its clipped screen midpoint is a visual annotation, not a function evaluation.
 * Contract: accepted finite numeric segments and an isViewport viewport. */
export function curveLabelScreenPosition(segments: SampledCurve['segments'], v: PlotViewport): Point | undefined {
  if (v.coordinates) return curveLabelScreenPosition(segments.map(s=>s.map(p=>displayPoint(p,v))),displayViewport(v));
  for (const segment of segments) for (let i = 1; i < segment.length; i++) {
    const clipped = clipChord(segment[i - 1], segment[i], v);
    if (!clipped) continue;
    const a = pointLabelScreenPosition(clipped[0], v), b = pointLabelScreenPosition(clipped[1], v);
    if (a[0] === b[0] && a[1] === b[1]) continue;
    return [a[0] + (b[0] - a[0]) / 2, a[1] + (b[1] - a[1]) / 2];
  }
}
