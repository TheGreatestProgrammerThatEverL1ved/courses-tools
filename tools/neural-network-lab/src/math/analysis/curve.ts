import {createRealRuntime} from '../runtime.ts';
import {createDomainAnalysis} from '../../plot/sampling/domain.ts';
import type {PreparedExplicitCurve} from '../../calculator/dependencies.ts';
import type {Limits,RealAst,Result} from '../contract.ts';
import type {NumericalCurve,RawCurveEnclosure} from '../../plot/sampling/contract.ts';
/** A source-owned numerical curve with its domain/secant proof. NN curves use
 * their compiled DAG; ordinary expressions retain their unsimplified AST. */
export interface FeatureCurve {readonly kind:'numerical-feature-curve';readonly source:string;readonly limits:Limits;readonly curve:NumericalCurve}
export type FeatureInput=PreparedExplicitCurve|FeatureCurve;
export interface FeatureEvaluator {evaluate(x:number,remainingMs:number):Result<number>;enclose(a:number,b:number):RawCurveEnclosure}
export function featureEvaluator(input:FeatureInput,check:()=>void,other?:FeatureInput):FeatureEvaluator{
 const runtime=createRealRuntime();
 if(input.kind==='explicit-curve'&&(!other||other.kind==='explicit-curve'&&other.complexMode===input.complexMode)){
   const complexMode=input.complexMode;
   const rawAst:RealAst=other?['Subtract',input.rawAst,other.rawAst]:input.rawAst,analysis=createDomainAnalysis(rawAst,check,input.limits,{},'x',complexMode),
    expression={source:input.source,rawAst,symbols:['x'],...(complexMode?{complexMode}:{})};
  return {evaluate(x,remainingMs){check();return runtime.evaluate(expression,{x},{...input.limits,maxTimeMs:Math.max(1,Math.min(input.limits.maxTimeMs,remainingMs))});},enclose(a,b){check();return analysis.enclose({xMin:a,xMax:b,xMinClosed:true,xMaxClosed:true});}};
 }
 const first=input.kind==='numerical-feature-curve'?input.curve:featureEvaluator(input,check),second=other?other.kind==='numerical-feature-curve'?other.curve:featureEvaluator(other,check):undefined;
 const widen=(lo:number,hi:number):readonly [number,number]=>{if(!Number.isFinite(lo)||!Number.isFinite(hi))return [-Infinity,Infinity];const error=Math.max(Number.MIN_VALUE,Math.abs(lo)*Number.EPSILON*8,Math.abs(hi)*Number.EPSILON*8);return [lo-error,hi+error];};
 const enclosure=(curve:NumericalCurve|FeatureEvaluator,a:number,b:number):RawCurveEnclosure=>{const result=curve.enclose(a,b);return {...result,domain:result.domain==='outside'?'uncertain':result.domain};};
 return {evaluate(x,remainingMs){check();const a=first.evaluate(x,remainingMs);if(!a.ok||!second)return a;check();const b=second.evaluate(x,remainingMs);if(!b.ok)return b;const value=a.value-b.value;return Number.isFinite(value)?{ok:true,value}:{ok:false,diagnostic:{code:'nonfinite-result',message:'Різниця кривих переповнюється.'}};},
  enclose(a,b){check();const left=enclosure(first,a,b);if(!second)return left;const right=enclosure(second,a,b);return {domain:left.domain==='invalid'||right.domain==='invalid'?'invalid':left.domain==='valid'&&right.domain==='valid'?'valid':'uncertain',range:widen(left.range[0]-right.range[1],left.range[1]-right.range[0]),slope:widen(left.slope[0]-right.slope[1],left.slope[1]-right.slope[0])};}};
}
