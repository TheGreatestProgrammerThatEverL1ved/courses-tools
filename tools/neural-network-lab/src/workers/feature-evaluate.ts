import {inspectGenerated} from './generated-inspection.ts';
import {inspectParametric} from './parametric-inspection.ts';
import {inspectParametricPair,inspectImplicitPair} from './paired-inspection.ts';
import {inspectImplicit} from './implicit-inspection.ts';
import {inspectFamily} from './family-inspection.ts';
import type {PreparedParametricCurve,PreparedCurveFamily,PreparedSpatialCurve,PreparedGeneratedCurve} from '../calculator/dependencies.ts';
import {networkCurve} from '../network/compute.ts';
import type {NetworkRequest} from '../network/compute.ts';
import {bindingExists} from '../network/bindings.ts';
import {featureEvaluator} from '../math/analysis/curve.ts';
import type {FeatureInput} from '../math/analysis/curve.ts';
import type {CalculatorResult} from '../calculator/dependencies.ts';
import {REAL_LIMITS} from '../math/contract.ts';
import {DOCUMENT_LIMITS} from '../calculator/limits.ts';
import {createCalculatorRuntime} from '../calculator/dependencies.ts';
import type {CalculatorRow,CalculatorDiagnostic} from '../calculator/dependencies.ts';
import {locateZeroes,locateExtrema} from '../math/analysis/features.ts';
import {featurePointSource,featureSymbol,sameFeatureBranches} from '../math/analysis/feature-binding.ts';
import type {CurveInspection,InspectionOutcome,InspectedPoint,ResolvedFeatureRows} from '../math/analysis/inspection.ts';
import type {DocumentBudget} from '../calculator/limits.ts';
import type {SamplingMeter} from '../plot/sampling/explicit.ts';
type ImplicitSource=PreparedSpatialCurve & {readonly kind:'implicit-curve'};
const isParametric=(value:FeatureInput|PreparedParametricCurve|PreparedCurveFamily|ImplicitSource|PreparedGeneratedCurve):value is PreparedParametricCurve=>value.kind==='parametric-curve'||value.kind==='polar-curve';
export async function inspectCurve(runtime:ReturnType<typeof createCalculatorRuntime>,rows:readonly CalculatorRow[],query:CurveInspection,meter:SamplingMeter,cancelled:()=>boolean,budget:DocumentBudget={},network?:NetworkRequest):Promise<InspectionOutcome|undefined>{
 await new Promise<void>(resolve=>setTimeout(resolve,0));if(cancelled())return;
 const failure=(message:string):InspectionOutcome=>({ok:false,diagnostic:{code:'dependency-error',message}}),row=rows.find(r=>r.id===query.sourceId);
 if(!row)return failure('missing-source: джерело кривої видалено.');
 const remaining=()=>Math.max(1,Math.floor(meter.limits.maxTimeMs-(performance.now()-meter.start))),boundIds=new Set(network?.bindings.map(entry=>entry.rowId)),ordinary=rows.filter(row=>!boundIds.has(row.id));
 const prepare=(input:CalculatorRow):CalculatorResult<FeatureInput|PreparedParametricCurve|PreparedCurveFamily|ImplicitSource|PreparedGeneratedCurve>=>{
  const binding=network?.bindings.find(entry=>entry.rowId===input.id)?.binding;
  if(binding){if(!network?.model||!bindingExists(network.model,binding))return {ok:false,diagnostic:{code:'dependency-error',message:'missing-source: джерело мережевої кривої видалено.'}};
   return {ok:true,value:{kind:'numerical-feature-curve',source:input.source,limits:{...REAL_LIMITS,maxTimeMs:Math.min(budget.maxTimeMs??REAL_LIMITS.maxTimeMs,remaining())},curve:networkCurve(network.model,binding)}};
  }
  const prepared=runtime.preparePlot(input,ordinary,{...budget,maxTimeMs:Math.min(budget.maxTimeMs??REAL_LIMITS.maxTimeMs,remaining()),maxDocumentTimeMs:Math.min(budget.maxDocumentTimeMs??DOCUMENT_LIMITS.maxDocumentTimeMs,remaining())});
  if(!prepared.ok)return prepared;if(prepared.value.kind==='explicit-curve'||prepared.value.kind==='parametric-curve'||prepared.value.kind==='polar-curve'||prepared.value.kind==='curve-family'||prepared.value.kind==='implicit-curve'||prepared.value.kind==='generated-curve')return {ok:true,value:prepared.value as FeatureInput|PreparedParametricCurve|PreparedCurveFamily|ImplicitSource|PreparedGeneratedCurve};
  return {ok:false,diagnostic:{code:'invalid-type',message:'Цей тип кривої ще потребує власного числового контексту дослідження.'}};
 };
 if(performance.now()-meter.start>=meter.limits.maxTimeMs)return {ok:false,diagnostic:{code:'time-budget',message:'Вичерпано час дослідження кривої.'}};
 const prepared=prepare(row);if(!prepared.ok)return prepared;
 const second=query.mode==='intersections'?rows.find(r=>r.id===query.otherId):undefined;if(query.mode==='intersections'&&!second)return failure('missing-source: другу криву видалено.');
 const secondPrepared=second?prepare(second):undefined;if(secondPrepared&&!secondPrepared.ok)return secondPrepared;
 const otherPrepared=secondPrepared?.ok?secondPrepared.value:undefined;
 if(prepared.value.kind==='generated-curve'){
  return inspectGenerated(prepared.value,query,meter,cancelled,otherPrepared);
 }
 if(otherPrepared?.kind==='generated-curve'){
  return inspectGenerated(otherPrepared,query,meter,cancelled,prepared.value,1);
 }
 if(query.secondInterval&&!(isParametric(prepared.value)&&otherPrepared&&isParametric(otherPrepared)))return {ok:false,diagnostic:{code:'invalid-type',message:'Змінився простір двопараметричного перетину.'}};
 if(prepared.value.kind==='curve-family'||otherPrepared?.kind==='curve-family')return inspectFamily(prepared.value,otherPrepared,query,meter,cancelled);
 if(prepared.value.kind==='implicit-curve'){
  if(otherPrepared?.kind==='implicit-curve')return inspectImplicitPair(prepared.value,otherPrepared,query,meter,cancelled);
  return inspectImplicit(prepared.value,query,meter,cancelled,otherPrepared);
 }
 if(otherPrepared?.kind==='implicit-curve'){
  return inspectImplicit(otherPrepared,query,meter,cancelled,prepared.value);
 }
 if(query.spatial)return {ok:false,diagnostic:{code:'invalid-type',message:'Джерело більше не є неявною кривою.',reason:'feature-space-changed'}};
 if(query.branches)return {ok:false,diagnostic:{code:'invalid-type',message:'Джерело більше не є сімейством кривих.',reason:'feature-space-changed'}};
 if(isParametric(prepared.value)){
  const other=otherPrepared;if(other&&isParametric(other))return inspectParametricPair(prepared.value,other,query,meter,cancelled);
  return inspectParametric(prepared.value,query,meter,cancelled,other);
 }
 if(otherPrepared&&isParametric(otherPrepared))return inspectParametric(otherPrepared,query,meter,cancelled,prepared.value);
 if(query.parameter)return {ok:false,diagnostic:{code:'invalid-type',message:'Джерело більше не є параметричною кривою.',reason:'feature-space-changed'}};
 if(query.mode==='trace'){
  if(meter.evaluations>=meter.limits.maxEvaluations)return {ok:false,diagnostic:{code:'operation-budget',message:'Вичерпано бюджет trace.'}};meter.evaluations++;
  const value=featureEvaluator(prepared.value,()=>{}).evaluate(query.x!,remaining());
  if(!value.ok)return value;return {ok:true,value:{query,status:'complete',points:[{kind:'trace',coordinates:[query.x!,value.value]}],diagnostics:[]}};
 }
 let points:readonly InspectedPoint[],status:'complete'|'partial',diagnostics:readonly CalculatorDiagnostic[];
 if(query.mode==='extrema'){
  const found=await locateExtrema(prepared.value,[query.viewport.xMin,query.viewport.xMax],meter,{cancelled});if(cancelled()||found.status==='cancelled')return;
  ({features:points,status,diagnostics}=found as typeof found & {status:'complete'|'partial'});
 }else{
  const other=otherPrepared;
  if(other&&isParametric(other))return {ok:false,diagnostic:{code:'invalid-type',message:'Неузгоджений контекст параметричного перетину.'}};
  const found=await locateZeroes(prepared.value,[query.viewport.xMin,query.viewport.xMax],meter,{cancelled},other);if(cancelled()||found.status==='cancelled')return;
  ({features:points,status,diagnostics}=found as typeof found & {status:'complete'|'partial'});
 }
 return {ok:true,value:{query,status,points,diagnostics}};
}
export function featureInputRows(rows:readonly CalculatorRow[],network?:NetworkRequest){
 if(!network?.bindings.length)return {baseRows:rows,networkRows:[]};
 const linkedIds=new Set(network.bindings.map(entry=>entry.rowId));
 return {baseRows:rows.filter(row=>!linkedIds.has(row.id)),networkRows:rows.filter(row=>linkedIds.has(row.id))};
}
export const featureStyleCarriers=(networkRows:readonly CalculatorRow[])=>networkRows.flatMap(row=>row.presentation?
 [{id:row.id,source:'0',presentation:row.presentation,...(row.preStatistics?{preStatistics:true as const}:{}),...(row.shuffleOrders?{shuffleOrders:row.shuffleOrders}:{})}]:[]);
