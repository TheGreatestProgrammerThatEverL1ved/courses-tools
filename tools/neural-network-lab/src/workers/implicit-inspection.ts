import type {PreparedSpatialCurve,PreparedParametricCurve} from '../calculator/dependencies.ts';
import {createRealRuntime} from '../math/runtime.ts';
import type {FeatureInput,FeatureCurve} from '../math/analysis/curve.ts';
import {featureEvaluator} from '../math/analysis/curve.ts';
import {parametricEvaluators} from '../math/analysis/parametric.ts';
import {locateZeroes} from '../math/analysis/features.ts';
import {createDomainAnalysis} from '../plot/sampling/domain.ts';
import type {SamplingRange,RawCurveEnclosure} from '../plot/sampling/contract.ts';
import type {SamplingMeter} from '../plot/sampling/explicit.ts';
import type {CurveInspection,InspectionOutcome,InspectedPoint} from '../math/analysis/inspection.ts';
import {inspectImplicitExtrema} from './implicit-extrema.ts';
const wide=(lo:number,hi:number):SamplingRange=>{if(lo===0&&hi===0)return [0,0];if(!Number.isFinite(lo)||!Number.isFinite(hi))return [-Infinity,Infinity];const e=Math.max(Number.MIN_VALUE,Math.abs(lo)*Number.EPSILON*16,Math.abs(hi)*Number.EPSILON*16);return [lo-e,hi+e];};
const product=(a:SamplingRange,b:SamplingRange):SamplingRange=>{const values=[a[0]*b[0],a[0]*b[1],a[1]*b[0],a[1]*b[1]];return values.every(Number.isFinite)?wide(Math.min(...values),Math.max(...values)):[-Infinity,Infinity];};
/** Compose the original implicit residual with a source-owned path. Partial
 * derivatives and chain bounds use interval arithmetic, not an SVG crossing. */
