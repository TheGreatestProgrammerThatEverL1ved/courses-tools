import type {Diagnostic,Result} from '../contract.ts';
import type {SamplingRange} from '../../plot/sampling/contract.ts';
import type {SamplingMeter} from '../../plot/sampling/explicit.ts';
export type RootBox=readonly [SamplingRange,SamplingRange];
export interface SystemEnclosure {readonly domain:'valid'|'invalid'|'uncertain';readonly range:RootBox;readonly jacobian:readonly [SamplingRange,SamplingRange,SamplingRange,SamplingRange]}
export interface RootSystem {evaluate(point:readonly [number,number],remainingMs:number):Result<readonly [number,number]>;enclose(box:RootBox):SystemEnclosure}
export interface SystemRoot {readonly parameters:readonly [number,number];readonly box:RootBox;readonly residual:number}
const widen=(a:number,b:number):SamplingRange=>{if(!Number.isFinite(a)||!Number.isFinite(b))return [-Infinity,Infinity];if(a===0&&b===0)return [0,0];const e=Math.max(Number.MIN_VALUE,Math.abs(a)*Number.EPSILON*32,Math.abs(b)*Number.EPSILON*32);return [a-e,b+e];};
const add=(a:SamplingRange,b:SamplingRange)=>widen(a[0]+b[0],a[1]+b[1]);
const scale=(a:SamplingRange,b:number):SamplingRange=>b===0?[0,0]:widen(Math.min(a[0]*b,a[1]*b),Math.max(a[0]*b,a[1]*b));
const multiply=(a:SamplingRange,b:SamplingRange):SamplingRange=>{const p=[a[0]*b[0],a[0]*b[1],a[1]*b[0],a[1]*b[1]];return p.every(Number.isFinite)?widen(Math.min(...p),Math.max(...p)):[-Infinity,Infinity];};
const mid=(r:SamplingRange)=>r[0]/2+r[1]/2;
const contains=(a:RootBox,p:readonly [number,number])=>p.every((v,i)=>v>=a[i][0]&&v<=a[i][1]);
class Stop extends Error {readonly diagnostic:Diagnostic;constructor(diagnostic:Diagnostic){super(diagnostic.message);this.diagnostic=diagnostic;}}
/** Bounded interval subdivision with a Krawczyk inclusion/contraction proof.
 * A small residual alone never establishes an isolated two-dimensional root.
 * Expanded cells handle roots on subdivision boundaries; original search
 * bounds still decide whether the certified root belongs to the request. */
