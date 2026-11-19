import type {PreparedCurveFamily,PreparedParametricCurve,PreparedSpatialCurve,CalculatorDiagnostic} from '../calculator/dependencies.ts';
import {inspectParametric} from './parametric-inspection.ts';
import {inspectImplicit} from './implicit-inspection.ts';
import {parametricEvaluators} from '../math/analysis/parametric.ts';
import {createRealRuntime} from '../math/runtime.ts';
import type {RuntimeTrace} from '../math/runtime.ts';
import {MathFailure} from '../math/contract.ts';
import type {GeometryValue} from '../math/geometry.ts';
import type {RealAst} from '../math/contract.ts';
import {createDomainAnalysis} from '../plot/sampling/domain.ts';
import type {RawCurveEnclosure} from '../plot/sampling/contract.ts';
import type {SamplingMeter} from '../plot/sampling/explicit.ts';
import type {FeatureInput,FeatureCurve} from '../math/analysis/curve.ts';
import {locateZeroes,locateExtrema} from '../math/analysis/features.ts';
import type {CurveInspection,InspectionOutcome,InspectedPoint} from '../math/analysis/inspection.ts';

const unknown:RawCurveEnclosure={domain:'uncertain',range:[-Infinity,Infinity],slope:[-Infinity,Infinity]};
const absent:RawCurveEnclosure={domain:'invalid',range:[-Infinity,Infinity],slope:[-Infinity,Infinity]};
interface Branches {keys:readonly string[];values:readonly number[];origins:readonly RealAst[]}
/** Runtime keys, not current list ordinals, identify a member. A trace's
 * control/shape guards certify its membership and projected raw operations.
 * Unproved cells remain partial; rendered polyline vertices are never used. */
