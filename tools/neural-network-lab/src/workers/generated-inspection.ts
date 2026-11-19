import type {PreparedGeneratedCurve,PreparedParametricCurve,PreparedSpatialCurve,PreparedCurveFamily,CalculatorDiagnostic} from '../calculator/dependencies.ts';
import {createRealRuntime} from '../math/runtime.ts';
import {MathFailure} from '../math/contract.ts';
import type {RealAst} from '../math/contract.ts';
import {validateRealAst} from '../math/engine-adapter.ts';
import {sameFeatureBranches} from '../math/analysis/feature-binding.ts';
import {parameterizeX} from '../math/analysis/parameterize.ts';
import {createDomainAnalysis} from '../plot/sampling/domain.ts';
import type {FeatureInput} from '../math/analysis/curve.ts';
import type {SamplingMeter} from '../plot/sampling/explicit.ts';
import type {CurveInspection,InspectionOutcome,InspectedPoint} from '../math/analysis/inspection.ts';
import {inspectParametric} from './parametric-inspection.ts';
import {inspectParametricPair} from './paired-inspection.ts';
import {inspectImplicit} from './implicit-inspection.ts';
import {inspectFamily} from './family-inspection.ts';
import {displayPoint,displayViewport} from '../plot/coordinates/transform.ts';
type Other=FeatureInput|PreparedParametricCurve|PreparedSpatialCurve|PreparedCurveFamily|PreparedGeneratedCurve;
interface Member {key:string;curve:PreparedParametricCurve}
/** Project only source-owned, interval-certified continuous branches onto the
 * existing native parameter inspection kernels. Final points are rechecked
 * by the original continuous runtime and stable element key. */
