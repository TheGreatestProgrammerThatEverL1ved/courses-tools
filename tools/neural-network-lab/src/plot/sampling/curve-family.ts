import type {PreparedCurveFamily,PreparedExplicitCurve,PreparedGeneratedCurve,PreparedParametricCurve} from '../../calculator/dependencies.ts';
import {createRealRuntime} from '../../math/runtime.ts';
import {COLLECTION_LIMITS} from '../../math/collections-operators.ts';
import {validateRealAst} from '../../math/engine-adapter.ts';
import {MathFailure} from '../../math/contract.ts';
import type {RealAst,Diagnostic,NumericList} from '../../math/contract.ts';
import {createDomainAnalysis} from './domain.ts';
import {sampleParametric} from './parametric.ts';
import {sampleExplicitCurve} from './explicit.ts';
import type {SamplingMeter} from './explicit.ts';
import {displayViewport,axisForward,axisInverse,coordinateSettings} from '../coordinates/transform.ts';
import type {PlotViewport,SampledCurve,SamplingControl,SamplingGap,Point,GapReason,SampledMarker} from './contract.ts';
/** Branches are raw source operations from a bounded runtime execution.
 * Its control/shape guards must hold over the whole cell before any branch
 * is sampled. Changing sort/index/repeat/lazy decisions trigger subdivision;
 * uncertain cells stay visible as gaps and never connect unrelated branches. */
