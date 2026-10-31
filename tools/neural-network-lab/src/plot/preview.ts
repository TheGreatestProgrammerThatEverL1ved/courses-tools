import type { NumericPoint } from '../math/contract.ts';
import type { PlotViewport, SampledCurve } from './sampling/contract.ts';
import { clipSegments } from './clip.ts';

export interface PreviewOrigin {
  readonly key: string;
  readonly source: string;
  readonly requestId: string;
  readonly sessionId: string;
  readonly viewport: PlotViewport;
}
/** Presentation of already accepted numbers, never a computation publication.
 * Gaps/diagnostics describe origin sampling, not the target viewport. */
export type PlotPreview = Readonly<{ origin: PreviewOrigin } & (
  { kind: 'point'; point: NumericPoint } |
  { kind: 'curve'; segments: SampledCurve['segments']; gaps: SampledCurve['gaps'];
    diagnostics: SampledCurve['diagnostics']; partial: boolean }
)>;

export function projectPreview(base: PlotPreview, viewport: PlotViewport): PlotPreview {
  return base.kind === 'point' ? base : Object.freeze({ ...base, segments: clipSegments(base.segments, viewport) });
}

export function pointInViewport(point: NumericPoint, v: PlotViewport): boolean {
  const [x, y] = point.coordinates;
  return x >= v.xMin && x <= v.xMax && y >= v.yMin && y <= v.yMax;
}
