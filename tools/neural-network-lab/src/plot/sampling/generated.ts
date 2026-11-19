import type {PreparedGeneratedCurve} from '../../calculator/dependencies.ts';
import {createRealRuntime} from '../../math/runtime.ts';
import type {Diagnostic,NumericPoint,RuntimeValue} from '../../math/contract.ts';
import {COLLECTION_LIMITS} from '../../math/collections-operators.ts';
import {sampleCurveFamily} from './curve-family.ts';
import type {GeneratedSampling} from './curve-family.ts';
import type {SamplingMeter} from './explicit.ts';
import type {PlotViewport,SampledCurve,SamplingControl,SampledMarker,GapReason} from './contract.ts';
import type {ContinuousDomain} from '../../math/continuous.ts';
function spans(domains:readonly ContinuousDomain[]):readonly (readonly [number,number])[]{
 const events=new Map<number,number>();
 for(const {min,max} of domains){events.set(min,(events.get(min)??0)+(min<max?1:0));events.set(max,(events.get(max)??0)-(min<max?1:0));}
 const ends=[...events.keys()].sort((a,b)=>a===b?0:a<b?-1:1),out:[number,number][]=[];let active=0;
 for(let i=0;i<ends.length-1;i++){active+=events.get(ends[i])!;if(active>0)out.push([ends[i],ends[i+1]]);}
 return out;
}
/** A continuous binder is evaluated only at bounded numerical probes. Finite
 * closed endpoints are actual values, including isolated/degenerate points. */
