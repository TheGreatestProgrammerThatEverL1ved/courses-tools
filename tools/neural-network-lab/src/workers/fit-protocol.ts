import {copyPresentationSources,presentationSourceLength} from '../plot/presentation/model.ts';
import {copyTableCell,copyTableColumn,tableRowCounts,TABLE_LIMITS} from '../calculator/tables/row-contract.ts';
import {isFeatureBinding,featureSource} from '../math/analysis/feature-binding.ts';
import {copyShuffleOrders,shuffleOrdersLength} from '../math/shuffle-orders.ts';
import {copyRandomSamples,randomSamplesLength} from '../math/analysis/random-state.ts';
import { copySliderBounds, sliderBoundsLength } from '../calculator/sliders/bounds.ts';
import { copyParameterBounds } from '../plot/coordinates/parameter-bounds.ts';
import type { CalculatorDiagnostic, CalculatorRow } from '../calculator/dependencies.ts';
import { DOCUMENT_LIMITS } from '../calculator/limits.ts';
import type { DocumentLimits } from '../calculator/limits.ts';
import { REAL_LIMITS } from '../math/contract.ts';
import type { Diagnostic, Limits } from '../math/contract.ts';
import type { Viewport } from '../state/document.ts';
import type { BoundsAccuracy, BoundsInterval, EstimatedCurveBounds } from '../plot/sampling/bounds.ts';
import type { CurveSingletonEvidence } from '../plot/sampling/singleton.ts';
import { isViewport, PLOT_LIMITS, SAMPLING_LIMITS } from '../plot/sampling/contract.ts';
import type { DomainInterval, DomainPiece, SamplingLimits } from '../plot/sampling/contract.ts';
import { isAnalysisEntries, isCalculatorDiagnostic, isComputationMetadata, isNetworkRequest, isWireData, sameComputation } from './protocol.ts';
import type { ComputationMetadata, ComputeSnapshot } from './protocol.ts';

export const FIT_PROTOCOL_VERSION = 1;
// Ті самі загальні WIRE_LIMITS; outcome має cap числової геометрії, без truncation.
export const FIT_WIRE_LIMITS = Object.freeze({ maxOutcomeBytes: PLOT_LIMITS.maxGeometryBytes });
export interface FitSnapshot extends Pick<ComputeSnapshot,'analysis'|'analysisFailure'|'complexMode'|'network'> {
  readonly curve: CalculatorRow;
  readonly rows: readonly CalculatorRow[];
  readonly viewport: Viewport;
  readonly extent: Readonly<{ width: number; height: number }>;
  readonly interval: BoundsInterval;
  readonly accuracy: BoundsAccuracy;
  // Повні захоплені ліміти, а не overrides, що залежать від defaults отримувача.
  readonly limits: Readonly<{ preparation: Limits & DocumentLimits; sampling: SamplingLimits }>;
}
type FitIdentity = ComputationMetadata & Readonly<{
  protocol: 1; purpose: 'fit'; sessionId: string; intentId: string;
}>;
export type FitRequest = FitIdentity & Readonly<{ type: 'fit-request'; snapshot: FitSnapshot }>;
export type FitCancel = FitIdentity & Readonly<{ type: 'fit-cancel' }>;
export type FitInput = FitRequest | FitCancel;

/** Нескінченні оцінки — невизначеність, не доказ необмеженості/empty. */
export type FitWireBound = number | '-infinity' | '+infinity';
export type FitWireRange = readonly [FitWireBound, FitWireBound];
export interface FitWirePiece {
  readonly interval: DomainInterval;
  readonly enclosure: Readonly<{ domain: DomainPiece['enclosure']['domain']; range: FitWireRange; slope: FitWireRange }>;
}
type WithWireCoverage<T> = T extends EstimatedCurveBounds
  ? Omit<T, 'coverage'> & Readonly<{ coverage: readonly FitWirePiece[] }> : never;
export type FitBoundsOutcome = WithWireCoverage<EstimatedCurveBounds>;
export type FitOutcome = FitBoundsOutcome
  | Readonly<{ status: 'preparation-failed'; diagnostic: CalculatorDiagnostic }>;
