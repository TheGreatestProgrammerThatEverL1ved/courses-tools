import { rowUsesAnalysis } from '../calculator/syntax/analysis-source.ts';
import { completeReserveFamily, isReserveFamily } from '../plot/reserve-family.ts';
import { sliderBoundsLength } from '../calculator/sliders/bounds.ts';
import type { CalculatorDocument } from '../calculator/dependencies.ts';
import { randomSamplesLength } from '../math/analysis/random-state.ts';
import { coordinateSettings, displayPoint, displayViewport, worldViewport } from '../plot/coordinates/transform.ts';
import { presentationSourceLength } from '../plot/presentation/model.ts';
import { axisLineMatchesSource, axisLineSegments } from '../plot/reserve-axis-line.ts';
import type { ReserveAxisLine } from '../plot/reserve-axis-line.ts';
import { isViewport, samplingLimits } from '../plot/sampling/contract.ts';
import type { PlotViewport, SampledCurve } from '../plot/sampling/contract.ts';
import { isComputeSnapshot, isPlotGeometry, isWireData } from './protocol.ts';
import type { ComputeSnapshot, PlotGeometry, PlotSnapshot } from './protocol.ts';

// Separate speculative limits. Neither this lane nor its failure can change the exact limits.
// Spatial sampling yields frequently; allow for Chromium's nested timer delay
// without increasing the existing per-chunk or authoritative time limits.
const limits = samplingLimits({ maxTimeMs: 1200, maxEvaluations: 8192, maxVertices: 4096, maxIntervals: 1024 });
export const reserveMaxGeometryBytes = 512_000;
export const reserveLimits = Object.freeze(limits);
export type ReserveSnapshot = Pick<ComputeSnapshot, 'rows' | 'network' | 'complexMode' | 'analysis'> & { readonly plot: PlotSnapshot };
export type ReserveRequest = { readonly type: 'reserve'; readonly requestId: string; readonly snapshot: ReserveSnapshot };
type AxisLineEntry = ReserveAxisLine & { readonly id: string };
export type ReserveGeometry = PlotGeometry & { readonly axisLines?: readonly AxisLineEntry[] };
export type ReserveResult = { readonly type: 'reserve-result'; readonly requestId: string; readonly geometry?: ReserveGeometry };

export function canPrepareReserve({ rows, network, analysis }: Omit<ReserveSnapshot, 'plot'>) {
  if (rows.length > 64) return false;
  let entries = 0, values = 0, units = 0;
  for (const row of rows) {
    const samples = row.randomSamples;
    if (!samples) continue;
    entries += samples.length;
    if (entries > 16) return false;
    for (const sample of samples) {
      values += sample.values.length;
      if (values > 256 || !sample.values.every(n => typeof n === 'number' && Number.isFinite(n))) return false;
    }
    units += randomSamplesLength(samples);
    if (units > 16_384) return false;
  }
  // Manifests are passed intact; exact wire validation checks table ownership
  // and shuffle shape. The runtime still requires the original owner/site/keys.
  let tableUnits=0,orders=0,keys=0,shuffleBytes=0;
  for(const {id,tableCell,tableColumn,shuffleOrders} of rows){
    if(tableColumn&&(tableColumn.rowIds.length>64||(tableColumn.cellIds?.length??0)>64))return false;
    if(tableCell)tableUnits+=JSON.stringify(tableCell).length;
    if(tableColumn)tableUnits+=JSON.stringify(tableColumn).length;
    if(tableUnits>16_384)return false;
    if(shuffleOrders){
      orders+=shuffleOrders.length;
      if(orders>16)return false;
      for(const entry of shuffleOrders){keys+=entry.order.length;if(keys>256)return false;}
      shuffleBytes+=2*JSON.stringify([id,shuffleOrders]).length;
      if(shuffleBytes>16_384)return false;
    }
  }
  const usesAnalysis = rows.some(rowUsesAnalysis);
  return rows.every(row => !row.featureBinding)
    && rows.reduce((n, row) => n + row.source.length + presentationSourceLength(row.presentation) + sliderBoundsLength(row.sliderBounds)
      + (row.parameterBounds ? row.parameterBounds.min.length + row.parameterBounds.max.length : 0), tableUnits) <= 32_768
    && (usesAnalysis ? analysis !== undefined && analysis.length <= 32 && JSON.stringify(analysis).length <= 32_768 : analysis === undefined)
    && (!network?.model || network.model.inputs.length + network.model.layers.reduce((n, l) =>
      n + l.neurons.reduce((m, neuron) => m + 1 + neuron.weights.length, 0), 0) <= 512);
}

/** A short authored table can grow when a computed column returns a list.
 * Use resolved slots, including holes, both on accepted exact and after the
 * speculative resolver, before it spends any of the sampling budget. */
