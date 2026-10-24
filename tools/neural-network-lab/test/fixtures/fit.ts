import { DOCUMENT_LIMITS } from '../../src/calculator/limits.ts';
import { REAL_LIMITS } from '../../src/math/contract.ts';
import { SAMPLING_LIMITS } from '../../src/plot/sampling/contract.ts';
import type { FitCancel, FitRequest } from '../../src/workers/fit-protocol.ts';

export type Mutable<T> = { -readonly [K in keyof T]: Mutable<T[K]> };
export function fitRequest(source = '2x+1', id = 'fit-1'): Mutable<FitRequest> {
  return { type: 'fit-request', protocol: 1, purpose: 'fit', sessionId: 'fit-session', requestId: id, intentId: `intent-${id}`,
    documentEpoch: 1, mathRevision: 2, inputRevision: 3, viewportRevision: 4,
    snapshot: { curve: { id: 'curve', source }, rows: [],
      viewport: { xMin: -2, xMax: 2, yMin: -1, yMax: 1 }, extent: { width: 800, height: 600 },
      interval: { xMin: -2, xMax: 2 }, accuracy: { absoluteTolerance: 0.1, relativeTolerance: 0 },
      limits: { preparation: { ...REAL_LIMITS, ...DOCUMENT_LIMITS }, sampling: { ...SAMPLING_LIMITS } } } };
}
export function fitCancel({ snapshot: _, ...request }: FitRequest): Mutable<FitCancel> {
  return { ...request, type: 'fit-cancel' };
}