/** Твердження довіреного math layer, не висновок wire guard із рівних проб. */
export type FitSingleton = CurveSingletonEvidence;
export type FitResult = FitIdentity & Readonly<{ type: 'fit-result'; snapshot: FitSnapshot; result: FitOutcome; singleton?: FitSingleton }>;
export type FitCancelled = FitIdentity & Readonly<{ type: 'fit-cancelled' }>;
export type FitResponse = FitResult | FitCancelled;

const record = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const keys = (v: Record<string, unknown>, required: readonly string[], optional: readonly string[] = []) =>
  required.every(k => Object.hasOwn(v, k)) && Object.keys(v).every(k => required.includes(k) || optional.includes(k));
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const counter = (v: unknown): v is number => finite(v) && Number.isSafeInteger(v) && v >= 0;
const token = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 128;
const safely = (check: () => boolean): boolean => { try { return check(); } catch { return false; } };
const identityKeys = ['type', 'protocol', 'purpose', 'sessionId', 'intentId', 'requestId',
  'documentEpoch', 'mathRevision', 'inputRevision', 'viewportRevision'];
function identity(v: Record<string, unknown>): boolean {
  return v.protocol === FIT_PROTOCOL_VERSION && v.purpose === 'fit' && token(v.sessionId) && token(v.intentId)
    && isComputationMetadata(v);
}
function limits(v: unknown, caps: Readonly<Record<string, number>>): boolean {
  return record(v) && keys(v, Object.keys(caps))
    && Object.entries(caps).every(([k, cap]) => counter(v[k]) && v[k] > 0 && v[k] <= cap);
}
function interval(v: unknown): v is BoundsInterval {
  return record(v) && keys(v, ['xMin', 'xMax']) && finite(v.xMin) && finite(v.xMax) && v.xMin < v.xMax;
}
function accuracy(v: unknown): v is BoundsAccuracy {
  return record(v) && keys(v, ['absoluteTolerance', 'relativeTolerance']) && finite(v.absoluteTolerance)
    && finite(v.relativeTolerance) && v.absoluteTolerance >= 0 && v.relativeTolerance >= 0 && v.relativeTolerance < 1
    && (v.absoluteTolerance > 0 || v.relativeTolerance > 0);
}
function snapshot(v: unknown): v is FitSnapshot {
  if (!record(v) || !keys(v, ['curve', 'rows', 'viewport', 'extent', 'interval', 'accuracy', 'limits'],['analysis','analysisFailure','complexMode','network'])
    ||v.analysis!==undefined&&!isAnalysisEntries(v.analysis)||v.analysisFailure!==undefined&&!isCalculatorDiagnostic(v.analysisFailure)||v.complexMode!==undefined&&v.complexMode!==true
    || !record(v.viewport) || !keys(v.viewport, ['xMin', 'xMax', 'yMin', 'yMax'],['coordinates'])
    || !record(v.extent) || !keys(v.extent, ['width', 'height']) || !isViewport({ ...v.viewport, ...v.extent })
    || !interval(v.interval) || !Object.is(v.interval.xMin, v.viewport.xMin) || !Object.is(v.interval.xMax, v.viewport.xMax)
    || !accuracy(v.accuracy) || !record(v.limits) || !keys(v.limits, ['preparation', 'sampling'])
    || !limits(v.limits.preparation, { ...REAL_LIMITS, ...DOCUMENT_LIMITS }) || !limits(v.limits.sampling, SAMPLING_LIMITS)) return false;
  const preparation = v.limits.preparation as Limits & DocumentLimits;
  if (!Array.isArray(v.rows)) return false;
  let sourceLength = 0;
  const ids = new Map<string, string>();
  let included = false;
  for (const row of [v.curve, ...v.rows]) {
    if (!record(row) || !keys(row, ['id', 'source'],['legacySyntax','preStatistics','parameterBounds','sliderBounds','shuffleOrders','randomSamples','connectPoints','featureBinding','tableCell','tableColumn','presentation']) || !token(row.id)
      ||row.legacySyntax!==undefined&&row.legacySyntax!==true||Object.hasOwn(row,'preStatistics')&&row.preStatistics!==true|| typeof row.source !== 'string' || row.source.length > preparation.maxSourceLength) return false;
    try{if(row.tableCell!==undefined)copyTableCell(row.tableCell);if(row.tableColumn!==undefined)copyTableColumn(row.tableColumn);}catch{return false;}
    if(row.featureBinding!==undefined&&(!isFeatureBinding(row.featureBinding)||row.source!==featureSource(row.featureBinding)||row.legacySyntax!==undefined||row.parameterBounds!==undefined||row.sliderBounds!==undefined))return false;
    if(row.parameterBounds!==undefined){try{copyParameterBounds(row.parameterBounds as never);}catch{return false;}}
    if(row.connectPoints!==undefined&&row.connectPoints!==true)return false;
    if(row.presentation!==undefined){try{copyPresentationSources(row.presentation);}catch{return false;}}
    if(row.shuffleOrders!==undefined){try{copyShuffleOrders(row.shuffleOrders);}catch{return false;}}
    if(Object.hasOwn(row,'randomSamples')){try{if(!copyRandomSamples(row.randomSamples).length)return false;}catch{return false;}}
    if(row.sliderBounds!==undefined){try{copySliderBounds(row.sliderBounds as never);}catch{return false;}}
    if (ids.has(row.id)) {
      // The selected row may also occur once in the authoritative document.
      if(!record(v.curve)||row.preStatistics!==v.curve.preStatistics)return false;
      if (included || !record(v.curve) || row.id !== v.curve.id || JSON.stringify([row.legacySyntax,row.parameterBounds,row.sliderBounds,row.shuffleOrders,row.randomSamples,row.connectPoints,row.featureBinding,row.tableCell,row.tableColumn,row.presentation])!==JSON.stringify([v.curve.legacySyntax,v.curve.parameterBounds,v.curve.sliderBounds,v.curve.shuffleOrders,v.curve.randomSamples,v.curve.connectPoints,v.curve.featureBinding,v.curve.tableCell,v.curve.tableColumn,v.curve.presentation]) || ids.get(row.id) !== row.source) return false;
      included = true; continue;
    }
    ids.set(row.id, row.source); sourceLength += presentationSourceLength(row.presentation as never)+shuffleOrdersLength(row.shuffleOrders as never)+randomSamplesLength(row.randomSamples as never)+sliderBoundsLength(row.sliderBounds as never)+row.source.length+(row.parameterBounds?(row.parameterBounds as {min:string;max:string}).min.length+(row.parameterBounds as {min:string;max:string}).max.length:0);
  }
  if (ids.size > preparation.maxRows+2*TABLE_LIMITS.maxCells) return false;
  if(v.network!==undefined&&(!isNetworkRequest(v.network,v.rows)||v.network.bindings.some(binding=>binding.rowId===(v.curve as CalculatorRow).id)))return false;
  try{const unique=[...new Map(([v.curve,...v.rows] as unknown as CalculatorRow[]).map(row=>[row.id,row])).values()];if(tableRowCounts(unique).ordinary>preparation.maxRows)return false;}catch{return false;}
  return sourceLength <= preparation.maxTotalSourceLength;
}
export function isFitSnapshot(v: unknown): v is FitSnapshot {
  return safely(() => isWireData(v) && snapshot(v));
}
export function isFitInput(v: unknown): v is FitInput {
  return safely(() => isWireData(v) && record(v) && identity(v) && (v.type === 'fit-request'
    ? keys(v, [...identityKeys, 'snapshot']) && snapshot(v.snapshot)
    : v.type === 'fit-cancel' && keys(v, identityKeys)));
}

