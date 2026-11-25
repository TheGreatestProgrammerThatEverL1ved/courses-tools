import { createSnapshotEvaluator } from './evaluate.ts';
import { completeReserveFamily } from '../plot/reserve-family.ts';
import { isReserveCandidate, reserveGeometryMatches, reserveLimits, reserveViewport } from './reserve-protocol.ts';
import type { ReserveSnapshot } from './reserve-protocol.ts';
import type { ReserveAxisLine } from '../plot/reserve-axis-line.ts';

export async function evaluateReserve({rows,network,complexMode,analysis,plot}: ReserveSnapshot) {
  if(rows.some(row=>row.featureBinding))return; // No live recipes may reach evaluation here.
  const viewport = reserveViewport(plot.viewport);
  if (!viewport) return;
  const lines=new Map<string,ReserveAxisLine>();
  const outcome = await createSnapshotEvaluator()(
    { rows,network,complexMode,analysis,plot: { ...plot, budget: reserveLimits } }, () => false, {viewport,axisLines:lines},
  );
  if (!outcome?.result.ok || !outcome.geometry) return;
  const curves=outcome.geometry.curves.filter(row=>row.result.ok&&!('kind' in row.result.value)&&isReserveCandidate(row.result.value)
    &&(!row.result.value.branchKeys||completeReserveFamily(row.result.value,viewport)));
  const axisLines=curves.flatMap(({id})=>{const line=lines.get(id);return line?[{id,...line}]:[];});
  const geometry = { ...outcome.geometry, curves, ...(axisLines.length?{axisLines}:{}) };
  if (reserveGeometryMatches(geometry, viewport, plot.curves)) return geometry;
}