export async function inspectFamily(first:PreparedCurveFamily|FeatureInput|PreparedParametricCurve|PreparedSpatialCurve,second:PreparedCurveFamily|FeatureInput|PreparedParametricCurve|PreparedSpatialCurve|undefined,query:CurveInspection,meter:SamplingMeter,cancelled:()=>boolean):Promise<InspectionOutcome|undefined>{
 const runtime=createRealRuntime(),diagnostics:CalculatorDiagnostic[]=[],points:InspectedPoint[]=[];
 const parameter=first.kind==='parametric-curve'||first.kind==='polar-curve'?first:second&&(second.kind==='parametric-curve'||second.kind==='polar-curve')?second:undefined,spatial=first.kind==='implicit-curve'||first.kind==='inequality'?first:second&&(second.kind==='implicit-curve'||second.kind==='inequality')?second:undefined;
 const parameterDomain=parameter?[Math.max(parameter.interval[0],query.interval?.[0]??-Infinity),Math.min(parameter.interval[1],query.interval?.[1]??Infinity)] as const:undefined,spatialDomain=spatial?query.spatial??[query.viewport.yMin,query.viewport.yMax] as const:undefined;
 let discoveryInterval:readonly [number,number]=[query.viewport.xMin,query.viewport.xMax];
 let partial=false,visited=0,chunk=performance.now(),chunkEvaluations=meter.evaluations;
 const remaining=()=>Math.max(1,Math.floor(meter.limits.maxTimeMs-(performance.now()-meter.start)));
 const check=()=>{if(cancelled())throw new MathFailure('time-budget','Дослідження скасовано.');if(performance.now()-meter.start>=meter.limits.maxTimeMs)throw new MathFailure('time-budget','Вичерпано час дослідження сімейства.');};
 const charge=()=>{check();if(meter.evaluations>=meter.limits.maxEvaluations)throw new MathFailure('operation-budget','Вичерпано бюджет дослідження сімейства.');meter.evaluations++;};
 const issue=(d:CalculatorDiagnostic)=>{if(diagnostics.length<8&&!diagnostics.some(old=>old.code===d.code&&old.reason===d.reason))diagnostics.push(d);};
 const pause=async()=>{if(performance.now()-chunk>=meter.limits.maxChunkMs||meter.evaluations-chunkEvaluations>=meter.limits.maxChunkEvaluations){await new Promise<void>(resolve=>setTimeout(resolve,0));chunk=performance.now();chunkEvaluations=meter.evaluations;check();}};
 const members=(p:PreparedCurveFamily,value:GeometryValue,trace:RuntimeTrace):Branches|undefined=>{
  if(typeof value==='number'&&trace.scalar)return {keys:[JSON.stringify([p.id,'scalar'])+'#0'],values:[value],origins:[trace.scalar]};
  if(typeof value!=='number'&&value.kind==='list'&&(value.elementType==='scalar'||value.elementType==='empty')&&trace.elements?.length===value.values.length)return {keys:value.keys,values:value.values as readonly number[],origins:trace.elements};
 };
 const source=(p:PreparedCurveFamily)=>{
  const trace=(a:number,b:number)=>{
   charge();const traced=runtime.traceValue(p,{x:a/2+b/2},{...p.limits,maxTimeMs:Math.min(p.limits.maxTimeMs,remaining())});
   const guard:RealAst=traced.trace.guards.length?['And',...traced.trace.guards]:'True';
   const checked:RealAst=['Restrict',traced.trace.checks.length?['WithArguments',...traced.trace.checks,0]:0,guard];
   const validity=createDomainAnalysis(checked,check,p.limits).enclose({xMin:a,xMax:b,xMinClosed:true,xMaxClosed:true}).domain;
   if(!traced.result.ok){issue(traced.result.diagnostic);return {validity:validity==='invalid'||validity==='valid'&&traced.trace.domainFailure?'invalid' as const:'uncertain' as const,branches:undefined,guard,checks:traced.trace.checks};}
   const branches=members(p,traced.result.value,traced.trace);if(!branches)throw new MathFailure('invalid-type','Дослідження сімейства потребує числових елементів.');
   return {validity,branches,guard,checks:traced.trace.checks};
  };
  return {trace,async discover():Promise<readonly string[]>{
   const selected=query.branches?.[p===first?0:1];if(selected)return [selected];
   const keys=new Set<string>(),stack=[{a:discoveryInterval[0],b:discoveryInterval[1],depth:0}];
   while(stack.length){check();await pause();if(++visited>meter.limits.maxIntervals){partial=true;break;}
    const {a,b,depth}=stack.pop()!,t=trace(a,b);t.branches?.keys.forEach(key=>keys.add(key));
    if(t.validity==='valid'||t.validity==='invalid')continue;
    const mid=a/2+b/2;if(depth>=meter.limits.maxDepth||!(a<mid&&mid<b)||b-a<=1e-12){partial=true;continue;}
    stack.push({a:mid,b,depth:depth+1},{a,b:mid,depth:depth+1});
   }
   return [...keys];
  },curve(key:string):FeatureCurve{return {kind:'numerical-feature-curve',source:p.source,limits:p.limits,curve:{
   evaluate(x,remainingMs){charge();const traced=runtime.traceValue(p,{x},{...p.limits,maxTimeMs:Math.min(p.limits.maxTimeMs,remainingMs,remaining())});if(!traced.result.ok)return traced.result;const branches=members(p,traced.result.value,traced.trace),index=branches?.keys.indexOf(key)??-1;
    return index<0?{ok:false,diagnostic:{code:'domain-error',message:'Елемент сімейства відсутній у цій точці.',reason:'feature-branch-changed'}}:{ok:true,value:branches!.values[index]};},
   enclose(a,b){const t=trace(a,b);if(t.validity==='invalid')return absent;if(t.validity!=='valid')return unknown;const index=t.branches?.keys.indexOf(key)??-1;if(index<0)return absent;
    const ast:RealAst=['Restrict',t.checks.length?['WithArguments',...t.checks,t.branches!.origins[index]]:t.branches!.origins[index],t.guard];return createDomainAnalysis(ast,check,p.limits).enclose({xMin:a,xMax:b,xMinClosed:true,xMaxClosed:true});},
  }};}};
 };
 try{
  const a=first.kind==='curve-family'?source(first):undefined,b=second?.kind==='curve-family'?source(second):undefined;
  if(query.parameter&&!parameter||query.spatial&&!spatial||query.secondInterval)return {ok:false,diagnostic:{code:'invalid-type',message:'Простір прив’язки більше не відповідає сімейству.'}};
  if(parameterDomain){if(!(parameterDomain[0]<parameterDomain[1]))return {ok:false,diagnostic:{code:'domain-error',message:'Порожній native інтервал сімейства.'}};const bounds=parametricEvaluators(parameter!,check).coordinates[0].curve.enclose(...parameterDomain);if(bounds.domain==='valid'&&bounds.range.every(Number.isFinite))discoveryInterval=bounds.range;else partial=true;}
  if(query.branches&&((a?query.branches[0]===null:query.branches[0]!==null)||(second&&(b?query.branches[1]===null:query.branches[1]!==null))))throw new MathFailure('invalid-type','Змінився тип джерела гілки сімейства.');
  if(query.mode==='trace'){
   charge();const p=first as PreparedCurveFamily,traced=runtime.traceValue(p,{x:query.x!},{...p.limits,maxTimeMs:Math.min(p.limits.maxTimeMs,remaining())});if(!traced.result.ok)return traced.result;
   const branches=members(p,traced.result.value,traced.trace);if(!branches)throw new MathFailure('invalid-type','Потрібний числовий список.');
   for(let i=0;i<branches.keys.length;i++){if(query.branches&&query.branches[0]!==branches.keys[i])continue;if(points.length>=64||meter.vertices>=meter.limits.maxVertices){partial=true;break;}meter.vertices++;points.push({kind:'trace',coordinates:[query.x!,branches.values[i]],branches:[branches.keys[i]]});}
   if(query.cursor&&points.length){const {axisForward,coordinateSettings}=await import('../plot/coordinates/transform.ts'),scale=coordinateSettings(query.viewport).y.scale,cy=axisForward(query.cursor[1],scale);points.sort((a,b)=>Math.abs(axisForward(a.coordinates[1],scale)-cy)-Math.abs(axisForward(b.coordinates[1],scale)-cy));points.splice(1);}
  }else{
   const left=a?await a.discover():[null],right=b?await b.discover():[null];
   for(const x of left)for(const y of right){await pause();const curve=x!==null?a!.curve(x):first as FeatureInput,other=y!==null?b!.curve(y):second as FeatureInput|undefined;
    if(parameter||spatial){
     const reference=(parameter??spatial)===first?other:curve,local={...query,branches:undefined},outcome=parameter?await inspectParametric(parameter,local,meter,cancelled,reference as FeatureInput):await inspectImplicit(spatial!,local,meter,cancelled,reference as FeatureInput);
     if(!outcome)return;if(!outcome.ok){partial=true;issue(outcome.diagnostic);continue;}if(outcome.value.status!=='complete')partial=true;outcome.value.diagnostics.forEach(issue);
     for(const point of outcome.value.points){if(points.length>=64){partial=true;break;}points.push({...point,branches:second?[x,y]:[x]});}continue;
    }
    const found=query.mode==='extrema'?await locateExtrema(curve as FeatureInput,[query.viewport.xMin,query.viewport.xMax],meter,{cancelled}):await locateZeroes(curve as FeatureInput,[query.viewport.xMin,query.viewport.xMax],meter,{cancelled},other as FeatureInput|undefined);
    if(cancelled()||found.status==='cancelled')return;if(found.status!=='complete')partial=true;found.diagnostics.forEach(issue);
    for(const point of found.features){if(points.length>=64){partial=true;break;}points.push({...point,branches:second?[x,y]:[x]});}
   }
  }
 }catch(error){if(cancelled())return;if(!(error instanceof MathFailure))throw error;partial=true;issue(error.diagnostic);}
 if(partial&&!diagnostics.length)issue({code:'domain-error',message:'Не всі гілки сімейства підтверджено в заданому інтервалі.',reason:'feature-resolution'});
 return {ok:true,value:{query,family:true,...(parameterDomain?{parameterDomain}:{}),...(spatialDomain?{spatialDomain}:{}),status:partial?'partial':'complete',points:points.sort((a,b)=>a.coordinates[0]-b.coordinates[0]),diagnostics}};
}
