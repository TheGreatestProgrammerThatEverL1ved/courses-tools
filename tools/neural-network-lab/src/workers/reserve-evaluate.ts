import { createSnapshotEvaluator } from './evaluate.ts';
import { isReserveCandidate, reserveGeometryMatches, reserveLimits, reserveViewport } from './reserve-protocol.ts';
import type { ReserveSnapshot } from './reserve-protocol.ts';

export async function evaluateReserve({rows,network,complexMode,analysis,plot}: ReserveSnapshot) {
  const viewport = reserveViewport(plot.viewport);
  if (!viewport) return;
  const outcome = await createSnapshotEvaluator()(
    { rows,network,complexMode,analysis,plot: { ...plot, budget: reserveLimits } }, () => false, viewport,
  );
  if (!outcome?.result.ok || !outcome.geometry) return;
  const geometry = { ...outcome.geometry, curves: outcome.geometry.curves.filter(row =>
    row.result.ok && !('kind' in row.result.value) && isReserveCandidate(row.result.value)) };
  if (reserveGeometryMatches(geometry, viewport, plot.curves)) return geometry;
}
