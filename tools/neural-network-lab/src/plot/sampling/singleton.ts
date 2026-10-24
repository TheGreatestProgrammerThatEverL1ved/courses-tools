import type { PreparedExplicitCurve } from '../../calculator/dependencies.ts';
import type { EstimatedCurveBounds } from './bounds.ts';

export type CurveSingletonEvidence = Readonly<{ basis: 'independent-of-x'; value: number }>
  | Readonly<{ basis: 'singleton-domain'; x: number; value: number }>;

/** Only trusted preparation + completed estimator output, never raw wire data.
 * No simplification/solver: all authored raw arguments participate in symbols.
 * Equal probes, small span and rounded-zero slope do not establish singleton. */
export function curveSingletonEvidence(prepared: PreparedExplicitCurve, estimate: EstimatedCurveBounds): CurveSingletonEvidence | undefined {
  if (estimate.status !== 'estimated') return undefined;
  const first = estimate.probes[0];
  if (!prepared.symbols.includes('x')) return { basis: 'independent-of-x', value: first[1] };
  if (estimate.coverage.every(p => p.enclosure.domain === 'invalid'
    || (p.enclosure.domain === 'valid' && p.interval.xMin === first[0] && p.interval.xMax === first[0]
      && p.interval.xMinClosed && p.interval.xMaxClosed))) {
    return { basis: 'singleton-domain', x: first[0], value: first[1] };
  }
  return undefined;
}
