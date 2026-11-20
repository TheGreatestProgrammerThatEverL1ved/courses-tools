import {createCalculatorRuntime} from '../calculator/dependencies.ts';
import {recordAnalysis} from '../math/analysis/memo.ts';
import {createSamplingMeter} from '../plot/sampling/explicit.ts';
import {featureInputRows,featureStyleCarriers,resolveFeatureRows} from './feature-evaluate.ts';
import type {AnalysisResult,AnalysisSnapshot} from './analysis-protocol.ts';

/** The recorder sees only this request's effective recipe inputs. The graph
 * and counterfactual cycle probes must never publish provisional coordinates. */
export async function evaluateAnalysis({rows,viewport,network,complexMode}:AnalysisSnapshot):Promise<Pick<AnalysisResult,'entries'|'diagnostic'>>{
  const {width,height}=viewport,angle=viewport.coordinates?.angle;
  const recorder=recordAnalysis(),runtime=createCalculatorRuntime(angle,{width,height},{analysis:recorder.access,complexMode,collectAnalysis:true});
  const {baseRows,networkRows}=featureInputRows(rows,network);
  const resolved=baseRows.some(row=>row.featureBinding)
    ? await resolveFeatureRows(runtime,baseRows,createSamplingMeter(),()=>false,{},network,networkRows,
      createCalculatorRuntime(angle,{width,height},{complexMode,analysis:(_node,run)=>run()}))
    : {rows:baseRows};
  if(!resolved)throw new Error('Незавершене визначення живих характерних точок.');
  const result=runtime.evaluate([...resolved.rows,...featureStyleCarriers(networkRows)]);
  return result.ok?{entries:recorder.entries()}:{entries:[],diagnostic:result.diagnostic};
}