/** All provisional points exist only for source dependency analysis. No such
 * placeholder can reach evaluation, geometry or dependents in a publication. */
export async function resolveFeatureRows(runtime:ReturnType<typeof createCalculatorRuntime>,input:readonly CalculatorRow[],meter:SamplingMeter,cancelled:()=>boolean,budget:DocumentBudget={},network?:NetworkRequest,networkRows:readonly CalculatorRow[]=[],probeRuntime=runtime):Promise<ResolvedFeatureRows|undefined>{
 const bound=input.filter(r=>r.featureBinding);if(!bound.length)return {rows:input,failures:new Map()};
 const failures=new Map<string,CalculatorDiagnostic>(),effective=new Map(input.map(r=>[r.id,{...r,featureBinding:undefined}])),ids=new Set(bound.map(r=>r.id));
 const placeholders=input.map(r=>r.featureBinding?{...r,featureBinding:undefined,source:featurePointSource(r.featureBinding.symbol,[0,0])}:r);
 let poisonIndex=0;while(input.some(row=>row.source.includes('nnlabFeaturePoison'+poisonIndex)))poisonIndex++;
 const poisonName='q_nnlabFeaturePoison'+poisonIndex,poisonSource='q_{nnlabFeaturePoison'+poisonIndex+'}',poisonRows=input.map(row=>row.featureBinding?{...row,featureBinding:undefined,source:featureSymbol(row.featureBinding.symbol)+'='+poisonSource}:row),independent=new Map<string,boolean>();
 const graph=probeRuntime.evaluate(placeholders,{...budget,maxDocumentTimeMs:Math.max(1,Math.min(budget.maxDocumentTimeMs??DOCUMENT_LIMITS.maxDocumentTimeMs,Math.floor(meter.limits.maxTimeMs-(performance.now()-meter.start))))}),deps=new Map(graph.ok?graph.value.rows.map(r=>[r.id,r.dependencies]):[]),visiting=new Set<string>(),done=new Set<string>();
 const refuse=(id:string,d:CalculatorDiagnostic)=>{failures.set(id,d);const row=input.find(r=>r.id===id)!;effective.set(id,{...row,featureBinding:undefined,source:featurePointSource(row.featureBinding!.symbol,[0,0]).replace('(0,0)','1/0')});};
 const visit=async(id:string):Promise<void>=>{
  if(cancelled())return;if(done.has(id))return;
  if(performance.now()-meter.start>=meter.limits.maxTimeMs||meter.evaluations>=meter.limits.maxEvaluations||meter.vertices>=meter.limits.maxVertices){refuse(id,{code:'operation-budget',message:'Вичерпано спільний бюджет живих характерних точок.'});done.add(id);return;}
  const row=input.find(r=>r.id===id)!,binding=row.featureBinding!;
  if(visiting.has(id)){refuse(id,{code:'cyclic-dependency',message:'Цикл живих характерних точок.',rowIds:[id]});return;}
  visiting.add(id);const needed=new Set<string>();
  for(const root of binding.sources){
   const sourceNeeded=new Set<string>(),pending=[root],seen=new Set<string>();
   while(pending.length){const source=pending.pop()!;if(seen.has(source))continue;seen.add(source);if(ids.has(source))sourceNeeded.add(source);pending.push(...deps.get(source)??[]);}
   // Source dependencies are intentionally conservative for contextual For.
   // A successful preparation with every live value replaced by an undefined,
   // collision-free symbol proves those live definitions were overridden. An
   // active reference keeps the poison symbol and cannot pass preparation.
   if(sourceNeeded.size){
    if(!independent.has(root)){
     const source=input.find(row=>row.id===root),remaining=Math.max(1,Math.floor(meter.limits.maxTimeMs-(performance.now()-meter.start))),prepared=source?probeRuntime.preparePlot(source,poisonRows,{...budget,maxTimeMs:Math.min(budget.maxTimeMs??REAL_LIMITS.maxTimeMs,remaining),maxDocumentTimeMs:Math.min(budget.maxDocumentTimeMs??DOCUMENT_LIMITS.maxDocumentTimeMs,remaining)}):undefined;
     independent.set(root,!!prepared?.ok&&'symbols'in prepared.value&&!prepared.value.symbols.includes(poisonName));
    }
    if(!independent.get(root))for(const dependency of sourceNeeded)needed.add(dependency);
   }
  }
  for(const dependency of needed)await visit(dependency);
  if(!failures.has(id)){
   if([...needed].some(other=>failures.has(other)))refuse(id,{code:'dependency-error',message:'Жива точка залежить від недоступного джерела.',rowIds:[...needed].filter(other=>failures.has(other))});
   else{
    const viewport={xMin:binding.kind==='trace'?-1:binding.interval[0],xMax:binding.kind==='trace'?1:binding.interval[1],yMin:binding.spatial?.[0]??-1,yMax:binding.spatial?.[1]??1,width:400,height:400},
     query:CurveInspection={sourceId:binding.sources[0],...(binding.spatial?{spatial:binding.spatial}:{}),...(binding.branches?{branches:binding.branches}:{}),...(binding.kind==='intersection'?{otherId:binding.sources[1]}:{}),...(binding.secondInterval?{secondInterval:binding.secondInterval}:{}),...(binding.parameter?{parameter:true as const,...(binding.kind!=='trace'?{interval:binding.interval}:{})}:{}),mode:binding.kind==='trace'?'trace':binding.kind==='root'?'roots':binding.kind==='intersection'?'intersections':'extrema',viewport,...(binding.kind==='trace'?{x:binding.x}:{})};
    const result=await inspectCurve(runtime,[...effective.values(),...networkRows],query,meter,cancelled,budget,network);if(!result)return;
    if(!result.ok)refuse(id,result.diagnostic);
    else{
     const points=result.value.points.filter(p=>p.kind===binding.kind&&sameFeatureBranches(p.branches,binding.branches)).sort((a,b)=>binding.parameter?(a.parameter??0)-(b.parameter??0)||(a.otherParameter??0)-(b.otherParameter??0):binding.spatial&&binding.kind==='trace'?a.coordinates[1]-b.coordinates[1]:a.coordinates[0]-b.coordinates[0]),point=points[binding.kind==='trace'&&!binding.spatial?0:binding.ordinal??0];
     if(!!result.value.secondParameterDomain!==!!binding.secondInterval||!!result.value.spatialDomain!==!!binding.spatial||!!result.value.parameterDomain!==!!binding.parameter||result.value.status!=='complete'||!point||(binding.kind!=='trace'||binding.spatial)&&points.length!==binding.expectedCount)refuse(id,{code:'domain-error',message:'Жива точка недоступна: змінилися кількість гілок або повнота дослідження.',reason:'feature-branch-changed'});
     else effective.set(id,{...row,featureBinding:undefined,source:featurePointSource(binding.symbol,point.coordinates)});
    }
   }
  }
  visiting.delete(id);done.add(id);
 };
 for(const row of bound){await visit(row.id);if(cancelled())return;}
 return {rows:input.map(row=>effective.get(row.id)!),failures};
}
