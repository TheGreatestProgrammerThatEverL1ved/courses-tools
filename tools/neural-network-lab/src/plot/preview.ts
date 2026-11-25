import { displayViewport, displayPoint, worldPoint } from './coordinates/transform.ts';
import type { NumericPoint } from '../math/contract.ts';
import type { PlotViewport, SampledCurve } from './sampling/contract.ts';
import { clipSegments } from './clip.ts';
import type { ReserveAxisLine } from './reserve-axis-line.ts';

export interface PreviewOrigin {
  readonly key: string;
  readonly source: string;
  readonly requestId: string;
  readonly sessionId: string;
  readonly viewport: PlotViewport;
  readonly certifiedAxisLine?: ReserveAxisLine;
}
/** Presentation of accepted or speculative sampled numbers, never a computation publication.
 * Gaps/diagnostics describe origin sampling, not the target viewport. */
export type PlotPreview = Readonly<{ origin: PreviewOrigin } & (
  { kind: 'point'; point: NumericPoint } |
  { kind: 'curve'; statistic?:SampledCurve['statistic'];topology?:'path'|'region'|'points';elementIndices?:readonly number[];elementPositions?:readonly number[];connectionPairs?:SampledCurve['connectionPairs'];elementKeys?:readonly string[];branchKeys?:readonly string[];connectionSegments?:SampledCurve['segments'];markers?:SampledCurve['markers'];boundary?:'strict'|'inclusive';boundarySegments?:readonly (readonly import('./sampling/contract.ts').Point[])[];boundaryKinds?:readonly ('strict'|'inclusive')[]; segments: SampledCurve['segments']; gaps: SampledCurve['gaps'];
    diagnostics: SampledCurve['diagnostics']; partial: boolean }
)>;

export function projectPreview(base: PlotPreview, viewport: PlotViewport): PlotPreview {
  if(base.kind==='curve'&&base.topology)return base;
  if (base.kind==='curve' && viewport.coordinates) return Object.freeze({...base,segments:clipSegments(base.segments.map(s=>s.map(p=>displayPoint(p,viewport))),displayViewport(viewport)).map(s=>s.map(p=>worldPoint(p,viewport)))});
  return base.kind === 'point' ? base : Object.freeze({ ...base, segments: clipSegments(base.segments, viewport) });
}

export function pointInViewport(point: NumericPoint, v: PlotViewport): boolean {
  const [x, y] = point.coordinates;
  return x >= v.xMin && x <= v.xMax && y >= v.yMin && y <= v.yMax;
}