export async function sampleGeneratedCurve(p:PreparedGeneratedCurve,v:PlotViewport,meter:SamplingMeter,control:SamplingControl={}):Promise<SampledCurve>{
 const start=performance.now(),before={evaluations:meter.evaluations,vertices:meter.vertices},runtime=createRealRuntime(),markers:SampledMarker[]=[],diagnostics:Diagnostic[]=[],seen=new Set<string>();
 let stopped:GapReason|undefined,yields=0;
 const issue=(d:Diagnostic)=>{if(diagnostics.length<8&&!diagnostics.some(old=>old.code===d.code&&old.reason===d.reason))diagnostics.push(d);};
 const endpoints=[...new Set(p.domains.flatMap(d=>[d.min,d.max].filter(Number.isFinite)))],closedParameters=new Set(p.domains.flatMap(d=>[...(d.minClosed?[d.min]:[]),...(d.maxClosed?[d.max]:[])]));
 let chunk=start;
 for(const parameter of endpoints){
  if(control.cancelled?.()){stopped='cancelled';break;}if(performance.now()-meter.start>=meter.limits.maxTimeMs){stopped='time';break;}if(meter.evaluations>=meter.limits.maxEvaluations){stopped='evaluations';break;}
  if(performance.now()-chunk>=meter.limits.maxChunkMs){await new Promise<void>(resolve=>setTimeout(resolve,0));yields++;chunk=performance.now();}
  meter.evaluations++;
  const value=runtime.evaluateValue(p,{}, {...p.limits,maxTimeMs:Math.max(1,Math.min(p.limits.maxTimeMs,Math.floor(meter.limits.maxTimeMs-(performance.now()-meter.start))))},{continuous:{site:p.site,value:parameter,symbolic:{num:String(parameter)}}});
  if(!value.ok){issue(value.diagnostic);continue;}
  const point=(value:RuntimeValue):NumericPoint|undefined=>typeof value==='number'?{kind:'point',coordinates:[parameter,value]}:value.kind==='point'?value:undefined;
  const root=value.value,input=typeof root!=='number'&&root.kind==='list'?root.values.map((value,i)=>({value,key:root.keys[i],elementIndex:i,elementPosition:root.slots?.positions[i]??i})):[{value:root,key:JSON.stringify([p.id,'scalar']),elementIndex:0,elementPosition:0}];
  for(const element of input){
   const candidate=point(element.value);if(!candidate){issue({code:'invalid-type',message:'Неперервний for має давати числа або точки.'});continue;}
   const key=element.key+'#'+String(parameter)+'#'+JSON.stringify(candidate.coordinates);if(seen.has(key))continue;
   if(key.length>COLLECTION_LIMITS.maxKeyLength){stopped='message';issue({code:'operation-budget',message:'Endpoint keys перевищують бюджет.'});break;}if(meter.vertices>=meter.limits.maxVertices){stopped='vertices';break;}
   seen.add(key);if(closedParameters.has(parameter)){meter.vertices++;markers.push({key,coordinates:candidate.coordinates,closed:true,elementIndex:element.elementIndex,elementPosition:element.elementPosition});}
  }
  if(stopped)break;
 }
 const elementPositions:number[]=[],elementIndices:number[]=[],segments:SampledCurve['segments'][number][]=[],branchKeys:string[]=[],gaps:SampledCurve['gaps'][number][]=[];let depth=0,status:SampledCurve['status']='sampled',intervals=0;
 for(const [min,max] of spans(p.domains)){
  if(stopped)break;if(control.cancelled?.()){stopped='cancelled';break;}
  if(performance.now()-meter.start>=meter.limits.maxTimeMs){stopped='time';break;}
  if(++intervals>meter.limits.maxIntervals){stopped='intervals';break;}
  let generated:GeneratedSampling;
  const endpointParameters=[Number.isFinite(min)?min:undefined,Number.isFinite(max)?max:undefined] as const;
  if(Number.isFinite(min)&&Number.isFinite(max))generated={site:p.site,mapping:'x',interval:[min,max],endpointParameters};
  else if(min===-Infinity&&max===Infinity)generated={site:p.site,mapping:['Divide','x',['Subtract',1,['Power','x',2]]],interval:[-1,1]};
  else if(Number.isFinite(min))generated={site:p.site,mapping:['Add',min,['Divide','x',['Subtract',1,'x']]],interval:[0,1],endpointParameters};
  else generated={site:p.site,mapping:['Subtract',max,['Divide',['Subtract',1,'x'],'x']],interval:[0,1],endpointParameters};
  const sampled=await sampleCurveFamily(p,v,meter,control,generated);
  segments.push(...sampled.segments);branchKeys.push(...sampled.branchKeys??[]);elementIndices.push(...sampled.elementIndices??sampled.segments.map((_,i)=>i));elementPositions.push(...sampled.elementPositions??sampled.elementIndices??sampled.segments.map((_,i)=>i));gaps.push(...sampled.gaps);sampled.diagnostics.forEach(issue);
  depth=Math.max(depth,sampled.stats.depth);yields+=sampled.stats.yields;
  if(sampled.status==='cancelled'){stopped='cancelled';break;}
  if(sampled.status==='budget-exhausted')status='budget-exhausted';else if(sampled.status==='unresolved'&&status==='sampled')status='unresolved';
  for(const marker of sampled.markers??[])if(!seen.has(marker.key)){seen.add(marker.key);markers.push(marker);}
 }
 // Closed values are authoritative at the same location; an open closure from
 // another parameter interval cannot hollow out an included point.
 const closedLocations=new Set(markers.filter(m=>m.closed).map(m=>JSON.stringify(m.coordinates))),visibleMarkers=markers.filter(m=>m.closed||!closedLocations.has(JSON.stringify(m.coordinates)));
 const cancelled=!!control.cancelled?.()||stopped==='cancelled';
 const reason=stopped??gaps.map(g=>g.reason).sort((a,b)=>rank(b)-rank(a))[0];
 return {topology:'path',segments:cancelled?[]:segments,branchKeys:cancelled?[]:branchKeys,elementIndices:cancelled?[]:elementIndices,elementPositions:cancelled?[]:elementPositions,markers:cancelled?[]:visibleMarkers,
  status:cancelled?'cancelled':stopped?'budget-exhausted':status,
  gaps:reason?[{xMin:v.xMin,xMax:v.xMax,reason:cancelled?'cancelled':reason}]:!segments.length&&!markers.length&&diagnostics.some(d=>d.code==='domain-error')?[{xMin:v.xMin,xMax:v.xMax,reason:'domain'}]:[],diagnostics,
  stats:{evaluations:meter.evaluations-before.evaluations,vertices:cancelled?0:segments.reduce((n,s)=>n+s.length,0)+visibleMarkers.length,depth,yields,elapsedMs:performance.now()-start},tolerancePx:.5};
}
function rank(reason:GapReason):number{return reason==='domain'||reason==='offscreen'?0:reason==='unresolved'||reason==='depth'?1:2;}
