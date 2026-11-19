import {cursorDistance} from '../math/analysis/nearest.ts';
import type {PreparedParametricCurve,CalculatorDiagnostic} from '../calculator/dependencies.ts';
import type {FeatureInput} from '../math/analysis/curve.ts';
import type {CurveInspection,InspectionOutcome,InspectedPoint} from '../math/analysis/inspection.ts';
import {locateZeroes,locateExtrema} from '../math/analysis/features.ts';
import {parametricEvaluators,parametricDifference} from '../math/analysis/parametric.ts';
import {featureEvaluator} from '../math/analysis/curve.ts';
import type {SamplingMeter} from '../plot/sampling/explicit.ts';
export async function inspectParametric(prepared:PreparedParametricCurve,query:CurveInspection,meter:SamplingMeter,cancelled:()=>boolean,other?:FeatureInput):Promise<InspectionOutcome|undefined>{
 const remaining=()=>Math.max(1,Math.floor(meter.limits.maxTimeMs-(performance.now()-meter.start))),check=()=>{},pair=parametricEvaluators(prepared,check),interval=[Math.max(prepared.interval[0],query.interval?.[0]??-Infinity),Math.min(prepared.interval[1],query.interval?.[1]??Infinity)] as const;
 if(!(interval[0]<interval[1]))return {ok:false,diagnostic:{code:'domain-error',message:'Збережений інтервал параметра більше не належить кривій.',reason:'feature-branch-changed'}};
 if(query.mode==='trace'){
  if(query.cursor){
   const distance=cursorDistance(prepared,query.cursor,query.viewport,check),found=await locateExtrema(distance,interval,meter,{cancelled});if(cancelled()||found.status==='cancelled')return;
   const candidates=[interval[0],interval[1],...found.features.filter(p=>p.kind==='minimum').map(p=>p.coordinates[0])],scored:{t:number;distance:number}[]=[];
   let partial=found.status!=='complete';for(const t of candidates){if(cancelled())return;if(performance.now()-meter.start>=meter.limits.maxTimeMs||meter.evaluations>=meter.limits.maxEvaluations){partial=true;break;}meter.evaluations++;const value=distance.curve.evaluate(t,remaining());if(value.ok)scored.push({t,distance:value.value});}
   scored.sort((a,b)=>a.distance-b.distance||a.t-b.t);const best=scored[0];if(!best)return {ok:false,diagnostic:{code:'domain-error',message:'Не вдалося визначити точку кривої біля курсора.'}};
   if(meter.evaluations>=meter.limits.maxEvaluations)return {ok:false,diagnostic:{code:'operation-budget',message:'Вичерпано бюджет перевірки trace.'}};meter.evaluations++;const value=pair.evaluate(best.t,remaining());if(!value.ok)return value;
   return {ok:true,value:{query,parameterDomain:interval,status:partial?'partial':'complete',points:[{kind:'trace',parameter:best.t,coordinates:value.value}],diagnostics:found.diagnostics}};
  }

  if(!query.parameter)return {ok:false,diagnostic:{code:'invalid-type',message:'Для цієї кривої введіть значення t/θ; X не є її параметром.'}};
  if(query.x!<interval[0]||query.x!>interval[1])return {ok:false,diagnostic:{code:'domain-error',message:'Значення параметра поза межами кривої.'}};
  if(meter.evaluations>=meter.limits.maxEvaluations||meter.vertices>=meter.limits.maxVertices)return {ok:false,diagnostic:{code:'operation-budget',message:'Вичерпано бюджет trace.'}};meter.evaluations++;
  const value=pair.evaluate(query.x!,remaining());if(!value.ok)return value;if(cancelled())return;meter.vertices++;
  return {ok:true,value:{query,parameterDomain:interval,status:'complete',points:[{kind:'trace',parameter:query.x!,coordinates:value.value}],diagnostics:[]}};
 }
 const source=other?parametricDifference(prepared,other,check):pair.coordinates[1],found=query.mode==='extrema'?await locateExtrema(source,interval,meter,{cancelled}):await locateZeroes(source,interval,meter,{cancelled});if(cancelled()||found.status==='cancelled')return;
 const points:InspectedPoint[]=[],diagnostics:CalculatorDiagnostic[]=[...found.diagnostics];let partial=found.status!=='complete';
 const issue=(diagnostic:CalculatorDiagnostic)=>{partial=true;if(diagnostics.length<8&&!diagnostics.some(d=>d.code===diagnostic.code&&d.reason===diagnostic.reason))diagnostics.push(diagnostic);};
 for(const feature of found.features){
  if(cancelled())return;if(performance.now()-meter.start>=meter.limits.maxTimeMs||meter.evaluations>=meter.limits.maxEvaluations){issue({code:'operation-budget',message:'Вичерпано бюджет перевірки параметричних точок.'});break;}
  const t=feature.coordinates[0];meter.evaluations++;const original=pair.evaluate(t,remaining());if(!original.ok){issue(original.diagnostic);continue;}
  if(feature.kind==='root'){
   let reference=0;if(other){if(meter.evaluations>=meter.limits.maxEvaluations){issue({code:'operation-budget',message:'Вичерпано бюджет residual.'});break;}meter.evaluations++;const result=featureEvaluator(other,check).evaluate(original.value[0],remaining());if(!result.ok){issue(result.diagnostic);continue;}reference=result.value;}
   const residual=Math.abs(original.value[1]-reference);if(residual>1e-8){issue({code:'nonfinite-result',message:'Residual вихідних координат перевищує 1e−8.'});continue;}
   points.push({kind:other?'intersection':'root',coordinates:other?original.value:[original.value[0],0],parameter:t,bracket:feature.bracket,residual});
  }else if(feature.kind==='minimum'||feature.kind==='maximum')points.push({...feature,coordinates:original.value,parameter:t});
 }
 return {ok:true,value:{query,parameterDomain:interval,status:partial?'partial':'complete',points:points.sort((a,b)=>a.coordinates[0]-b.coordinates[0]),diagnostics}};
}