const decodeBound = (v: FitWireBound): number => v === '-infinity' ? -Infinity : v === '+infinity' ? Infinity : v;
function wireRange(v: unknown): v is FitWireRange {
  return Array.isArray(v) && v.length === 2 && v.every(x => finite(x) || x === '-infinity' || x === '+infinity')
    && decodeBound(v[0]) <= decodeBound(v[1]);
}
function finiteRange(v: unknown): v is readonly [number, number] {
  return Array.isArray(v) && v.length === 2 && v.every(finite) && v[0] <= v[1];
}
function piece(v: unknown): v is FitWirePiece {
  if (!record(v) || !keys(v, ['interval', 'enclosure']) || !record(v.interval)
    || !keys(v.interval, ['xMin', 'xMax', 'xMinClosed', 'xMaxClosed']) || !record(v.enclosure)
    || !keys(v.enclosure, ['domain', 'range', 'slope'])) return false;
  const i = v.interval, e = v.enclosure;
  return finite(i.xMin) && finite(i.xMax) && i.xMin <= i.xMax
    && typeof i.xMinClosed === 'boolean' && typeof i.xMaxClosed === 'boolean'
    && (i.xMin < i.xMax || (i.xMinClosed && i.xMaxClosed))
    && ['valid', 'invalid', 'uncertain'].includes(e.domain as string) && wireRange(e.range) && wireRange(e.slope);
}
function coreDiagnostic(v: unknown): v is Diagnostic {
  return isCalculatorDiagnostic(v) && keys(v as unknown as Record<string, unknown>, ['code', 'message'], ['path', 'symbol', 'operator', 'reason'])
    && !['duplicate-row-id', 'invalid-definition', 'duplicate-definition', 'symbol-kind-conflict',
      'ambiguous-call-or-product', 'cyclic-dependency', 'dependency-error', 'document-budget'].includes(v.code);
}
const baseKeys = ['status', 'interval', 'accuracy', 'coverage', 'coverageComplete', 'probes', 'stats'];
function estimate(v: unknown, s: FitSnapshot): v is FitBoundsOutcome {
  if (!record(v) || !interval(v.interval) || !accuracy(v.accuracy)
    || !sameData(v.interval, s.interval) || !sameData(v.accuracy, s.accuracy)
    || typeof v.coverageComplete !== 'boolean' || !Array.isArray(v.coverage) || v.coverage.length < 1
    || v.coverage.length > s.limits.sampling.maxIntervals || !v.coverage.every(piece)
    || !Array.isArray(v.probes) || v.probes.length > s.limits.sampling.maxEvaluations || !record(v.stats)
    || !keys(v.stats, ['evaluations', 'enclosures', 'astChecks', 'records', 'depth', 'yields', 'elapsedMs'])
    || !['evaluations', 'enclosures', 'astChecks', 'records', 'depth', 'yields'].every(k => counter((v.stats as Record<string, unknown>)[k]))
    || !finite(v.stats.elapsedMs) || v.stats.elapsedMs < 0) return false;
  const stats = v.stats as unknown as EstimatedCurveBounds['stats'], cap = s.limits.sampling;
  if (stats.evaluations > cap.maxEvaluations || stats.enclosures > cap.maxIntervals || stats.records > cap.maxVertices
    || stats.depth > cap.maxDepth || stats.evaluations < v.probes.length || stats.records < v.coverage.length + v.probes.length
    // Один зарезервований запис може лишитися після перерваного subdivision.
    || stats.records > v.coverage.length + stats.evaluations + 1 || stats.astChecks < stats.enclosures - 1
    || stats.depth > Math.max(0, Math.floor((stats.enclosures - 1) / 2))) return false;
  const coverage = v.coverage as FitWirePiece[];
  if (stats.enclosures < coverage.length && !(stats.enclosures === 0 && coverage.length === 1
    && stats.evaluations === 0 && stats.astChecks === 0 && stats.records === 1 && stats.depth === 0
    && coverage[0].enclosure.domain === 'uncertain'
    && sameData(coverage[0].enclosure.range, ['-infinity', '+infinity'])
    && sameData(coverage[0].enclosure.slope, ['-infinity', '+infinity']))) return false;
  let cursor = s.interval.xMin, closed = false, complete = true, L = Infinity, U = -Infinity;
  for (const p of coverage) {
    const i = p.interval, e = p.enclosure;
    if (i.xMin !== cursor || i.xMinClosed === closed) return false;
    cursor = i.xMax; closed = i.xMaxClosed;
    if (e.domain !== 'invalid') {
      if (e.domain !== 'valid' || !finiteRange(e.range)) complete = false;
      else { L = Math.min(L, e.range[0]); U = Math.max(U, e.range[1]); }
    }
  }
  if (cursor !== s.interval.xMax || !closed || complete !== v.coverageComplete) return false;
  const probes: (readonly [number, number])[] = [];
  const xs = new Set<number>();
  let l = Infinity, u = -Infinity;
  for (const p of v.probes) {
    if (!Array.isArray(p) || p.length !== 2 || !p.every(finite) || xs.has(p[0])) return false;
    xs.add(p[0]); probes.push(p as [number, number]); l = Math.min(l, p[1]); u = Math.max(u, p[1]);
  }
  // Сортуємо копію, бо estimator зберігає порядок першого відвідування проб.
  probes.sort((a, b) => a[0] - b[0]);
  let index = 0;
  for (const [x, y] of probes) {
    while (index < coverage.length && (x > coverage[index].interval.xMax
      || (x === coverage[index].interval.xMax && !coverage[index].interval.xMaxClosed))) index++;
    const p = coverage[index];
    if (!p || x < p.interval.xMin || (x === p.interval.xMin && !p.interval.xMinClosed) || p.enclosure.domain === 'invalid') return false;
    // Inconsistent-bounds failure може зберігати суперечність як діагностику;
    // завершений estimated не може мати її навіть у локальній частині.
    if (v.status === 'estimated' && (!finiteRange(p.enclosure.range) || y < p.enclosure.range[0] || y > p.enclosure.range[1])) return false;
  }
  if (v.status === 'estimated') {
    if (!keys(v, [...baseKeys, 'bounds', 'sampleBounds', 'residuals', 'tolerance']) || !complete || !probes.length
      || !finiteRange(v.bounds) || !finiteRange(v.sampleBounds) || !Array.isArray(v.residuals) || v.residuals.length !== 2
      || !v.residuals.every(r => finite(r) && r >= 0) || !finite(v.tolerance)
      || !sameData(v.bounds, [L, U]) || !sameData(v.sampleBounds, [l, u]) || !(L <= l && u <= U)
      || !sameData(v.residuals, [l - L, U - u])
      || v.tolerance !== s.accuracy.absoluteTolerance + s.accuracy.relativeTolerance * (u - l)
      || !v.residuals.every(r => r <= (v.tolerance as number)) || stats.enclosures < coverage.length) return false;
    return coverage.every(p => p.enclosure.domain !== 'valid'
      || ((!p.interval.xMinClosed || xs.has(p.interval.xMin)) && (!p.interval.xMaxClosed || xs.has(p.interval.xMax))));
  }
  if (v.status === 'empty-domain') return keys(v, baseKeys) && complete && !probes.length
    && coverage.every(p => p.enclosure.domain === 'invalid') && stats.enclosures >= coverage.length;
  if (v.status === 'cancelled') return keys(v, baseKeys);
  if (!keys(v, [...baseKeys, 'reason'], ['diagnostic'])) return false;
  if (v.status === 'unresolved') {
    if (!['resolution', 'nonfinite-arithmetic', 'inconsistent-bounds', 'point-runtime'].includes(v.reason as string)) return false;
    return v.reason === 'point-runtime' ? coreDiagnostic(v.diagnostic) && !v.diagnostic.code.endsWith('-budget')
      : !Object.hasOwn(v, 'diagnostic');
  }
  if (v.status !== 'budget-exhausted' || !['evaluations', 'vertices', 'depth', 'time', 'intervals', 'point-budget'].includes(v.reason as string)) return false;
  if (v.reason === 'point-budget') return coreDiagnostic(v.diagnostic) && v.diagnostic.code.endsWith('-budget');
  return !Object.hasOwn(v, 'diagnostic') && (v.reason !== 'evaluations' || stats.evaluations === cap.maxEvaluations)
    && (v.reason !== 'intervals' || stats.enclosures === cap.maxIntervals) && (v.reason !== 'depth' || stats.depth === cap.maxDepth);
}
function outcome(v: unknown, s: FitSnapshot): v is FitOutcome {
  return JSON.stringify(v).length * 2 <= FIT_WIRE_LIMITS.maxOutcomeBytes && (record(v) && v.status === 'preparation-failed'
    ? keys(v, ['status', 'diagnostic']) && isCalculatorDiagnostic(v.diagnostic) : estimate(v, s));
}
export function isFitBoundsOutcome(v: unknown, s: FitSnapshot): v is FitBoundsOutcome {
  return safely(() => isWireData(v) && isFitSnapshot(s) && JSON.stringify(v).length * 2 <= FIT_WIRE_LIMITS.maxOutcomeBytes && estimate(v, s));
}
export function isFitResponse(v: unknown): v is FitResponse {
  return safely(() => isWireData(v) && record(v) && identity(v) && (v.type === 'fit-result'
    ? keys(v, [...identityKeys, 'snapshot', 'result'], ['singleton']) && snapshot(v.snapshot) && outcome(v.result, v.snapshot)
      && (!Object.hasOwn(v, 'singleton') || singleton(v.singleton, v.result as FitOutcome))
    : v.type === 'fit-cancelled' && keys(v, identityKeys)));
}
function singleton(v: unknown, result: FitOutcome): v is FitSingleton {
  if (!record(v) || result.status !== 'estimated' || !finite(v.value)
    || v.value < result.bounds[0] || v.value > result.bounds[1]
    || !result.probes.length || !result.probes.every(p => p[1] === v.value)) return false;
  if (v.basis === 'independent-of-x') return keys(v, ['basis', 'value']);
  return v.basis === 'singleton-domain' && keys(v, ['basis', 'x', 'value']) && finite(v.x)
    && result.probes.every(p => p[0] === v.x)
    && result.coverage.every(p => p.enclosure.domain === 'invalid'
      || (p.enclosure.domain === 'valid' && p.interval.xMin === v.x && p.interval.xMax === v.x
        && p.interval.xMinClosed && p.interval.xMaxClosed));
}
/** Обидва операнди вже пройшли wire/structural gate. Порядок полів неважливий;
 * Float64 identity (зокрема -0), порядок authoritative rows та всі limits важливі. */
