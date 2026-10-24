import { createCalculatorRuntime } from '../calculator/dependencies.ts';
import { estimateExplicitCurveBounds } from '../plot/sampling/bounds.ts';
import { curveSingletonEvidence } from '../plot/sampling/singleton.ts';
import { encodeFitEstimate } from './fit-protocol.ts';
import type { FitOutcome, FitSingleton, FitSnapshot } from './fit-protocol.ts';

export interface FitEvaluation { readonly result: FitOutcome; readonly singleton?: FitSingleton }

/** Worker-owned API. Runtime is shared by preparation and c's point probes;
 * no prepared expression/cache survives its authoritative request. */
export function createFitEvaluator(runtime = createCalculatorRuntime()) {
  return async (snapshot: FitSnapshot, cancelled: () => boolean): Promise<FitEvaluation | undefined> => {
    const startTime = performance.now();
    const remaining = () => Math.floor(snapshot.limits.sampling.maxTimeMs - (performance.now() - startTime));
    // Yield before synchronous preparation so an already queued cancel can run.
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    if (cancelled()) return undefined;
    const left = remaining();
    if (left < 1) return { result: { status: 'preparation-failed', diagnostic: { code: 'time-budget', message: 'Вичерпано час fit до підготовки.' } } };
    const limits = snapshot.limits.preparation;
    const prepared = runtime.prepareExplicitCurve(snapshot.curve, snapshot.rows, { ...limits,
      maxTimeMs: Math.min(limits.maxTimeMs, left), maxDocumentTimeMs: Math.min(limits.maxDocumentTimeMs, left) });
    if (!prepared.ok) return { result: { status: 'preparation-failed', diagnostic: prepared.diagnostic } };
    const estimate = await estimateExplicitCurveBounds(prepared.value, snapshot.interval, snapshot.accuracy,
      snapshot.limits.sampling, { cancelled }, { startTime, runtime });
    if (cancelled()) return undefined;
    const result = encodeFitEstimate(estimate, snapshot);
    const singleton = curveSingletonEvidence(prepared.value, estimate);
    return { result, ...(singleton ? { singleton } : {}) };
  };
}
