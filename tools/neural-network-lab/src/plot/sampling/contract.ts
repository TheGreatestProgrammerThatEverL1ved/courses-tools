import { isCoordinates } from '../coordinates/settings.ts';
import { displayViewport } from '../coordinates/transform.ts';
import type { CoordinateSettings } from '../coordinates/settings.ts';
import type { Diagnostic, Result } from '../../math/contract.ts';

export interface PlotViewport {
  readonly xMin: number; readonly xMax: number;
  readonly yMin: number; readonly yMax: number;
  readonly width: number; readonly height: number;
  readonly coordinates?: CoordinateSettings;
}
export const SAMPLING_LIMITS = Object.freeze({
  maxEvaluations: 20_000, maxVertices: 8192, maxDepth: 24, maxTimeMs: 1500,
  maxIntervals: 2048, maxChunkEvaluations: 32, maxChunkMs: 8,
});
export type SamplingLimits = { readonly [K in keyof typeof SAMPLING_LIMITS]: number };
export type SamplingBudget = Partial<SamplingLimits>;
export const PLOT_LIMITS = Object.freeze({ maxCurves: 8, maxGeometryBytes: 2_000_000, maxDimension: 16_384 });
export const SAMPLING_POLICY = Object.freeze({ tolerancePx: 0.5, maxSpanPx: 32 });
export type Point = readonly [number, number];
export type GapReason = 'domain' | 'offscreen' | 'unresolved' | 'depth' | 'evaluations' | 'vertices' | 'time' | 'intervals' | 'message' | 'cancelled';
export interface SamplingGap { readonly xMin: number; readonly xMax: number; readonly reason: GapReason }
export interface SampledMarker {readonly elementIndex?:number;readonly elementPosition?:number;readonly key:string;readonly coordinates:Point;readonly closed:boolean}
export interface SampledCurve {
  readonly statistic?:'histogram'|'dotplot'|'boxplot';
  readonly markers?:readonly SampledMarker[];
  readonly topology?: 'path' | 'region' | 'points';
  readonly elementPositions?:readonly number[];
  readonly elementIndices?:readonly number[];
  readonly connectionPairs?:readonly (readonly [string,string])[];
  readonly elementKeys?:readonly string[];
  readonly branchKeys?:readonly string[];
  readonly connectionSegments?:readonly (readonly Point[])[];
  readonly boundary?: 'strict' | 'inclusive';
  readonly boundarySegments?: readonly (readonly Point[])[];
  readonly boundaryKinds?: readonly ('strict'|'inclusive')[];
  readonly status: 'sampled' | 'unresolved' | 'budget-exhausted' | 'cancelled';
  readonly segments: readonly (readonly Point[])[];
  readonly gaps: readonly SamplingGap[];
  readonly diagnostics: readonly Diagnostic[];
  readonly stats: Readonly<{ evaluations: number; vertices: number; depth: number; yields: number; elapsedMs: number }>;
  readonly tolerancePx: number;
}
export interface SamplingControl { readonly cancelled?: () => boolean }
export type SamplingRange = readonly [number, number];
/** Y-незалежні widened Float64 bounds; не сертифікована interval arithmetic.
 * Нескінченна межа означає невідому оцінку, а не доказ необмеженості. */
export interface RawCurveEnclosure {
  readonly domain: 'valid' | 'invalid' | 'uncertain';
  readonly range: SamplingRange;
  /** Bounds on all secant slopes, including continuous corners such as ReLU.
   * Unknown/unbounded slopes must use [-Infinity, Infinity]. */
  readonly slope: SamplingRange;
}
export interface CurveEnclosure extends Omit<RawCurveEnclosure, 'domain'> {
  readonly domain: RawCurveEnclosure['domain'] | 'outside';
}
/** Відкрита межа зберігає саму координату, без заміни на epsilon. */
export interface DomainInterval {
  readonly xMin: number; readonly xMax: number;
  readonly xMinClosed: boolean; readonly xMaxClosed: boolean;
}
export interface DomainPiece {
  readonly interval: DomainInterval;
  readonly enclosure: RawCurveEnclosure;
}
export interface DomainAnalysis {
  enclose(interval: DomainInterval): RawCurveEnclosure;
  /** Повне покриття замкненого [xMin,xMax], включно з invalid/uncertain
   * частинами. Лише підтримані raw-AST межі; не загальний domain solver. */
  partition(xMin: number, xMax: number): readonly DomainPiece[];
}
/** Межа довіреного numerical kernel. Source ніколи не стає callback.
 * Використовується wrapper E2.7a та ізольованим test-only tan fixture.
 */
export interface NumericalCurve {
  evaluate(x: number, remainingMs: number): Result<number>;
  enclose(xMin: number, xMax: number): CurveEnclosure;
}
export function isViewport(value: unknown): value is PlotViewport {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as PlotViewport;
  if (Object.keys(value).some(k=>!['height','width','xMax','xMin','yMax','yMin','coordinates'].includes(k))) return false;
  if (v.coordinates !== undefined) {
    if (!isCoordinates(v.coordinates)) return false;
    return isViewport(displayViewport(v));
  }
  return [v.xMin, v.xMax, v.yMin, v.yMax, v.width, v.height].every(Number.isFinite)
    && v.xMin < v.xMax && v.yMin < v.yMax
    && Number.isFinite(v.xMax - v.xMin) && Number.isFinite(v.yMax - v.yMin)
    && Number.isFinite(v.width / (v.xMax - v.xMin)) && Number.isFinite(v.height / (v.yMax - v.yMin))
    && Number.isSafeInteger(v.width) && Number.isSafeInteger(v.height)
    && v.width > 0 && v.height > 0 && v.width <= PLOT_LIMITS.maxDimension && v.height <= PLOT_LIMITS.maxDimension;
}
export function samplingLimits(budget: SamplingBudget = {}): SamplingLimits {
  if (!budget || typeof budget !== 'object' || Array.isArray(budget)) throw new RangeError('Некоректний бюджет sampler.');
  const limits: { -readonly [K in keyof SamplingLimits]: number } = { ...SAMPLING_LIMITS };
  for (const name of Object.keys(budget)) {
    const key = name as keyof SamplingLimits;
    const descriptor = Object.getOwnPropertyDescriptor(budget, key)!;
    if (!Object.hasOwn(limits, key) || !('value' in descriptor) || !Number.isSafeInteger(descriptor.value)
      || descriptor.value < 1 || descriptor.value > SAMPLING_LIMITS[key]) throw new RangeError('Некоректний ліміт sampler.');
    limits[key] = descriptor.value;
  }
  return limits;
}
