import { displayViewport, displayPoint, worldPoint } from './coordinates/transform.ts';
import type { NumericPoint } from '../math/contract.ts';
import type { PlotViewport, SampledCurve } from './sampling/contract.ts';
import { clipSegments } from './clip.ts';
import { axisLineSegments } from './reserve-axis-line.ts';
import type { ReserveAxisLine } from './reserve-axis-line.ts';

export interface PreviewOrigin {
  readonly key: string;
  readonly source: string;
  readonly requestId: string;
  readonly sessionId: string;
  readonly viewport: PlotViewport;
  readonly certifiedAxisLine?: ReserveAxisLine;
  readonly reserveFamily?: true;
}
/** Presentation of accepted or speculative sampled numbers, never a computation publication.
 * Gaps/diagnostics describe origin sampling, not the target viewport. */
export type PlotPreview = Readonly<{ origin: PreviewOrigin } & (
  { kind: 'point'; point: NumericPoint } |
  { kind: 'curve'; statistic?:SampledCurve['statistic'];topology?:'path'|'region'|'points';elementIndices?:readonly number[];elementPositions?:readonly number[];connectionPairs?:SampledCurve['connectionPairs'];elementKeys?:readonly string[];branchKeys?:readonly string[];connectionSegments?:SampledCurve['segments'];markers?:SampledCurve['markers'];boundary?:'strict'|'inclusive';boundarySegments?:readonly (readonly import('./sampling/contract.ts').Point[])[];boundaryKinds?:readonly ('strict'|'inclusive')[]; segments: SampledCurve['segments']; gaps: SampledCurve['gaps'];
    diagnostics: SampledCurve['diagnostics']; partial: boolean }
)>;

export function projectPreview(base: PlotPreview, viewport: PlotViewport): PlotPreview {
  if (base.kind === 'curve' && base.origin.certifiedAxisLine) return Object.freeze({
    ...base, segments: axisLineSegments(base.origin.certifiedAxisLine, viewport) ?? [],
  });
  if (base.kind === 'curve' && base.origin.reserveFamily) {
    const target=displayViewport(viewport);
    const unproject=([x,y]:readonly [number,number])=>{
      const [wx,wy]=worldPoint([x,y],viewport);
      return [Math.min(viewport.xMax,Math.max(wx,viewport.xMin)),Math.min(viewport.yMax,Math.max(wy,viewport.yMin))] as const;
    };
    const parts=base.segments.flatMap((path,i)=>clipSegments([path.map(p=>displayPoint(p,viewport))],target).map(points=>({
      points:points.map(unproject),key:base.branchKeys![i],
      index:base.elementIndices![i],position:base.elementPositions![i],
    }))).filter(part=>part.points.every(point=>point.every(Number.isFinite)));
    return Object.freeze({...base,segments:parts.map(part=>part.points),branchKeys:parts.map(part=>part.key),
      elementIndices:parts.map(part=>part.index),elementPositions:parts.map(part=>part.position)});
  }
  if(base.kind==='curve'&&base.topology)return base;
  if (base.kind==='curve' && viewport.coordinates) return Object.freeze({...base,segments:clipSegments(base.segments.map(s=>s.map(p=>displayPoint(p,viewport))),displayViewport(viewport)).map(s=>s.map(p=>worldPoint(p,viewport)))});
  return base.kind === 'point' ? base : Object.freeze({ ...base, segments: clipSegments(base.segments, viewport) });
}

export function pointInViewport(point: NumericPoint, v: PlotViewport): boolean {
  const [x, y] = point.coordinates;
  return x >= v.xMin && x <= v.xMax && y >= v.yMin && y <= v.yMax;
}