export async function inspectGenerated(prepared:PreparedGeneratedCurve,query:CurveInspection,meter:SamplingMeter,cancelled:()=>boolean,other?:Other,sourceIndex:0|1=0):Promise<InspectionOutcome|undefined>{
 if(query.spatial||query.secondInterval&&!(other&&(other.kind==='parametric-curve'||other.kind==='polar-curve'||other.kind==='generated-curve')))return {ok:false,diagnostic:{code:'invalid-type',message:'Змінився простір generated-джерела.'}};
 if(query.branches&&(query.branches[sourceIndex]===null||other&&((other.kind==='curve-family'||other.kind==='generated-curve')?query.branches[1-sourceIndex]===null:query.branches[1-sourceIndex]!==null)))return {ok:false,diagnostic:{code:'invalid-type',message:'Змінилися типи keyed-джерел generated-точки.'}};
 const runtime=createRealRuntime(),points:InspectedPoint[]=[],diagnostics:CalculatorDiagnostic[]=[],members:Member[]=[];
 let partial=false,visited=0,chunk=performance.now(),chunkEvaluations=meter.evaluations;
 const remaining=()=>Math.max(1,Math.floor(meter.limits.maxTimeMs-(performance.now()-meter.start)));
 const check=()=>{if(cancelled())throw new MathFailure('time-budget','Дослідження скасовано.');if(performance.now()-meter.start>=meter.limits.maxTimeMs)throw new MathFailure('time-budget','Вичерпано час generated-дослідження.');};
 const charge=()=>{check();if(meter.evaluations>=meter.limits.maxEvaluations)throw new MathFailure('operation-budget','Вичерпано бюджет generated-дослідження.');meter.evaluations++;};
 const issue=(d:CalculatorDiagnostic)=>{if(diagnostics.length<8&&!diagnostics.some(old=>old.code===d.code&&old.reason===d.reason))diagnostics.push(d);};
 const pause=async()=>{if(performance.now()-chunk>=meter.limits.maxChunkMs||meter.evaluations-chunkEvaluations>=meter.limits.maxChunkEvaluations){await new Promise<void>(resolve=>setTimeout(resolve,0));chunk=performance.now();chunkEvaluations=meter.evaluations;check();}};
 const otherIsParametric=other&&(other.kind==='parametric-curve'||other.kind==='polar-curve')?other:undefined,savedInterval=sourceIndex===1&&otherIsParametric?query.secondInterval:query.interval;
 const domainWindow=(p:PreparedGeneratedCurve,bounds:readonly [number,number]|undefined)=>{
  const min=Math.min(...p.domains.map(d=>d.min)),max=Math.max(...p.domains.map(d=>d.max));return [Math.max(min,bounds?.[0]??(Number.isFinite(min)?min:Math.min(query.viewport.xMin,query.mode==='trace'&&!query.cursor?query.x!-1:Infinity))),Math.min(max,bounds?.[1]??(Number.isFinite(max)?max:Math.max(query.viewport.xMax,query.mode==='trace'&&!query.cursor?query.x!+1:-Infinity)))] as const;
 };
 const window=domainWindow(prepared,savedInterval),otherGeneratedWindow=other?.kind==='generated-curve'?domainWindow(other,sourceIndex===0?query.secondInterval:query.interval):undefined;
 if(!window.every(Number.isFinite)||!(window[0]<window[1])||!Number.isFinite(window[1]-window[0]))return {ok:false,diagnostic:{code:'domain-error',message:'Generated-дослідження потребує непорожнього скінченного вікна параметра.'}};
 const original=(t:number)=>{charge();return runtime.traceValue(prepared,{x:t},{...prepared.limits,maxTimeMs:Math.min(prepared.limits.maxTimeMs,remaining())},{continuous:{site:prepared.site,value:t,symbolic:'x'}});};
 const elements=(t:number)=>{
  const traced=original(t);if(!traced.result.ok)return {traced,values:[]};
  const value=traced.result.value,list=typeof value!=='number'&&value.kind==='list'?value:undefined,
   values=list?list.values: [value],keys=list?list.keys:[JSON.stringify([prepared.id,typeof value==='number'?'scalar':'point'])+'#0'],origins=list?traced.trace.elements:typeof value==='number'?[traced.trace.scalar!]:[traced.trace.point!];
  if(!origins||origins.length!==values.length||origins.some(tree=>tree===undefined))throw new MathFailure('invalid-type','Generated-гілка не має вихідних операцій.');
  return {traced,values:values.map((value,i)=>{if(typeof value!=='number'&&value.kind!=='point')throw new MathFailure('invalid-type','Generated-крива потребує чисел або точок.');return {key:keys[i],point:typeof value!=='number',coordinates:typeof value==='number'?[t,value] as const:value.coordinates,origin:origins[i]};})};
 };
 try{
  if(query.spatial)throw new MathFailure('invalid-type','Змінився простір джерела generated-точки.');
  if(query.branches&&query.branches[sourceIndex]===null)throw new MathFailure('invalid-type','Generated-точка потребує stable key джерела.');
  if(query.mode==='trace'&&!query.cursor){
   if(!query.parameter)throw new MathFailure('invalid-type','Для generated-кривої введіть native параметр.');
   if(query.x!<window[0]||query.x!>window[1])throw new MathFailure('domain-error','Параметр поза межами generated-кривої.');
   const found=elements(query.x!);if(!found.traced.result.ok)return found.traced.result;
   for(const value of found.values){if(query.branches&&value.key!==query.branches[sourceIndex])continue;if(points.length>=64||meter.vertices>=meter.limits.maxVertices){partial=true;break;}meter.vertices++;points.push({kind:'trace',parameter:query.x!,coordinates:value.coordinates,branches:[value.key]});}
  }else{
   const stack=[{a:window[0],b:window[1],depth:0}];
   while(stack.length){await pause();check();if(++visited>meter.limits.maxIntervals){partial=true;break;}
    const {a,b,depth}=stack.pop()!,mid=a/2+b/2,found=elements(mid),trace=found.traced.trace,
     guard:RealAst=trace.guards.length?['And',...trace.guards]:'True',checked:RealAst=['Restrict',trace.checks.length?['WithArguments',...trace.checks,0]:0,guard],validity=createDomainAnalysis(checked,check,prepared.limits).enclose({xMin:a,xMax:b,xMinClosed:true,xMaxClosed:true}).domain;
    if(validity==='invalid'||!found.traced.result.ok&&validity==='valid'&&trace.domainFailure)continue;
    if(found.traced.result.ok&&validity==='valid'){
     for(const element of found.values){
      if(query.branches&&element.key!==query.branches[sourceIndex])continue;
      const actual:RealAst=element.point?element.origin:['Point','x',element.origin],
       coordinates=[0,1].map(axis=>parameterizeX(['Restrict',trace.checks.length?['WithArguments',...trace.checks,['Coordinate',actual,axis]]:['Coordinate',actual,axis],guard])) as unknown as readonly [RealAst,RealAst];
      validateRealAst(['WithArguments',...coordinates],prepared.limits,performance.now()+remaining());
      if(members.length>=meter.limits.maxIntervals)throw new MathFailure('operation-budget','Забагато generated-гілок для дослідження.');
      members.push({key:element.key,curve:{...prepared,kind:'parametric-curve',parameter:'t',symbols:['t'],interval:[a,b],coordinates,rawAst:['WithArguments',...coordinates]}});
     }
     continue;
    }
    if(!found.traced.result.ok)issue(found.traced.result.diagnostic);
    if(depth>=meter.limits.maxDepth||!(a<mid&&mid<b)||b-a<=1e-12){partial=true;continue;}
    stack.push({a:mid,b,depth:depth+1},{a,b:mid,depth:depth+1});
   }
   for(const member of members){
    await pause();check();const branches=other?sourceIndex===0?[member.key,null]:[null,member.key]:[member.key],local={...query,branches:undefined,interval:undefined,secondInterval:undefined,parameter:true as const},
     familyBranches=query.branches?.map((key,i)=>i===sourceIndex?null:key),familyQuery={...local,branches:familyBranches?.some(key=>key!==null)?familyBranches:undefined},
     outcome=other?.kind==='generated-curve'?await inspectGenerated(other,{...local,branches:query.branches,...(query.interval?{interval:query.interval}:{}),...(query.secondInterval?{secondInterval:query.secondInterval}:{})},meter,cancelled,member.curve,sourceIndex===0?1:0)
      :other?.kind==='curve-family'?await inspectFamily(sourceIndex===0?member.curve:other,sourceIndex===0?other:member.curve,familyQuery,meter,cancelled)
      :other&&(other.kind==='parametric-curve'||other.kind==='polar-curve')?await inspectParametricPair(sourceIndex===0?member.curve:other,sourceIndex===0?other:member.curve,{...local,...(sourceIndex===1&&query.interval?{interval:query.interval}:{}),...(query.secondInterval?{secondInterval:query.secondInterval}:{})},meter,cancelled)
      :other&&(other.kind==='implicit-curve'||other.kind==='inequality')?await inspectImplicit(other,local,meter,cancelled,member.curve):await inspectParametric(member.curve,local,meter,cancelled,other as FeatureInput|undefined);
    if(!outcome)return;if(!outcome.ok){partial=true;issue(outcome.diagnostic);continue;}if(outcome.value.status!=='complete')partial=true;outcome.value.diagnostics.forEach(issue);
    for(const point of outcome.value.points){
     const actualBranches=point.branches?point.branches.map((key,i)=>i===sourceIndex?member.key:key):branches;
     if(query.branches&&!sameFeatureBranches(actualBranches,query.branches)){partial=true;continue;}
     const t=sourceIndex===1&&outcome.value.secondParameterDomain?point.otherParameter!:point.parameter!,original=elements(t),match=original.values.find(value=>value.key===member.key);
     if(!match||match.coordinates.some((value,i)=>Math.abs(value-point.coordinates[i])>1e-8)){partial=true;continue;}
     if(points.some(old=>old.kind===point.kind&&JSON.stringify(old.branches)===JSON.stringify(actualBranches)&&(old.bracket&&point.bracket?old.bracket[0]<=point.bracket[1]&&point.bracket[0]<=old.bracket[1]:old.parameter===point.parameter)&&(old.otherBracket&&point.otherBracket?old.otherBracket[0]<=point.otherBracket[1]&&point.otherBracket[0]<=old.otherBracket[1]:old.otherParameter===point.otherParameter)))continue;
     if(points.length>=64){partial=true;break;}points.push({...point,branches:actualBranches});
    }
   }
   if(query.mode==='trace'&&query.cursor&&points.length){const cursor=displayPoint(query.cursor,query.viewport),view=displayViewport(query.viewport),sx=query.viewport.width/(view.xMax-view.xMin),sy=query.viewport.height/(view.yMax-view.yMin),distance=(p:InspectedPoint)=>{const value=displayPoint(p.coordinates,query.viewport);return Math.hypot((value[0]-cursor[0])*sx,(value[1]-cursor[1])*sy);};points.sort((a,b)=>distance(a)-distance(b));points.splice(1);}
  }
 }catch(error){if(cancelled())return;if(!(error instanceof MathFailure))throw error;partial=true;issue(error.diagnostic);}
 if(partial&&!diagnostics.length)issue({code:'domain-error',message:'Є непідтверджені generated-гілки у вікні параметра.',reason:'feature-resolution'});
 const paired=otherIsParametric,otherWindow=otherGeneratedWindow??(paired?[Math.max(paired.interval[0],(sourceIndex===1?query.interval:query.secondInterval)?.[0]??-Infinity),Math.min(paired.interval[1],(sourceIndex===1?query.interval:query.secondInterval)?.[1]??Infinity)] as const:undefined),domain=(paired||otherGeneratedWindow)&&sourceIndex===1?otherWindow!:window,secondDomain=paired||otherGeneratedWindow?sourceIndex===1?window:otherWindow:undefined;
 if(!(domain[0]<domain[1])||!domain.every(Number.isFinite)||secondDomain&&(!(secondDomain[0]<secondDomain[1])||!secondDomain.every(Number.isFinite)))return {ok:false,diagnostic:{code:'domain-error',message:'Збережений native інтервал перетину став порожнім.'}};
 return {ok:true,value:{query,family:true,parameterDomain:domain,...(secondDomain?{secondParameterDomain:secondDomain}:{}),status:partial?'partial':'complete',points:points.sort((a,b)=>a.coordinates[0]-b.coordinates[0]),diagnostics}};
}
