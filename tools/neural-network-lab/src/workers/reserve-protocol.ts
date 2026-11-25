import { rowUsesAnalysis } from '../calculator/syntax/analysis-source.ts';
import { displayPoint, displayViewport, worldViewport } from '../plot/coordinates/transform.ts';
import { isViewport, samplingLimits } from '../plot/sampling/contract.ts';
import type { PlotViewport, SampledCurve } from '../plot/sampling/contract.ts';
import { isComputeSnapshot, isPlotGeometry } from './protocol.ts';
import type { ComputeSnapshot, PlotGeometry, PlotSnapshot } from './protocol.ts';

// Separate speculative limits. Neither this lane nor its failure can change the exact limits.
// Spatial sampling yields frequently; allow for Chromium's nested timer delay
// without increasing the existing per-chunk or authoritative time limits.
const limits = samplingLimits({ maxTimeMs: 1200, maxEvaluations: 8192, maxVertices: 4096, maxIntervals: 1024 });
const maxBytes = 512_000;
export const reserveLimits = Object.freeze(limits);
export type ReserveSnapshot = Pick<ComputeSnapshot, 'rows' | 'network' | 'complexMode'> & { readonly plot: PlotSnapshot };
export type ReserveRequest = { readonly type: 'reserve'; readonly requestId: string; readonly snapshot: ReserveSnapshot };
export type ReserveResult = { readonly type: 'reserve-result'; readonly requestId: string; readonly geometry?: PlotGeometry };

export function canPrepareReserve({ rows, network }: Pick<ReserveSnapshot, 'rows' | 'network'>) {
  // Do not infer a reusable analysis/feature dependency cone. Keep clone and
  // preparation work modest and skip documents with potentially large stored data.
  return rows.length <= 64
    && rows.every(row => !row.featureBinding && !row.tableCell && !row.tableColumn && !row.shuffleOrders && !row.randomSamples)
    && rows.reduce((n, row) => n + row.source.length, 0) <= 32_768
    && !rows.some(rowUsesAnalysis)
    && (!network?.model || network.model.inputs.length + network.model.layers.reduce((n, l) =>
      n + l.neurons.reduce((m, neuron) => m + 1 + neuron.weights.length, 0), 0) <= 512);
}

/** Double each displayed span. 3× virtual pixels preserves up to 1.5× zoom-in
 * density in either axis. Only the sampler sees virtual pixels, never formulas. */
export function reserveViewport(v: PlotViewport): PlotViewport | undefined {
  if (!isViewport(v)) return;
  const d = displayViewport(v), hx = (d.xMax - d.xMin) / 2, hy = (d.yMax - d.yMin) / 2;
  try {
    const wide = { ...worldViewport({ xMin: d.xMin - hx, xMax: d.xMax + hx,
      yMin: d.yMin - hy, yMax: d.yMax + hy }, v), width: v.width * 3, height: v.height * 3 };
    return isViewport(wide) ? wide : undefined;
  } catch { return undefined; }
}

export function isReserveRequest(value: unknown): value is ReserveRequest {
  if (!value || typeof value !== 'object') return false;
  const { type, requestId, snapshot } = value as ReserveRequest;
  return type === 'reserve' && typeof requestId === 'string' && /^reserve\/\d{1,16}$/.test(requestId)
    && isComputeSnapshot(snapshot) && Object.keys(snapshot).every(key => ['rows','network','complexMode','plot'].includes(key))
    && !!snapshot.plot && !snapshot.plot.automatic && !snapshot.plot.budget
    && snapshot.plot.curves.every(curve => snapshot.rows.some(row => row.id === curve.id && row.source === curve.source))
    && canPrepareReserve(snapshot);
}

export function isCompleteReserve(value: SampledCurve): boolean {
  return value.status === 'sampled' && value.topology !== 'points' && !value.branchKeys && !value.statistic && !value.markers
    && !value.elementIndices && !value.elementPositions && !value.connectionSegments
    && (value.topology ? !value.gaps.length : value.gaps.every(gap => gap.reason === 'domain' || gap.reason === 'offscreen'));
}

export function reserveGeometryMatches(value: unknown, viewport: PlotViewport, curves: PlotSnapshot['curves']): value is PlotGeometry {
  const area = displayViewport(viewport);
  const inside = (v: number, a: number, b: number) => {
    const rounding = Math.max(Math.abs(a), Math.abs(b)) * (16 * Number.EPSILON);
    return Number.isFinite(v) && v >= a - rounding && v <= b + rounding;
  };
  const shapeFits = (curve: SampledCurve) => [...curve.segments, ...(curve.boundarySegments ?? [])].every(path => path.every(point => {
    const [x, y] = displayPoint(point, viewport);
    // Explicit Y is intentionally unclamped; spatial paths/fills are bounded by the sampler rectangle.
    return inside(x, area.xMin, area.xMax) && (curve.topology ? inside(y, area.yMin, area.yMax) : Number.isFinite(y));
  }));
  return isPlotGeometry(value) && !value.automatic && !value.diagnostic
    && JSON.stringify(value.viewport) === JSON.stringify(viewport)
    && (Object.keys(reserveLimits) as (keyof typeof reserveLimits)[]).every(key => value.limits[key] === reserveLimits[key])
    && value.curves.every(row => curves.some(input => input.id === row.id && input.source === row.source)
      && row.result.ok && !('kind' in row.result.value) && isCompleteReserve(row.result.value) && shapeFits(row.result.value))
    && JSON.stringify(value).length * 2 <= maxBytes;
}