export function canReserveEvaluatedDocument(document: CalculatorDocument): boolean {
  if(document.shuffleProposal||document.randomProposal)return false;
  let slots=0;
  for(const {tableColumn,result} of document.rows){
    if(!tableColumn)continue;
    if(!result.ok||result.value.kind!=='list')return false;
    const count=Math.max(tableColumn.rowIds.length,result.value.values.length,result.value.slots?.length??0);
    slots+=count;
    if(count>64||slots>128)return false;
  }
  return true;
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

/** Use the smallest six-pixel quadtree grid that preserves current physical
 * density on doubled spans, capped at depth 9. A target denser than this
 * geometry can support falls back; explicit/linked retain the full 3×. */
export function spatialReserveViewport(v: PlotViewport): PlotViewport {
  const maxSide = Math.max(v.width, v.height);
  if (coordinateSettings(v).grid === 'polar') return v;
  const grid = Math.min(3072, 6 * 2 ** Math.ceil(Math.log2(maxSide / 9)));
  if (maxSide <= grid) return v;
  const ratio = grid/maxSide;
  return { ...v, width:Math.max(1,Math.round(v.width*ratio)), height:Math.max(1,Math.round(v.height*ratio)) };
}

export function isReserveRequest(value: unknown): value is ReserveRequest {
  if (!value || typeof value !== 'object') return false;
  const { type, requestId, snapshot } = value as ReserveRequest;
  return type === 'reserve' && typeof requestId === 'string' && /^reserve\/\d{1,16}$/.test(requestId)
    && isComputeSnapshot(snapshot) && Object.keys(snapshot).every(key => ['rows','network','complexMode','analysis','plot'].includes(key))
    && !!snapshot.plot && !snapshot.plot.automatic && !snapshot.plot.budget
    && canPrepareReserve(snapshot)
    && new Set(snapshot.rows.map(row=>row.id)).size===snapshot.rows.length
    && snapshot.plot.curves.every(curve => snapshot.rows.some(row =>
      !row.tableCell&&!row.tableColumn&&row.id===curve.id&&row.source===curve.source));
}

export function isReserveCandidate(value: SampledCurve): boolean {
  if(value.branchKeys)return isReserveFamily(value)&&!value.statistic&&!value.boundarySegments&&!value.connectionSegments;
  if (value.topology === 'points' || value.branchKeys || value.statistic || value.markers
    || value.elementIndices || value.elementPositions || value.connectionSegments) return false;
  if (value.topology) return value.status === 'sampled' && !value.gaps.length;
  const known = (gap: SampledCurve['gaps'][number]) => gap.reason === 'domain' || gap.reason === 'offscreen';
  return value.status === 'sampled' ? value.gaps.every(known)
    // Explicit depth-limited gaps have true local X bounds. Other budget
    // refusals and partial spatial geometry cannot make this claim.
    : value.status === 'budget-exhausted' && value.segments.length > 0 && value.gaps.some(gap => gap.reason === 'depth')
      && value.gaps.every(gap => known(gap) || gap.reason === 'depth');
}

export function reserveGeometryMatches(value: unknown, viewport: PlotViewport, curves: PlotSnapshot['curves']): value is ReserveGeometry {
  if(!value||typeof value!=='object'||Array.isArray(value))return false;
  let geometry=value as PlotGeometry;
  let axisLines:ReserveGeometry['axisLines'];
  if(Object.hasOwn(value,'axisLines')){
    if(!isWireData(value))return false;
    ({axisLines,...geometry}=value as ReserveGeometry);
    if(!Array.isArray(axisLines)||!axisLines.length||axisLines.length>curves.length)return false;
  }
  const area = displayViewport(viewport);
  const inside = (v: number, a: number, b: number) => {
    const rounding = Math.max(Math.abs(a), Math.abs(b)) * (16 * Number.EPSILON);
    return Number.isFinite(v) && v >= a - rounding && v <= b + rounding;
  };
  const shapeFits = (curve: SampledCurve) => (!curve.branchKeys||completeReserveFamily(curve,viewport))&&[...curve.segments, ...(curve.boundarySegments ?? [])].every(path => path.every(point => {
    const [x, y] = displayPoint(point, viewport);
    // Explicit Y is intentionally unclamped; spatial paths/fills are bounded by the sampler rectangle.
    return inside(x, area.xMin, area.xMax) && (curve.topology&&!curve.branchKeys ? inside(y, area.yMin, area.yMax) : Number.isFinite(y));
  }));
  if(!(isPlotGeometry(geometry) && !geometry.automatic && !geometry.diagnostic
    && JSON.stringify(geometry.viewport) === JSON.stringify(viewport)
    && (Object.keys(reserveLimits) as (keyof typeof reserveLimits)[]).every(key => geometry.limits[key] === reserveLimits[key])
    && geometry.curves.every(row => curves.some(input => input.id === row.id && input.source === row.source)
      && row.result.ok && !('kind' in row.result.value) && isReserveCandidate(row.result.value) && shapeFits(row.result.value))
    && JSON.stringify(value).length * 2 <= reserveMaxGeometryBytes))return false;
  if(!axisLines)return true;
  const seen=new Set<string>();
  for(const marker of axisLines){
    if(!marker||typeof marker!=='object'||Object.keys(marker).length!==3||typeof marker.id!=='string'
      ||marker.axis!=='x'&&marker.axis!=='y'||!Number.isFinite(marker.value)||seen.has(marker.id))return false;
    seen.add(marker.id);
    const curve=geometry.curves.find(row=>row.id===marker.id),row=curve?.result,expected=axisLineSegments(marker,viewport);
    if(!curve||!axisLineMatchesSource(marker,curve.source)||!row?.ok||'kind' in row.value||row.value.topology!=='path'||row.value.status!=='sampled'
      ||row.value.gaps.length||row.value.diagnostics.length||!expected
      ||JSON.stringify(row.value.segments)!==JSON.stringify(expected))return false;
  }
  return true;
}
