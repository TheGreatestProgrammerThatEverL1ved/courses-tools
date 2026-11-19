import {featureEvaluator} from './curve.ts';
import type {FeatureInput} from './curve.ts';
import type {Diagnostic,Result} from '../contract.ts';
import type {SamplingMeter} from '../../plot/sampling/explicit.ts';
import type {Point,SamplingControl,GapReason} from '../../plot/sampling/contract.ts';
import type {FeatureSearch} from './features.ts';
export interface ExtremumFeature {readonly kind:'minimum'|'maximum';readonly coordinates:Point;readonly bracket:readonly [number,number];readonly errorY:number}
class Stop extends Error{readonly reason:GapReason;constructor(reason:GapReason){super(reason);this.reason=reason;}}
/** Point slopes propose an extremum; independently bounded secant slopes on
 * both sides certify an extremum inside the returned tiny bracket. The raw
 * enclosure bounds its possible value error. This also admits continuous
 * corners, and refuses flat/nonisolated or unresolved numerical candidates. */
export async function locateExtrema(curve:FeatureInput,interval:readonly [number,number],meter:SamplingMeter,control:SamplingControl={}):Promise<FeatureSearch<ExtremumFeature>>{
 const [lo,hi]=interval;if(![lo,hi].every(Number.isFinite)||!(lo<hi)||!Number.isFinite(hi-lo))throw new RangeError('Дослідження потребує скінченного min < max.');
 const features:ExtremumFeature[]=[],diagnostics:Diagnostic[]=[],cache=new Map<number,Result<number>>(),before=meter.evaluations;
 let reason:GapReason|undefined,partial=false,visited=0,chunk=performance.now(),chunkEvaluations=meter.evaluations;
 const check=()=>{if(control.cancelled?.())throw new Stop('cancelled');if(performance.now()-meter.start>=meter.limits.maxTimeMs)throw new Stop('time');};
 const issue=(d:Diagnostic)=>{if(diagnostics.length<8&&!diagnostics.some(old=>old.code===d.code&&old.reason===d.reason))diagnostics.push(d);};
 const evaluator=featureEvaluator(curve,check),enclose=(a:number,b:number)=>evaluator.enclose(a,b);
 const value=(x:number):Result<number>=>{check();const old=cache.get(x);if(old)return old;if(meter.evaluations>=meter.limits.maxEvaluations)throw new Stop('evaluations');meter.evaluations++;const result=evaluator.evaluate(x,Math.max(1,Math.floor(meter.limits.maxTimeMs-(performance.now()-meter.start))));cache.set(x,result);if(!result.ok)issue(result.diagnostic);return result;};
 const pause=async()=>{if(meter.evaluations-chunkEvaluations>=meter.limits.maxChunkEvaluations||performance.now()-chunk>=meter.limits.maxChunkMs){await new Promise<void>(resolve=>setTimeout(resolve,0));chunk=performance.now();chunkEvaluations=meter.evaluations;check();}};
 const stack=[{a:lo,b:hi,depth:0}];
 try{
  await new Promise<void>(resolve=>setTimeout(resolve,0));check();
  while(stack.length){
   check();await pause();if(++visited>meter.limits.maxIntervals)throw new Stop('intervals');
   const {a,b,depth}=stack.pop()!,bounds=enclose(a,b);if(bounds.domain==='invalid'||bounds.domain==='valid'&&(bounds.slope[0]>0||bounds.slope[1]<0))continue;
   if(bounds.domain==='valid'&&bounds.slope[0]===0&&bounds.slope[1]===0){partial=true;issue({code:'domain-error',message:'Сталий інтервал не визначає ізольований екстремум.',reason:'nonisolated-feature'});continue;}
   const mid=a/2+b/2,fa=value(a),fm=value(mid),fb=value(b);
   const minimum=fa.ok&&fm.ok&&fb.ok&&fm.value<fa.value&&fm.value<fb.value,maximum=fa.ok&&fm.ok&&fb.ok&&fm.value>fa.value&&fm.value>fb.value;
   let found=false;
   if(bounds.domain==='valid'&&(minimum||maximum)){
    let left=a,right=b,x=mid;
    for(let i=0;i<96;i++){
     await pause();check();const slope=enclose(x,x).slope;
     if((minimum?slope[1]<0:slope[0]>0))left=x;else if((minimum?slope[0]>0:slope[1]<0))right=x;else break;
     const next=left/2+right/2;if(!(left<next&&next<right))break;x=next;if(right-left<=Math.max(1e-12,8*Number.EPSILON*Math.max(1,Math.abs(x))))break;
    }
    const delta=Math.max(1e-9,32*Number.EPSILON*Math.max(1,Math.abs(x))),radius=Math.min((x-a)/2,(b-x)/2,Math.max(100*delta,(b-a)*.001));
    if(radius>delta&&x-delta<x&&x+delta>x){
     const l=enclose(x-radius,x-delta),r=enclose(x+delta,x+radius),core=enclose(x-delta,x+delta),y=value(x),errorY=core.range[1]-core.range[0];
     if([l,r,core].every(e=>e.domain==='valid'&&e.slope.every(Number.isFinite))&&(minimum?l.slope[1]<0&&r.slope[0]>0:l.slope[0]>0&&r.slope[1]<0)&&y.ok&&Number.isFinite(errorY)&&errorY<=1e-8){
      if(!features.some(f=>f.bracket[0]<=x+delta&&f.bracket[1]>=x-delta)){
       if(features.length>=64)throw new Stop('intervals');if(meter.vertices>=meter.limits.maxVertices)throw new Stop('vertices');meter.vertices++;features.push({kind:minimum?'minimum':'maximum',coordinates:[x,y.value],bracket:[x-delta,x+delta],errorY});
      }
      if(a<x-delta)stack.push({a,b:x-delta,depth:depth+1});if(x+delta<b)stack.push({a:x+delta,b,depth:depth+1});found=true;
     }
    }
   }
   if(found)continue;
   if(depth>=meter.limits.maxDepth||!(a<mid&&mid<b)||b-a<=Math.max(1e-12,8*Number.EPSILON*Math.max(1,Math.abs(mid)))){partial=true;continue;}
   stack.push({a:mid,b,depth:depth+1},{a,b:mid,depth:depth+1});
  }
 }catch(error){if(!(error instanceof Stop))throw error;reason=error.reason;partial=true;}
 return {status:reason==='cancelled'?'cancelled':partial?'partial':'complete',features:reason==='cancelled'?[]:features.sort((a,b)=>a.coordinates[0]-b.coordinates[0]),diagnostics,...(reason?{reason}:{}),evaluations:meter.evaluations-before};
}
