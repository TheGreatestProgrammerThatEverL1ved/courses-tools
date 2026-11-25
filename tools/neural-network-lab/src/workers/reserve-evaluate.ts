import { createSnapshotEvaluator } from './evaluate.ts';
import { isReserveCandidate, reserveGeometryMatches, reserveLimits, reserveViewport } from './reserve-protocol.ts';
import type { ReserveSnapshot } from './reserve-protocol.ts';

export async function evaluateReserve(snapshot: ReserveSnapshot) {
  const viewport = reserveViewport(snapshot.plot.viewport);
  if (!viewport) return;
  const outcome = await createSnapshotEvaluator()(
    { ...snapshot, plot: { ...snapshot.plot, budget: reserveLimits } }, () => false, viewport,
  );
  if (!outcome?.result.ok || !outcome.geometry) return;
  const geometry = { ...outcome.geometry, curves: outcome.geometry.curves.filter(row =>
    row.result.ok && !('kind' in row.result.value) && isReserveCandidate(row.result.value)) };
  if (reserveGeometryMatches(geometry, viewport, snapshot.plot.curves)) return geometry;
}
