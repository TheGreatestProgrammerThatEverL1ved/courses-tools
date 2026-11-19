import {featureEvaluator} from './curve.ts';
import type {FeatureInput} from './curve.ts';
import type {Diagnostic,Result} from '../contract.ts';
import type {SamplingMeter} from '../../plot/sampling/explicit.ts';
import type {Point,SamplingControl,GapReason} from '../../plot/sampling/contract.ts';
export interface CurveFeature {
 readonly kind:'root'|'intersection';readonly coordinates:Point;
 /** A continuous, monotone bracket or an actual original-runtime zero. */
 readonly bracket:readonly [number,number];readonly residual:number;
}
export interface FeatureSearch<T=CurveFeature> {
 readonly status:'complete'|'partial'|'cancelled';readonly features:readonly T[];
 readonly diagnostics:readonly Diagnostic[];readonly reason?:GapReason;
 readonly evaluations:number;
}
class Stop extends Error{readonly reason:GapReason;constructor(reason:GapReason){super(reason);this.reason=reason;}}
/** Bounded discovery on explicit scalar curves. No interpolated SVG crossing is
 * accepted: every point is checked against the unsimplified original source.
 * Completeness is local to the requested finite interval; unresolved cells are
 * reported and never converted to guessed roots. */
export async function locateZeroes(curve:FeatureInput,interval:readonly [number,number],meter:SamplingMeter,control:SamplingControl={},other?:FeatureInput):Promise<FeatureSearch>{
 const [lo,hi]=interval;if(![lo,hi].every(Number.isFinite)||!(lo<hi)||!Number.isFinite(hi-lo))throw new RangeError('Дослідження потребує скінченного min < max.');
 const features:CurveFeature[]=[],diagnostics:Diagnostic[]=[],cache=new Map<number,Result<number>>(),before=meter.evaluations;
 let reason:GapReason|undefined,partial=false,visited=0,chunk=performance.now(),chunkEvaluations=meter.evaluations;
 const check=()=>{if(control.cancelled?.())throw new Stop('cancelled');if(performance.now()-meter.start>=meter.limits.maxTimeMs)throw new Stop('time');};
 const issue=(d:Diagnostic)=>{if(diagnostics.length<8&&!diagnostics.some(old=>old.code===d.code&&old.reason===d.reason))diagnostics.push(d);};
 const remaining=()=>Math.max(1,Math.floor(meter.limits.maxTimeMs-(performance.now()-meter.start))),evaluator=featureEvaluator(curve,check,other),original=other?featureEvaluator(curve,check):evaluator;
 const value=(x:number):Result<number>=>{
  check();const old=cache.get(x);if(old)return old;if(meter.evaluations>=meter.limits.maxEvaluations)throw new Stop('evaluations');meter.evaluations++;
  const result=evaluator.evaluate(x,remaining());cache.set(x,result);if(!result.ok)issue(result.diagnostic);return result;
 };
 const enclose=(a:number,b:number)=>evaluator.enclose(a,b);
 const pause=async()=>{if(meter.evaluations-chunkEvaluations>=meter.limits.maxChunkEvaluations||performance.now()-chunk>=meter.limits.maxChunkMs){await new Promise<void>(resolve=>setTimeout(resolve,0));chunk=performance.now();chunkEvaluations=meter.evaluations;check();}};
 const publish=(x:number,residual:number,bracket:readonly [number,number])=>{
  const pointBounds=enclose(x,x);
  if(pointBounds.domain!=='valid'||!Number.isFinite(pointBounds.range[1]-pointBounds.range[0])||pointBounds.range[1]-pointBounds.range[0]>1e-8){partial=true;issue({code:'nonfinite-result',message:'Оцінка похибки вихідних операцій не дозволяє підтвердити нуль.',reason:'feature-resolution'});return;}
  const tolerance=16*Number.EPSILON*Math.max(1,Math.abs(x));if(features.some(f=>Math.abs(f.coordinates[0]-x)<=tolerance))return;
  if(features.length>=64)throw new Stop('intervals');if(meter.vertices>=meter.limits.maxVertices)throw new Stop('vertices');
  let y=0;if(other){if(meter.evaluations>=meter.limits.maxEvaluations)throw new Stop('evaluations');meter.evaluations++;const value=original.evaluate(x,remaining());if(!value.ok){issue(value.diagnostic);partial=true;return;}y=value.value;}
  meter.vertices++;features.push({kind:other?'intersection':'root',coordinates:[x,y],bracket,residual:Math.abs(residual)});
 };
 const stack=[{a:lo,b:hi,depth:0}];
 try{
  await new Promise<void>(resolve=>setTimeout(resolve,0));check();
  while(stack.length){
   check();await pause();if(++visited>meter.limits.maxIntervals)throw new Stop('intervals');
   const {a,b,depth}=stack.pop()!,bounds=enclose(a,b);if(bounds.domain==='invalid'||bounds.range[0]>0||bounds.range[1]<0)continue;
   if(bounds.domain==='valid'&&bounds.slope[0]===0&&bounds.slope[1]===0){const constant=value(a/2+b/2);if(constant.ok&&constant.value!==0)continue;partial=true;issue({code:'domain-error',message:'Нуль не є ізольованим: крива збігається з віссю або другою кривою на інтервалі.',reason:'nonisolated-feature'});continue;}
   const mid=a/2+b/2,values=[value(a),value(mid),value(b)],xs=[a,mid,b];
   for(let i=0;i<values.length;i++){const result=values[i];if(result.ok&&result.value===0&&enclose(xs[i],xs[i]).domain==='valid')publish(xs[i],0,[xs[i],xs[i]]);}
   if(bounds.domain==='valid'&&(bounds.slope[0]>0||bounds.slope[1]<0)&&values[0].ok&&values[2].ok){
    let left=a,right=b,fl=values[0].value;const fr=values[2].value;
    if(fl===0||fr===0||Math.sign(fl)===Math.sign(fr))continue;
    let accepted=false;
    for(let i=0;i<96;i++){
     await pause();check();const x=left/2+right/2;if(!(left<x&&x<right))break;const f=value(x);if(!f.ok){partial=true;break;}
     if(f.value===0||right-left<=Math.max(1e-12,8*Number.EPSILON*Math.max(Math.abs(x),1))&&Math.abs(f.value)<=1e-8){publish(x,f.value,[left,right]);accepted=true;break;}
     if(Math.sign(f.value)===Math.sign(fl)){left=x;fl=f.value;}else right=x;
    }
    if(!accepted){partial=true;issue({code:'nonfinite-result',message:'Не вдалося підтвердити нуль із residual ≤ 1e−8 у роздільності Float64.',reason:'feature-resolution'});}continue;
   }
   if(depth>=meter.limits.maxDepth||!(a<mid&&mid<b)||b-a<=Math.max(1e-12,8*Number.EPSILON*Math.max(Math.abs(mid),1))){partial=true;continue;}
   stack.push({a:mid,b,depth:depth+1},{a,b:mid,depth:depth+1});
  }
 }catch(error){if(!(error instanceof Stop))throw error;reason=error.reason;partial=true;}
 return {status:reason==='cancelled'?'cancelled':partial?'partial':'complete',features:reason==='cancelled'?[]:features.sort((a,b)=>a.coordinates[0]-b.coordinates[0]),diagnostics,...(reason?{reason}:{}),evaluations:meter.evaluations-before};
}

export {locateExtrema} from './extrema.ts';
