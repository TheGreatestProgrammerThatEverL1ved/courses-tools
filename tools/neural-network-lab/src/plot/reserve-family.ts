import type { PlotViewport, SampledCurve } from './sampling/contract.ts';

/** Scope: gap-free explicit list families only. One drawable row must not
 * fan out into an unbounded number of independent rendering objects. */
export function isReserveFamily(curve: SampledCurve): boolean {
  return curve.topology === 'path' && curve.status === 'sampled' && curve.gaps.length === 0
    && curve.segments.length > 0 && curve.segments.length <= 32 && !curve.markers
    && !!curve.branchKeys && !!curve.elementIndices && !!curve.elementPositions
    && curve.branchKeys.length === curve.segments.length
    && curve.elementIndices.length === curve.segments.length
    && curve.elementPositions.length === curve.segments.length
    && new Set(curve.branchKeys).size <= 8;
}

/** The ordinary path wire contract does not certify coverage. Require each
 * separate keyed branch to span the complete origin without a missing
 * interval; don't connect paths, even if different keys share endpoints. */
export function completeReserveFamily(curve: SampledCurve, viewport: PlotViewport): boolean {
  if (!isReserveFamily(curve)) return false;
  const branches = new Map<string, { index: number; position: number; endX: number; endY: number }>();
  for (const [i, points] of curve.segments.entries()) {
    if (points.length < 2 || points.some(([x, y], n) => !Number.isFinite(x) || !Number.isFinite(y)
        || n > 0 && !(points[n - 1][0] < x))) return false;
    const key = curve.branchKeys![i], index = curve.elementIndices![i], position = curve.elementPositions![i];
    const first = points[0], last = points.at(-1)!, old = branches.get(key);
    if (old ? old.index !== index || old.position !== position || old.endX !== first[0] || old.endY !== first[1]
      : first[0] !== viewport.xMin) return false;
    branches.set(key, { index, position, endX: last[0], endY: last[1] });
  }
  return [...branches.values()].every(({ endX }) => endX === viewport.xMax);
}

type Branches = Pick<SampledCurve,'branchKeys'|'elementIndices'|'elementPositions'>;
export function sameReserveBranches(a: Branches, b: Branches): boolean {
  if (!a.branchKeys || !b.branchKeys) return !a.branchKeys && !b.branchKeys;
  if(a.branchKeys.length>32||b.branchKeys.length>32)return false;
  const tuples=(shape: Branches)=>new Set(shape.branchKeys!.map((key,i)=>
    JSON.stringify([key,shape.elementIndices?.[i],shape.elementPositions?.[i]])));
  const first=tuples(a),second=tuples(b);
  return first.size===second.size&&[...first].every(tuple=>second.has(tuple));
}