export async function inspectImplicit(prepared:PreparedSpatialCurve,query:CurveInspection,meter:SamplingMeter,cancelled:()=>boolean,other?:FeatureInput|PreparedParametricCurve):Promise<InspectionOutcome|undefined>{
 const runtime=createRealRuntime(),remaining=()=>Math.max(1,Math.floor(meter.limits.maxTimeMs-(performance.now()-meter.start))),check=()=>{},
  parametric=other&&(other.kind==='parametric-curve'||other.kind==='polar-curve')?other:undefined,pair=parametric?parametricEvaluators(parametric,check):undefined,scalar=other&&!parametric?featureEvaluator(other as FeatureInput,check):undefined,
  spatialDomain=query.spatial??[query.viewport.yMin,query.viewport.yMax] as const,interval=query.mode==='trace'?spatialDomain:parametric?[Math.max(parametric.interval[0],query.interval?.[0]??-Infinity),Math.min(parametric.interval[1],query.interval?.[1]??Infinity)] as const:[query.viewport.xMin,query.viewport.xMax] as const;
 if(query.parameter&&!parametric)return {ok:false,diagnostic:{code:'invalid-type',message:'Змінився параметричний простір перетину.'}};
 if(query.mode==='extrema')return inspectImplicitExtrema(prepared,query,meter,cancelled);
 if(!(interval[0]<interval[1]))return {ok:false,diagnostic:{code:'domain-error',message:'Порожній інтервал дослідження.'}};
 const coordinates=(t:number,ms:number)=>{
  if(pair)return pair.evaluate(t,ms);if(query.mode==='trace')return {ok:true as const,value:[query.x!,t] as const};
  if(scalar){const y=scalar.evaluate(t,ms);return y.ok?{ok:true as const,value:[t,y.value] as const}:y;}
  return {ok:true as const,value:[t,0] as const};
 };
 const curve:FeatureCurve={kind:'numerical-feature-curve',source:prepared.source,limits:prepared.limits,curve:{
  evaluate(t,ms){const p=coordinates(t,ms);return p.ok?runtime.evaluate(prepared,{x:p.value[0],y:p.value[1]},{...prepared.limits,maxTimeMs:Math.min(prepared.limits.maxTimeMs,ms)}):p;},
  enclose(a,b):RawCurveEnclosure{
   const xx=pair?pair.coordinates[0].curve.enclose(a,b):{domain:'valid' as const,range:query.mode==='trace'?[query.x!,query.x!] as const:[a,b] as const,slope:query.mode==='trace'?[0,0] as const:[1,1] as const},
    yy=pair?pair.coordinates[1].curve.enclose(a,b):scalar?scalar.enclose(a,b):{domain:'valid' as const,range:query.mode==='trace'?[a,b] as const:[0,0] as const,slope:query.mode==='trace'?[1,1] as const:[0,0] as const};
   if(xx.domain!=='valid'||yy.domain!=='valid')return {domain:xx.domain==='invalid'||yy.domain==='invalid'?'invalid':'uncertain',range:[-Infinity,Infinity],slope:[-Infinity,Infinity]};
   const fx=createDomainAnalysis(prepared.rawAst,check,prepared.limits,{y:yy.range}).enclose({xMin:xx.range[0],xMax:xx.range[1],xMinClosed:true,xMaxClosed:true}),
    fy=createDomainAnalysis(prepared.rawAst,check,prepared.limits,{x:xx.range},'y').enclose({xMin:yy.range[0],xMax:yy.range[1],xMinClosed:true,xMaxClosed:true}),dx=product(fx.slope,xx.slope),dy=product(fy.slope,yy.slope);
   return {domain:fx.domain==='valid'&&fy.domain==='valid'?'valid':fx.domain==='invalid'||fy.domain==='invalid'?'invalid':'uncertain',range:fx.range,slope:wide(dx[0]+dy[0],dx[1]+dy[1])};
  },
 }};
 const found=await locateZeroes(curve,interval,meter,{cancelled});if(cancelled()||found.status==='cancelled')return;
 const points:InspectedPoint[]=[],diagnostics=[...found.diagnostics];let partial=found.status!=='complete';
 for(const root of found.features){
  if(meter.evaluations>=meter.limits.maxEvaluations||performance.now()-meter.start>=meter.limits.maxTimeMs){partial=true;break;}meter.evaluations++;const t=root.coordinates[0],slope=curve.curve.enclose(t,t);if(root.bracket[0]===root.bracket[1]&&!(slope.domain==='valid'&&(slope.slope[0]>0||slope.slope[1]<0))){const delta=Math.max(1e-6,64*Number.EPSILON*Math.max(1,Math.abs(t))),left=curve.curve.enclose(t-delta,t-delta/2),right=curve.curve.enclose(t+delta/2,t+delta);if(![left,right].every(e=>e.domain==='valid'&&(e.slope[0]>0||e.slope[1]<0))){partial=true;continue;}}const p=coordinates(t,remaining());if(!p.ok){partial=true;if(diagnostics.length<8)diagnostics.push(p.diagnostic);continue;}
  if(query.mode==='trace')points.push({kind:'trace',coordinates:p.value});
  else points.push({kind:other?'intersection':'root',coordinates:other?p.value:[p.value[0],0],bracket:root.bracket,residual:root.residual,...(parametric?{parameter:t}:{})});
 }
 points.sort((a,b)=>a.coordinates[0]-b.coordinates[0]||a.coordinates[1]-b.coordinates[1]);
 if(query.mode==='trace')for(let i=0;i<points.length;i++)points[i]={...points[i],traceOrdinal:i,traceCount:points.length};
 if(query.cursor&&query.mode==='trace'&&points.length){const {axisForward,coordinateSettings}=await import('../plot/coordinates/transform.ts'),scale=coordinateSettings(query.viewport).y.scale,y=axisForward(query.cursor[1],scale);points.sort((a,b)=>Math.abs(axisForward(a.coordinates[1],scale)-y)-Math.abs(axisForward(b.coordinates[1],scale)-y));points.splice(1);}
 return {ok:true,value:{query,...(parametric?{parameterDomain:interval}:{spatialDomain}),status:partial?'partial':'complete',points,diagnostics}};
}
