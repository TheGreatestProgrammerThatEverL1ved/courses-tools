import {featureInputRows,resolveFeatureRows} from './feature-evaluate.ts';
import {createSamplingMeter} from '../plot/sampling/explicit.ts';
import { createCalculatorRuntime } from '../calculator/dependencies.ts';
import { estimateExplicitCurveBounds } from '../plot/sampling/bounds.ts';
import { curveSingletonEvidence } from '../plot/sampling/singleton.ts';
import { encodeFitEstimate } from './fit-protocol.ts';
import type { FitOutcome, FitSingleton, FitSnapshot } from './fit-protocol.ts';
import {readAnalysis} from '../math/analysis/memo.ts';

export interface FitEvaluation { readonly result: FitOutcome; readonly singleton?: FitSingleton }

/** Worker-owned API. Runtime is shared by preparation and c's point probes;
 * no prepared expression/cache survives its authoritative request. */
export function createFitEvaluator(injected?: ReturnType<typeof createCalculatorRuntime>) {
  const radians=injected??createCalculatorRuntime();let degrees:ReturnType<typeof createCalculatorRuntime>|undefined;
  return async (snapshot: FitSnapshot, cancelled: () => boolean): Promise<FitEvaluation | undefined> => {
    const runtime=injected??(snapshot.viewport.coordinates?.angle==='degrees'?(degrees??=createCalculatorRuntime('degrees')):radians);
    if(!injected)runtime.setMode({...(snapshot.complexMode?{complexMode:true as const}:{}),
      ...(snapshot.analysis||snapshot.analysisFailure?{analysis:readAnalysis(snapshot.analysis??[],snapshot.analysisFailure&&{
        code:'invalid-input',message:snapshot.analysisFailure.message,reason:snapshot.analysisFailure.reason??snapshot.analysisFailure.code,
      })}:{})});
    runtime.setViewportDimensions(snapshot.extent);
    const startTime = performance.now();
    const remaining = () => Math.floor(snapshot.limits.sampling.maxTimeMs - (performance.now() - startTime));
    // Yield before synchronous preparation so an already queued cancel can run.
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    if (cancelled()) return undefined;
    const left = remaining();
    if (left < 1) return { result: { status: 'preparation-failed', diagnostic: { code: 'time-budget', message: 'Вичерпано час fit до підготовки.' } } };
    const limits = snapshot.limits.preparation;
    const meter=createSamplingMeter(snapshot.limits.sampling);meter.start=startTime;
    const {baseRows,networkRows}=featureInputRows(snapshot.rows,snapshot.network);
    const resolved=baseRows.some(row=>row.featureBinding)?await resolveFeatureRows(runtime,baseRows,meter,cancelled,{...limits,maxTimeMs:Math.min(limits.maxTimeMs,left),maxDocumentTimeMs:Math.min(limits.maxDocumentTimeMs,left)},snapshot.network,networkRows):{rows:baseRows};
    if(!resolved||cancelled())return undefined;
    const prepared = runtime.prepareExplicitCurve(resolved.rows.find(r=>r.id===snapshot.curve.id)??snapshot.curve, resolved.rows, { ...limits,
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