function sameData(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!record(a) && !Array.isArray(a)) return false;
  if (!record(b) && !Array.isArray(b)) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const left = a as Record<string, unknown>, right = b as Record<string, unknown>;
  const names = Object.keys(left);
  return names.length === Object.keys(right).length && names.every(k => Object.hasOwn(right, k) && sameData(left[k], right[k]));
}
/** Структурна відповідність active request; актуальність store/intent — відповідальність майбутньої session. */
export function matchesFitRequest(v: unknown, request: FitRequest): v is FitResponse {
  return safely(() => isFitInput(request) && request.type === 'fit-request' && isFitResponse(v)
    && v.sessionId === request.sessionId && v.intentId === request.intentId && sameComputation(v, request)
    && (v.type === 'fit-cancelled' || sameData(v.snapshot, request.snapshot)));
}

/** Лише перетворення довіреного outcome c, без оцінювання/спрощення/підвищення status. */
export function encodeFitEstimate(value: EstimatedCurveBounds, s: FitSnapshot): FitBoundsOutcome {
  const bound = (n: number): FitWireBound => n === -Infinity ? '-infinity' : n === Infinity ? '+infinity' : n;
  const encoded: FitBoundsOutcome = { ...value, coverage: value.coverage.map(p => ({ interval: { ...p.interval },
    enclosure: { domain: p.enclosure.domain, range: [bound(p.enclosure.range[0]), bound(p.enclosure.range[1])],
      slope: [bound(p.enclosure.slope[0]), bound(p.enclosure.slope[1])] } })) };
  if (!isFitBoundsOutcome(encoded, s)) throw new RangeError('Outcome estimator не відповідає fit snapshot або wire-контракту.');
  return encoded;
}
/** Перевіряє wire outcome до відновлення внутрішніх Infinity; не створює singleton. */
export function decodeFitEstimate(value: unknown, s: FitSnapshot): EstimatedCurveBounds | undefined {
  if (!isFitBoundsOutcome(value, s)) return undefined;
  return { ...value, coverage: value.coverage.map(p => ({ interval: { ...p.interval }, enclosure: {
    domain: p.enclosure.domain, range: [decodeBound(p.enclosure.range[0]), decodeBound(p.enclosure.range[1])],
    slope: [decodeBound(p.enclosure.slope[0]), decodeBound(p.enclosure.slope[1])],
  } })) };
}
