import type {PreparedParametricCurve} from '../../calculator/dependencies.ts';
import {createRealRuntime} from '../runtime.ts';
import {createDomainAnalysis} from '../../plot/sampling/domain.ts';
import {featureEvaluator} from './curve.ts';
import type {FeatureCurve,FeatureInput} from './curve.ts';
import type {SamplingRange,RawCurveEnclosure} from '../../plot/sampling/contract.ts';
const widen=(lo:number,hi:number):SamplingRange=>{if(!Number.isFinite(lo)||!Number.isFinite(hi))return [-Infinity,Infinity];const error=Math.max(Number.MIN_VALUE,Math.abs(lo)*Number.EPSILON*8,Math.abs(hi)*Number.EPSILON*8);return [lo-error,hi+error];};
const product=(a:SamplingRange,b:SamplingRange):SamplingRange=>{const values=[a[0]*b[0],a[0]*b[1],a[1]*b[0],a[1]*b[1]];return values.every(Number.isFinite)?widen(Math.min(...values),Math.max(...values)):[-Infinity,Infinity];};
/** Native t is the independent domain symbol. Renaming t to x would capture
 * an unrelated local x binder in a nested comprehension. */
export function parametricEvaluators(prepared:PreparedParametricCurve,check:()=>void){
 const runtime=createRealRuntime(),coordinates=prepared.coordinates.map(rawAst=>{
  const analysis=createDomainAnalysis(rawAst,check,prepared.limits,{},'t');
  return {kind:'numerical-feature-curve' as const,source:prepared.source,limits:prepared.limits,curve:{evaluate(t:number,remainingMs:number){check();return runtime.evaluate({source:prepared.source,rawAst,symbols:['t']},{t},{...prepared.limits,maxTimeMs:Math.max(1,Math.min(prepared.limits.maxTimeMs,remainingMs))});},enclose(a:number,b:number){check();return analysis.enclose({xMin:a,xMax:b,xMinClosed:true,xMaxClosed:true});}}};
 }) as [FeatureCurve,FeatureCurve];
 return {coordinates,evaluate(t:number,remainingMs:number){check();return runtime.evaluateCoordinates(prepared.source,prepared.coordinates,{...prepared.limits,maxTimeMs:Math.max(1,Math.min(prepared.limits.maxTimeMs,remainingMs))},{t});}};
}
/** Y(t)-f(X(t)), including NN f. Every proposed point is subsequently checked
 * by the original coordinate evaluator. Chain-rule bounds certify continuity. */
export function parametricDifference(prepared:PreparedParametricCurve,other:FeatureInput,check:()=>void):FeatureCurve{
 const pair=parametricEvaluators(prepared,check),x=pair.coordinates[0].curve,y=pair.coordinates[1].curve,f=featureEvaluator(other,check);
 return {kind:'numerical-feature-curve',source:prepared.source,limits:prepared.limits,curve:{evaluate(t,ms){const p=pair.evaluate(t,ms);if(!p.ok)return p;const value=f.evaluate(p.value[0],ms);if(!value.ok)return value;const residual=p.value[1]-value.value;return Number.isFinite(residual)?{ok:true,value:residual}:{ok:false,diagnostic:{code:'nonfinite-result',message:'Переповнення residual параметричного перетину.'}};},enclose(a,b):RawCurveEnclosure{
  check();const xx=x.enclose(a,b),yy=y.enclose(a,b);if(xx.domain!=='valid'||yy.domain!=='valid')return {domain:xx.domain==='invalid'||yy.domain==='invalid'?'invalid':'uncertain',range:[-Infinity,Infinity],slope:[-Infinity,Infinity]};
  const other=f.enclose(xx.range[0],xx.range[1]),chain=product(other.slope,xx.slope);return {domain:other.domain,range:widen(yy.range[0]-other.range[1],yy.range[1]-other.range[0]),slope:widen(yy.slope[0]-chain[1],yy.slope[1]-chain[0])};
 }}};
}