export async function locateSystemRoots(system:RootSystem,domain:RootBox,meter:SamplingMeter,cancelled:()=>boolean){
 const roots:(SystemRoot&{proof:RootBox})[]=[],diagnostics:Diagnostic[]=[],stack=[{box:domain,depth:0}];let partial=false,visited=0,chunk=performance.now(),chunkEvaluations=meter.evaluations;
 const remaining=()=>Math.max(1,Math.floor(meter.limits.maxTimeMs-(performance.now()-meter.start)));
 const check=()=>{if(cancelled())throw new Stop({code:'time-budget',message:'Дослідження скасовано.'});if(performance.now()-meter.start>=meter.limits.maxTimeMs)throw new Stop({code:'time-budget',message:'Вичерпано час двовимірного пошуку.'});};
 const value=(p:readonly [number,number])=>{check();if(meter.evaluations>=meter.limits.maxEvaluations)throw new Stop({code:'operation-budget',message:'Вичерпано бюджет residual.'});meter.evaluations++;return system.evaluate(p,remaining());};
 const enclosure=(box:RootBox)=>{check();if(meter.evaluations>=meter.limits.maxEvaluations)throw new Stop({code:'operation-budget',message:'Вичерпано бюджет interval proofs.'});meter.evaluations++;return system.enclose(box);};
 const inverse=(j:SystemEnclosure['jacobian'])=>{const a=mid(j[0]),b=mid(j[1]),c=mid(j[2]),d=mid(j[3]),det=a*d-b*c;if(!Number.isFinite(det)||det===0)return;const result=[d/det,-b/det,-c/det,a/det] as const;if(result.every(Number.isFinite))return result;};
 const krawczyk=(box:RootBox)=>{
  const bounds=enclosure(box);if(bounds.domain!=='valid'||bounds.jacobian.some(r=>!r.every(Number.isFinite)))return;
  const center=[mid(box[0]),mid(box[1])] as const,f=value(center),c=inverse(bounds.jacobian);if(!f.ok||!c)return;
  // Bound F(center) through the same original interval operations, including
  // their rounding uncertainty, rather than treating its Float64 as exact.
  const at=enclosure([[center[0],center[0]],[center[1],center[1]]]);if(at.domain!=='valid')return;
  const j=bounds.jacobian,r=[add([1,1],scale(add(scale(j[0],c[0]),scale(j[2],c[1])),-1)),scale(add(scale(j[1],c[0]),scale(j[3],c[1])),-1),scale(add(scale(j[0],c[2]),scale(j[2],c[3])),-1),add([1,1],scale(add(scale(j[1],c[2]),scale(j[3],c[3])),-1))] as const,
   delta=box.map((range,i)=>[range[0]-center[i],range[1]-center[i]] as const),base=[add([center[0],center[0]],scale(add(scale(at.range[0],c[0]),scale(at.range[1],c[1])),-1)),add([center[1],center[1]],scale(add(scale(at.range[0],c[2]),scale(at.range[1],c[3])),-1))] as const,
   k=[add(base[0],add(multiply(r[0],delta[0]),multiply(r[1],delta[1]))),add(base[1],add(multiply(r[2],delta[0]),multiply(r[3],delta[1])))] as const,
   norm=Math.max(Math.max(...r[0].map(Math.abs))+Math.max(...r[1].map(Math.abs)),Math.max(...r[2].map(Math.abs))+Math.max(...r[3].map(Math.abs)));
  return {k,c,center,f:f.value,unique:norm<1&&k.every((range,i)=>range[0]>box[i][0]&&range[1]<box[i][1])};
 };
 try{
  await new Promise<void>(resolve=>setTimeout(resolve,0));
  while(stack.length){
   check();if(++visited>meter.limits.maxIntervals)throw new Stop({code:'operation-budget',message:'Вичерпано бюджет двовимірних клітинок.'});
   if(performance.now()-chunk>=meter.limits.maxChunkMs||meter.evaluations-chunkEvaluations>=meter.limits.maxChunkEvaluations){await new Promise<void>(resolve=>setTimeout(resolve,0));chunk=performance.now();chunkEvaluations=meter.evaluations;check();}
   const {box,depth}=stack.pop()!,bounds=enclosure(box);if(bounds.domain==='invalid'||bounds.range.some(r=>r[0]>0||r[1]<0))continue;
   const expanded=box.map(r=>{const radius=(r[1]-r[0])*.125;return [r[0]-radius,r[1]+radius] as const;}) as unknown as RootBox;
   const proof=krawczyk(expanded);
   if(proof?.unique){
    // The expanded box has exactly one root. Refine a nested certified box to
    // bound its parameters before publishing or discarding this search cell.
    let rootBox:RootBox=proof.k,valid=true;
    for(let i=0;i<24;i++){const next=krawczyk(rootBox);if(!next){valid=false;break;}const intersection=rootBox.map((r,k)=>[Math.max(r[0],next.k[k][0]),Math.min(r[1],next.k[k][1])] as const) as unknown as RootBox;if(intersection.some(r=>r[0]>r[1])){valid=false;break;}if(intersection.every((r,k)=>r[0]===rootBox[k][0]&&r[1]===rootBox[k][1]))break;rootBox=intersection;}
    if(valid){
     if(rootBox.some((r,i)=>r[1]<box[i][0]||r[0]>box[i][1]))continue;
     const p=[mid(rootBox[0]),mid(rootBox[1])] as const,f=value(p),residual=f.ok?Math.max(...f.value.map(Math.abs)):Infinity,
      tolerance=p.map(v=>Math.max(1e-10,64*Number.EPSILON*Math.max(1,Math.abs(v))));
     if(f.ok&&residual<=1e-8&&rootBox.every((r,i)=>r[1]-r[0]<=tolerance[i])&&contains(domain,p)){
      if(!roots.some(old=>contains(old.proof,p)&&contains(expanded,old.parameters))){if(roots.length>=64||meter.vertices>=meter.limits.maxVertices)throw new Stop({code:'operation-budget',message:'Вичерпано бюджет точок перетину.'});meter.vertices++;roots.push({parameters:p,box:rootBox,residual,proof:expanded});}continue;
     }
    }
   }
   const widths=box.map((r,i)=>(r[1]-r[0])/(domain[i][1]-domain[i][0])),axis=widths[0]>=widths[1]?0:1,middle=mid(box[axis]);
   if(depth>=meter.limits.maxDepth||!(box[axis][0]<middle&&middle<box[axis][1])){partial=true;continue;}
   const left=box.map((r,i)=>i===axis?[r[0],middle] as const:r) as unknown as RootBox,right=box.map((r,i)=>i===axis?[middle,r[1]] as const:r) as unknown as RootBox;
   stack.push({box:right,depth:depth+1},{box:left,depth:depth+1});
  }
 }catch(error){if(!(error instanceof Stop))throw error;partial=true;if(!cancelled())diagnostics.push(error.diagnostic);}
 if(partial&&!diagnostics.length&&!cancelled())diagnostics.push({code:'domain-error',message:'Є неізольовані або чисельно неуточнені перетини.',reason:'nonisolated-feature'});
 return {status:cancelled()?'cancelled' as const:partial?'partial' as const:'complete' as const,roots:cancelled()?[]:roots.map(({proof:_,...root})=>root),diagnostics};
}