export interface GeneratedSampling {readonly site:string;readonly mapping:RealAst;readonly interval:readonly [number,number];readonly endpointParameters?:readonly [number|undefined,number|undefined]}
export async function sampleCurveFamily(p:PreparedCurveFamily|PreparedGeneratedCurve,v:PlotViewport,meter:SamplingMeter,control:SamplingControl={},generated?:GeneratedSampling):Promise<SampledCurve>{
 const start=performance.now(),before={evaluations:meter.evaluations,vertices:meter.vertices},runtime=createRealRuntime(),displayed=displayViewport(v),scale=coordinateSettings(v).x.scale;
 const elementPositions:number[]=[],elementIndices:number[]=[],segments:Point[][]=[],branchKeys:string[]=[],gaps:SamplingGap[]=[],diagnostics:Diagnostic[]=[];
 const markers:SampledMarker[]=[],markerKeys=new Set<string>();
 let stopped:GapReason|undefined,depth=0,yields=0,visited=0,chunk=start,chunkEvaluations=meter.evaluations;
 const interval=generated?.interval??[v.xMin,v.xMax],parameterSpan=generated?interval[1]-interval[0]:displayed.xMax-displayed.xMin;
 const stack=[{a:interval[0],b:interval[1],depth:0}];
 const check=()=>{if(control.cancelled?.()){stopped='cancelled';return false;}if(performance.now()-meter.start>=meter.limits.maxTimeMs){stopped='time';return false;}return true;};
 const diagnostic=(d:Diagnostic)=>{if(diagnostics.length<8&&!diagnostics.some(old=>old.code===d.code&&old.reason===d.reason))diagnostics.push(d);};
 const gap=(a:number,b:number,reason:GapReason)=>{if(a<b)gaps.push({xMin:generated?v.xMin:a,xMax:generated?v.xMax:b,reason});};
 await new Promise<void>(resolve=>setTimeout(resolve,0));yields++;
 while(stack.length&&check()){
  if(++visited>meter.limits.maxIntervals){stopped='intervals';break;}
  if(meter.evaluations-chunkEvaluations>=meter.limits.maxChunkEvaluations||performance.now()-chunk>=meter.limits.maxChunkMs){await new Promise<void>(resolve=>setTimeout(resolve,0));yields++;chunk=performance.now();chunkEvaluations=meter.evaluations;if(!check())break;}
  const cell=stack.pop()!,{a,b}=cell;depth=Math.max(depth,cell.depth);
  if(meter.evaluations>=meter.limits.maxEvaluations){gap(a,b,'evaluations');stopped='evaluations';break;}
  const left=generated?a:axisForward(a,scale),right=generated?b:axisForward(b,scale),middle=left+(right-left)/2,x=generated?middle:axisInverse(middle,scale);
  meter.evaluations++;
  const budget={...p.limits,maxTimeMs:Math.max(1,Math.min(p.limits.maxTimeMs,Math.floor(meter.limits.maxTimeMs-(performance.now()-meter.start))))};
  const mapped=generated?runtime.evaluate({source:p.source,rawAst:generated.mapping,symbols:[]},{x},budget):{ok:true as const,value:x};
  const traced=mapped.ok?runtime.traceValue(p,{x},budget,generated?{continuous:{site:generated.site,value:mapped.value,symbolic:generated.mapping}}:{}):{result:mapped,trace:{checks:generated?[generated.mapping]:[],guards:[],elements:undefined,scalar:undefined,point:undefined,domainFailure:false}};
  const {result,trace}=traced,guard:RealAst=trace.guards.length===0?'True':trace.guards.length===1?trace.guards[0]:['And',...trace.guards];
  const sourceChecks:RealAst=trace.checks.length?['WithArguments',...trace.checks,0]:0,checked:RealAst=['Restrict',sourceChecks,guard];
  let validity:'valid'|'invalid'|'uncertain'='uncertain';
  try{validateRealAst(checked,p.limits,performance.now()+Math.max(1,meter.limits.maxTimeMs-(performance.now()-meter.start)));validity=createDomainAnalysis(checked,()=>{if(!check())throw new MathFailure('time-budget','Перервано перевірку сімейства.');},p.limits).enclose({xMin:a,xMax:b,xMinClosed:!generated,xMaxClosed:!generated}).domain;}
  catch(error){diagnostic(error instanceof MathFailure?error.diagnostic:{code:'operation-budget',message:'Не вдалося вкласти доказ гілок у бюджет.'});gap(a,b,'unresolved');continue;}
  if(!result.ok){
   diagnostic(result.diagnostic);
   if(validity==='invalid'||validity==='valid'&&(trace.domainFailure||result.diagnostic.reason==='piecewise-domain')){gap(a,b,'domain');continue;}
   if(result.diagnostic.code!=='domain-error'&&result.diagnostic.code!=='nonfinite-result'){gap(a,b,'unresolved');continue;}
  }else if(validity==='valid'){
   const value=typeof result.value==='number'?{kind:'list' as const,elementType:'scalar',values:[result.value],keys:[JSON.stringify([p.id,'scalar'])+'#0']}:result.value.kind==='point'?{kind:'list' as const,elementType:'point',values:[result.value],keys:[JSON.stringify([p.id,'point'])+'#0']}:result.value,origins=typeof result.value==='number'&&trace.scalar?[trace.scalar]:typeof result.value!=='number'&&result.value.kind==='point'&&trace.point?[trace.point]:trace.elements;
   if(typeof value==='number'||value.kind!=='list'||value.elementType!=='scalar'&&value.elementType!=='empty'&&!(generated&&value.elementType==='point')||!origins||origins.length!==value.values.length){diagnostic({code:'invalid-type',message:'Сімейство кривих потребує числового списку.'});gap(a,b,'unresolved');continue;}
   for(let i=0;i<origins.length&&check();i++){
    // A generated branch was proved over the open parameter cell. Draw its
    // continuous closure only when the original projected operations permit
    // it; excluded endpoints are represented separately, never by executing a
    // different piecewise branch at that boundary.
    const guardValue=(value:RealAst):RealAst=>{const checked=trace.checks.length?['WithArguments',...trace.checks,value] as RealAst:value;return generated?checked:['Restrict',checked,guard];};
    let sampled:SampledCurve;
    try{
      if(generated){
        const point:RealAst=value.elementType==='point'?origins[i]:['Point',generated.mapping,origins[i]],rename=(node:RealAst):RealAst=>node==='x'?'t':Array.isArray(node)?[node[0],...(node as readonly RealAst[]).slice(1).map(rename)] as RealAst:node;
        const coordinates=[rename(guardValue(['Coordinate',point,0])),rename(guardValue(['Coordinate',point,1]))] as const;
        validateRealAst(['WithArguments',...coordinates],p.limits,performance.now()+Math.max(1,meter.limits.maxTimeMs-(performance.now()-meter.start)));
        if(generated.endpointParameters){
          const closure=[0,1].map(axis=>createDomainAnalysis(guardValue(['Coordinate',point,axis]),()=>{if(!check())throw new MathFailure('time-budget','Перервано перевірку кінця кривої.');},p.limits).enclose({xMin:a,xMax:b,xMinClosed:true,xMaxClosed:true}));
          // Finite secant bounds certify a continuous extension of this raw
          // branch. A pole, unresolved jump or unknown slope gets no guessed
          // limit marker.
          if(closure.every(e=>e.domain==='valid'&&e.slope.every(Number.isFinite))){
            for(const side of [0,1] as const){
              const end=side===0?a:b,parameter=generated.endpointParameters[side];if(parameter===undefined||end!==generated.interval[side])continue;
              if(meter.evaluations>=meter.limits.maxEvaluations){stopped='evaluations';break;}if(meter.vertices>=meter.limits.maxVertices){stopped='vertices';break;}
              meter.evaluations++;const endpoint=runtime.evaluateCoordinates(p.source,coordinates,budget,{t:end});
              if(endpoint.ok){const key=value.keys[i]+'#'+String(parameter)+'#'+JSON.stringify(endpoint.value);if(markerKeys.has(key))continue;if(key.length>COLLECTION_LIMITS.maxKeyLength){stopped='message';break;}meter.vertices++;markerKeys.add(key);markers.push({key,coordinates:endpoint.value,closed:false,elementIndex:i,elementPosition:(value as NumericList).slots?.positions[i]??i});}
            }
          }
        }
        if(stopped)break;
        const member:PreparedParametricCurve={...p,kind:'parametric-curve',parameter:'t',interval:[a,b],coordinates,rawAst:['WithArguments',...coordinates]};sampled=await sampleParametric(member,v,meter,control);
      }else{
        const rawAst=guardValue(origins[i]);validateRealAst(rawAst,p.limits,performance.now()+Math.max(1,meter.limits.maxTimeMs-(performance.now()-meter.start)));
        const member:PreparedExplicitCurve={...p,kind:'explicit-curve',parameter:'x',definitions:[],rawAst},subview={...v,xMin:a,xMax:b,width:Math.max(1,Math.min(v.width,Math.ceil(v.width*(right-left)/parameterSpan)))};
        sampled=await sampleExplicitCurve(member,subview,{},control,meter);
      }
    }catch(error){diagnostic(error instanceof MathFailure?error.diagnostic:{code:'operation-budget',message:'Перевищено бюджет гілки сімейства.'});gap(a,b,'unresolved');continue;}
    for(const marker of sampled.markers??[]){const key=value.keys[i]+'#constant#'+JSON.stringify(marker.coordinates);if(markerKeys.has(key))continue;if(key.length>COLLECTION_LIMITS.maxKeyLength){stopped='message';break;}markerKeys.add(key);markers.push({...marker,key,elementIndex:i,elementPosition:(value as NumericList).slots?.positions[i]??i});}
    segments.push(...sampled.segments.map(path=>[...path]));branchKeys.push(...sampled.segments.map(()=>value.keys[i]));elementIndices.push(...sampled.segments.map(()=>i));elementPositions.push(...sampled.segments.map(()=>(value as NumericList).slots?.positions[i]??i));gaps.push(...sampled.gaps);sampled.diagnostics.forEach(diagnostic);yields+=sampled.stats.yields;depth=Math.max(depth,sampled.stats.depth);
    if(sampled.status==='cancelled'){stopped='cancelled';break;}
   }
   if(stopped)gap(a,b,stopped);
   continue;
  }
  if(cell.depth>=meter.limits.maxDepth||!(a<x&&x<b)||(right-left)*v.width/parameterSpan<=.25){gap(a,b,cell.depth>=meter.limits.maxDepth?'depth':'unresolved');continue;}
  stack.push({a:x,b,depth:cell.depth+1},{a,b:x,depth:cell.depth+1});
 }
 if(stopped)for(const cell of stack)gap(cell.a,cell.b,stopped);
 if(stopped==='cancelled')return {topology:'path',branchKeys:[],elementIndices:[],elementPositions:[],status:'cancelled',segments:[],gaps:[{xMin:v.xMin,xMax:v.xMax,reason:'cancelled'}],diagnostics,stats:{evaluations:meter.evaluations-before.evaluations,vertices:0,depth,yields,elapsedMs:performance.now()-start},tolerancePx:.5};
 // Family branches can have overlapping gaps. The transport has one bounded
 // sorted coverage list; preserve the most consequential reason in each union.
 const rank=(r:GapReason)=>r==='offscreen'?0:r==='domain'?1:r==='unresolved'||r==='depth'?2:3;
 const events=gaps.flatMap(g=>[{x:g.xMin,reason:g.reason,delta:1},{x:g.xMax,reason:g.reason,delta:-1}]).sort((a,b)=>a.x-b.x),counts=new Map<GapReason,number>(),merged:SamplingGap[]=[];
 let cursor=v.xMin;
 for(let i=0;i<events.length;){
  const x=events[i].x,reason=[...counts].filter(([,n])=>n>0).map(([r])=>r).sort((a,b)=>rank(b)-rank(a))[0];
  if(cursor<x&&reason){const previous=merged.at(-1);if(previous?.xMax===cursor&&previous.reason===reason)merged[merged.length-1]={...previous,xMax:x};else merged.push({xMin:cursor,xMax:x,reason});}
  do{const event=events[i++];counts.set(event.reason,(counts.get(event.reason)??0)+event.delta);}while(i<events.length&&events[i].x===x);
  cursor=x;
 }
 if(merged.length>meter.limits.maxIntervals+1){stopped='intervals';merged.splice(0,merged.length,{xMin:v.xMin,xMax:v.xMax,reason:'intervals'});}
 const partial=merged.some(g=>g.reason!=='domain'&&g.reason!=='offscreen'),exhausted=!!stopped||merged.some(g=>['time','evaluations','vertices','intervals','message'].includes(g.reason));
 return {topology:'path',branchKeys,elementIndices,elementPositions,...(generated?{markers}:{}),status:exhausted?'budget-exhausted':partial?'unresolved':'sampled',segments,gaps:merged,diagnostics,
  stats:{evaluations:meter.evaluations-before.evaluations,vertices:segments.reduce((n,s)=>n+s.length,0)+markers.length,depth,yields,elapsedMs:performance.now()-start},tolerancePx:.5};
}
