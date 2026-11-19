import type {PreparedParametricCurve,PreparedSpatialCurve} from '../calculator/dependencies.ts';
import {parametricEvaluators} from '../math/analysis/parametric.ts';
import {locateSystemRoots} from '../math/analysis/system.ts';
import type {RootSystem,RootBox} from '../math/analysis/system.ts';
import {createRealRuntime} from '../math/runtime.ts';
import {createDomainAnalysis} from '../plot/sampling/domain.ts';
import type {SamplingRange} from '../plot/sampling/contract.ts';
import type {SamplingMeter} from '../plot/sampling/explicit.ts';
import type {CurveInspection,InspectionOutcome,InspectedPoint} from '../math/analysis/inspection.ts';
const minus=(a:SamplingRange,b:SamplingRange):SamplingRange=>{const lo=a[0]-b[1],hi=a[1]-b[0];if(!Number.isFinite(lo)||!Number.isFinite(hi))return [-Infinity,Infinity];const e=Math.max(Number.MIN_VALUE,Math.abs(lo)*Number.EPSILON*16,Math.abs(hi)*Number.EPSILON*16);return [lo-e,hi+e];};
const negative=(r:SamplingRange):SamplingRange=>[-r[1],-r[0]];
export async function inspectParametricPair(first:PreparedParametricCurve,second:PreparedParametricCurve,query:CurveInspection,meter:SamplingMeter,cancelled:()=>boolean):Promise<InspectionOutcome|undefined>{
 const a=parametricEvaluators(first,()=>{}),b=parametricEvaluators(second,()=>{}),interval=[Math.max(first.interval[0],query.interval?.[0]??-Infinity),Math.min(first.interval[1],query.interval?.[1]??Infinity)] as const,
  otherInterval=[Math.max(second.interval[0],query.secondInterval?.[0]??-Infinity),Math.min(second.interval[1],query.secondInterval?.[1]??Infinity)] as const;
 if(!(interval[0]<interval[1])||!(otherInterval[0]<otherInterval[1]))return {ok:false,diagnostic:{code:'domain-error',message:'Збережений інтервал параметричного перетину став порожнім.'}};
 const system:RootSystem={evaluate(p,ms){const left=a.evaluate(p[0],ms);if(!left.ok)return left;const right=b.evaluate(p[1],ms);if(!right.ok)return right;const residual=[left.value[0]-right.value[0],left.value[1]-right.value[1]] as const;return residual.every(Number.isFinite)?{ok:true,value:residual}:{ok:false,diagnostic:{code:'nonfinite-result',message:'Переповнення residual перетину.'}};},
  enclose(box){const aa=a.coordinates.map(c=>c.curve.enclose(...box[0])),bb=b.coordinates.map(c=>c.curve.enclose(...box[1])),all=[...aa,...bb];return {domain:all.some(e=>e.domain==='invalid')?'invalid':all.every(e=>e.domain==='valid')?'valid':'uncertain',range:[minus(aa[0].range,bb[0].range),minus(aa[1].range,bb[1].range)],jacobian:[aa[0].slope,negative(bb[0].slope),aa[1].slope,negative(bb[1].slope)]};}};
 const found=await locateSystemRoots(system,[interval,otherInterval],meter,cancelled);if(cancelled()||found.status==='cancelled')return;
 const points:InspectedPoint[]=[],diagnostics=[...found.diagnostics];let partial=found.status!=='complete';
 for(const root of found.roots){if(meter.evaluations>=meter.limits.maxEvaluations||performance.now()-meter.start>=meter.limits.maxTimeMs){partial=true;break;}meter.evaluations++;const value=a.evaluate(root.parameters[0],Math.max(1,Math.floor(meter.limits.maxTimeMs-(performance.now()-meter.start))));if(!value.ok){partial=true;if(diagnostics.length<8)diagnostics.push(value.diagnostic);continue;}
  points.push({kind:'intersection',coordinates:value.value,parameter:root.parameters[0],otherParameter:root.parameters[1],bracket:root.box[0],otherBracket:root.box[1],residual:root.residual});}
 return {ok:true,value:{query,parameterDomain:interval,secondParameterDomain:otherInterval,status:partial?'partial':'complete',points:points.sort((a,b)=>a.coordinates[0]-b.coordinates[0]),diagnostics}};
}
export function implicitRootSystem(first:PreparedSpatialCurve,second:PreparedSpatialCurve):RootSystem{
 const runtime=createRealRuntime(),enclose=(p:PreparedSpatialCurve,box:RootBox)=>{const x=createDomainAnalysis(p.rawAst,()=>{},p.limits,{y:box[1]}).enclose({xMin:box[0][0],xMax:box[0][1],xMinClosed:true,xMaxClosed:true}),y=createDomainAnalysis(p.rawAst,()=>{},p.limits,{x:box[0]},'y').enclose({xMin:box[1][0],xMax:box[1][1],xMinClosed:true,xMaxClosed:true});return {range:x.range,x:x.slope,y:y.slope,domain:x.domain==='invalid'||y.domain==='invalid'?'invalid' as const:x.domain==='valid'&&y.domain==='valid'?'valid' as const:'uncertain' as const};};
 return {evaluate(p,ms){const a=runtime.evaluate(first,{x:p[0],y:p[1]},{...first.limits,maxTimeMs:Math.min(first.limits.maxTimeMs,ms)});if(!a.ok)return a;const b=runtime.evaluate(second,{x:p[0],y:p[1]},{...second.limits,maxTimeMs:Math.min(second.limits.maxTimeMs,ms)});return b.ok?{ok:true,value:[a.value,b.value]}:b;},enclose(box){const a=enclose(first,box),b=enclose(second,box);return {domain:a.domain==='invalid'||b.domain==='invalid'?'invalid':a.domain==='valid'&&b.domain==='valid'?'valid':'uncertain',range:[a.range,b.range],jacobian:[a.x,a.y,b.x,b.y]};}};
}
export async function inspectImplicitPair(first:PreparedSpatialCurve,second:PreparedSpatialCurve,query:CurveInspection,meter:SamplingMeter,cancelled:()=>boolean):Promise<InspectionOutcome|undefined>{
 if(query.parameter||query.secondInterval)return {ok:false,diagnostic:{code:'invalid-type',message:'Змінився простір джерел перетину.'}};
 const spatialDomain=query.spatial??[query.viewport.yMin,query.viewport.yMax] as const,domain:RootBox=[[query.viewport.xMin,query.viewport.xMax],spatialDomain],found=await locateSystemRoots(implicitRootSystem(first,second),domain,meter,cancelled);if(cancelled()||found.status==='cancelled')return;
 return {ok:true,value:{query,spatialDomain,status:found.status,points:found.roots.map(root=>({kind:'intersection' as const,coordinates:root.parameters,bracket:root.box[0],residual:root.residual})).sort((a,b)=>a.coordinates[0]-b.coordinates[0]||a.coordinates[1]-b.coordinates[1]),diagnostics:found.diagnostics}};
}
