import { displayViewport, worldViewport, axisForward, coordinateSettings } from './coordinates/transform.ts';
import type { Viewport } from '../state/index.ts';
import type { EstimatedCurveBounds } from './sampling/bounds.ts';
import { isViewport } from './sampling/contract.ts';

/** singleton asserts that ALL defined values on I equal value (a constant or
 * a proven degenerate domain). Equal probes / a small outer span are no proof.
 * The caller supplies that evidence; this helper does no symbolic analysis. */
export type CurveFitShape = { readonly kind: 'range' }
  | { readonly kind: 'singleton'; readonly value: number };
export type CurveFitViewportResult =
  | { readonly status: 'candidate' | 'no-op'; readonly viewport: Viewport }
  | { readonly status: 'not-estimated'; readonly outcome: Exclude<EstimatedCurveBounds['status'], 'estimated'> }
  | { readonly status: 'numeric-failure'; readonly reason:
    'invalid-viewport' | 'invalid-estimate' | 'invalid-singleton' | 'degenerate-range' | 'unrepresentable' };

/** Pure completed estimate -> Y-only candidate. No mutation, evaluation or wire
 * validation. Full numerical contract / error derivation: CURVE_FIT_CONTRACT.md.
 * A no-op returns the original object, retaining its exact Float64 bounds. */
export function fitCurveViewport(viewport: Viewport, estimate: EstimatedCurveBounds,
  extent: Readonly<{ width: number; height: number }>, shape: CurveFitShape): CurveFitViewportResult {
  if (estimate.status !== 'estimated') return { status: 'not-estimated', outcome: estimate.status };
  const failure = (reason: Extract<CurveFitViewportResult, { status: 'numeric-failure' }>['reason']): CurveFitViewportResult =>
    ({ status: 'numeric-failure', reason });
  const validViewport = (v: Viewport) => isViewport({ ...v, width: extent.width, height: extent.height });
  if (!validViewport(viewport)) return failure('invalid-viewport');

  const settings=coordinateSettings(viewport);
  if(viewport.coordinates){
    if(settings.y.scale==='log' && (!estimate.bounds || estimate.bounds[0]<=0))return failure('invalid-estimate');
    const mapped={...estimate,bounds:[axisForward(estimate.bounds[0],settings.y.scale),axisForward(estimate.bounds[1],settings.y.scale)] as const,interval:{xMin:displayViewport(viewport).xMin,xMax:displayViewport(viewport).xMax}};
    const next=fitCurveViewport(displayViewport(viewport),mapped,extent,shape.kind==='singleton'?{kind:'singleton',value:axisForward(shape.value,settings.y.scale)}:shape);
    if(next.status==='candidate'||next.status==='no-op'){
      try{return {...next,viewport:next.status==='no-op'?viewport:worldViewport(next.viewport,viewport)};}catch{return failure('unrepresentable');}
    }
    return next;
  }
  const bounds = estimate.bounds;
  if (!Array.isArray(bounds) || bounds.length !== 2 || !bounds.every(Number.isFinite)) return failure('invalid-estimate');
  const [L, U] = bounds;
  if (!estimate.coverageComplete || L > U
    || !Object.is(estimate.interval.xMin, viewport.xMin) || !Object.is(estimate.interval.xMax, viewport.xMax)) {
    return failure('invalid-estimate');
  }
  let lower = L, upper = U, base = U - L, fraction = 0.05;
  if (shape.kind === 'singleton') {
    const k = shape.value;
    if (!Number.isFinite(k) || k < L || k > U) return failure('invalid-singleton');
    lower = upper = k; base = 1; fraction = 0.55;
  } else if (base === 0) return failure('degenerate-range');
  if (!Number.isFinite(base) || base <= 0) return failure('unrepresentable');
  // Divide by exact 20 rather than multiply by rounded 0.05; never form a
  // midpoint, sum large coordinates, or multiply the full span by 1.1.
  const padding = shape.kind === 'singleton' ? 0.55 : base / 20;
  if (!(padding > 0)) return failure('unrepresentable');
  const candidate = { xMin: viewport.xMin, xMax: viewport.xMax, yMin: lower - padding, yMax: upper + padding };
  // Six rounding stages per side (span, padding, endpoint, gap, division,
  // comparison) fit in 6u*M + 8η, u=EPSILON/2, η=MIN_VALUE. The separate
  // cap controls geometry even when large coordinates dominate roundoff.
  const magnitude = Math.max(base, Math.abs(lower), Math.abs(upper));
  const tolerance = Math.min(Math.sqrt(Number.EPSILON) / 4,
    ((3 * Number.EPSILON) * magnitude + 8 * Number.MIN_VALUE) / base);
  const fits = (v: Viewport) => validViewport(v) && v.yMin < L && U < v.yMax
    && Math.abs((lower - v.yMin) / base - fraction) <= tolerance
    && Math.abs((v.yMax - upper) / base - fraction) <= tolerance;
  if (!fits(candidate)) return failure('unrepresentable');
  return fits(viewport) ? { status: 'no-op', viewport } : { status: 'candidate', viewport: candidate };
}
