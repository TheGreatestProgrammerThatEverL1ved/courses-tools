import type {PreparedParametricCurve} from '../../calculator/dependencies.ts';
import {createRealRuntime} from '../../math/runtime.ts';
import type {Result,Diagnostic} from '../../math/contract.ts';
import {createDomainAnalysis} from './domain.ts';
import {slopeErrorBound} from './explicit.ts';
import type {SamplingMeter} from './explicit.ts';
import {displayPoint,displayViewport,coordinateSettings} from '../coordinates/transform.ts';
import {isViewport,SAMPLING_POLICY} from './contract.ts';
import type {Point,PlotViewport,RawCurveEnclosure,SamplingControl,SampledCurve,SamplingRange,GapReason,SampledMarker} from './contract.ts';
class Stop extends Error{readonly reason:GapReason;constructor(reason:GapReason){super(reason);this.reason=reason;}}
const product=(a:SamplingRange,b:SamplingRange):SamplingRange=>{const n=[a[0]*b[0],a[0]*b[1],a[1]*b[0],a[1]*b[1]];return n.every(Number.isFinite)?[Math.min(...n),Math.max(...n)]:[-Infinity,Infinity];};
export async function sampleParametric(p:PreparedParametricCurve,v:PlotViewport,meter:SamplingMeter,control:SamplingControl={}):Promise<SampledCurve>{
 if(!isViewport(v))throw new RangeError('Некоректний viewport.');
 const start=performance.now(),before={evaluations:meter.evaluations,vertices:meter.vertices},runtime=createRealRuntime(),d=displayViewport(v),settings=coordinateSettings(v);
 let chunk=start,chunkEvaluations=meter.evaluations,yields=0,depth=0,stopped:GapReason|undefined,unresolved=false,domainGap=false;
 const check=()=>{if(control.cancelled?.())throw new Stop('cancelled');if(performance.now()-meter.start>=meter.limits.maxTimeMs)throw new Stop('time');};
 const diagnostics:Diagnostic[]=[],segments:Point[][]=[],markers:SampledMarker[]=[],constantLocations=new Set<string>(),cache=new Map<number,Result<readonly [number,number]>>();
 const analyses=p.coordinates.map(ast=>createDomainAnalysis(ast,check,p.limits,{},'t'));
 const enclosure=(a:number,b:number,i:0|1):RawCurveEnclosure=>{
  const e=analyses[i].enclose({xMin:a,xMax:b,xMinClosed:true,xMaxClosed:true});
  if(settings[i===0?'x':'y'].scale!=='log')return e;
  if(e.range[1]<=0)return {...e,domain:'invalid'};
  if(e.range[0]<=0)return {...e,domain:'uncertain',range:[-Infinity,Infinity],slope:[-Infinity,Infinity]};
  return {...e,range:[Math.log10(e.range[0]),Math.log10(e.range[1])],slope:product(e.slope,[1/(Math.LN10*e.range[1]),1/(Math.LN10*e.range[0])])};
 };
 const value=(t:number):Result<readonly [number,number]>=>{
  check();const old=cache.get(t);if(old)return old;if(meter.evaluations>=meter.limits.maxEvaluations)throw new Stop('evaluations');meter.evaluations++;
  const r=runtime.evaluateCoordinates(p.source,p.coordinates,{...p.limits,maxTimeMs:Math.max(1,Math.min(p.limits.maxTimeMs,Math.floor(meter.limits.maxTimeMs-(performance.now()-meter.start))))},{t});
  if(!r.ok&&diagnostics.length<8&&!diagnostics.some(d=>d.code===r.diagnostic.code&&d.reason===r.diagnostic.reason))diagnostics.push(r.diagnostic);cache.set(t,r);return r;
 };
 let lastEnd:number|undefined;
 const stack=[{a:p.interval[0],b:p.interval[1],depth:0}];let intervals=0;
 try{
  await new Promise<void>(resolve=>setTimeout(resolve,0));yields++;
  while(stack.length){
   check();if(++intervals>meter.limits.maxIntervals*8)throw new Stop('intervals');
   if(meter.evaluations-chunkEvaluations>=meter.limits.maxChunkEvaluations||performance.now()-chunk>=meter.limits.maxChunkMs){await new Promise<void>(resolve=>setTimeout(resolve,0));yields++;chunk=performance.now();chunkEvaluations=meter.evaluations;check();}
   const cell=stack.pop()!,{a,b}=cell,h=b-a,mid=a+h/2;depth=Math.max(depth,cell.depth);
   const bounds=[enclosure(a,b,0),enclosure(a,b,1)];
   if(bounds.some(e=>e.domain==='invalid')){domainGap=true;continue;}
   if(bounds.every(e=>e.domain==='valid')&&(bounds[0].range[1]<d.xMin||bounds[0].range[0]>d.xMax||bounds[1].range[1]<d.yMin||bounds[1].range[0]>d.yMax))continue;
   const ts=[a,a+h/4,mid,a+3*h/4,b],values=ts.map(value),raw=values.map(r=>r.ok?r.value:[NaN,NaN] as Point),points=raw.map(point=>displayPoint(point,v));
   const valid=values.every(r=>r.ok)&&points.every(p=>p.every(Number.isFinite))&&bounds.every(e=>e.domain==='valid');
   const scales=[v.width/(d.xMax-d.xMin),v.height/(d.yMax-d.yMin)];
   const error=valid?Math.max(...points.slice(1,4).map((p,i)=>Math.hypot(...p.map((n,axis)=>(n-(points[0][axis]*(1-(i+1)/4)+points[4][axis]*(i+1)/4))*scales[axis])))):Infinity;
   const span=valid?Math.hypot((points[4][0]-points[0][0])*scales[0],(points[4][1]-points[0][1])*scales[1]):Infinity;
   const bounded=valid&&error<=.25&&span<=32&&ts.slice(0,4).every((left,i)=>[0,1].every(axis=>{
    const e=enclosure(left,ts[i+1],axis as 0|1);if(e.domain!=='valid')return false;
    const l=points[0][axis]*(1-i/4)+points[4][axis]*i/4,r=points[0][axis]*(1-(i+1)/4)+points[4][axis]*(i+1)/4;
    const rangeError=Math.max(Math.abs(e.range[0]-Math.max(l,r)),Math.abs(e.range[1]-Math.min(l,r)));
    const slopeError=slopeErrorBound(points[i][axis]-l,points[i+1][axis]-r,ts[i+1]-left,e.slope,(points[4][axis]-points[0][axis])/h);
    return Math.min(rangeError,slopeError)*scales[axis]<=.25;
   }));
   if(bounded){
    if(raw.every(point=>point[0]===raw[0][0]&&point[1]===raw[0][1])){
     const location=JSON.stringify(raw[0]);if(!constantLocations.has(location)){if(meter.vertices>=meter.limits.maxVertices)throw new Stop('vertices');meter.vertices++;constantLocations.add(location);markers.push({key:p.id+'#constant#'+location,coordinates:raw[0],closed:true});}lastEnd=b;continue;
    }
    const last=segments.at(-1),end=last?.at(-1),joins=lastEnd===a&&end&&end[0]===raw[0][0]&&end[1]===raw[0][1];
    const count=joins?1:2;if(meter.vertices+count>meter.limits.maxVertices)throw new Stop('vertices');meter.vertices+=count;
    if(joins)last!.push(raw[4]);else segments.push([raw[0],raw[4]]);lastEnd=b;
   }else if(cell.depth<meter.limits.maxDepth&&mid!==a&&mid!==b){stack.push({a:mid,b,depth:cell.depth+1},{a,b:mid,depth:cell.depth+1});}
   else{unresolved=true;}
  }
 }catch(error){if(!(error instanceof Stop))throw error;stopped=error.reason;}
 const cancelled=stopped==='cancelled',partial=!!stopped||unresolved;
 return {topology:'path',...(markers.length?{markers:cancelled?[]:markers}:{}),status:cancelled?'cancelled':stopped?'budget-exhausted':unresolved?'unresolved':'sampled',segments:cancelled?[]:segments,
  gaps:partial||domainGap?[{xMin:v.xMin,xMax:v.xMax,reason:stopped??(unresolved?'unresolved':'domain')}]:[],diagnostics,
  stats:{evaluations:meter.evaluations-before.evaluations,vertices:cancelled?0:meter.vertices-before.vertices,depth,yields,elapsedMs:performance.now()-start},tolerancePx:SAMPLING_POLICY.tolerancePx};
}
