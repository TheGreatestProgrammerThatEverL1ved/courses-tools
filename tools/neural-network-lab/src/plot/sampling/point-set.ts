import type {NumericList,Result,Limits,RealAst,Diagnostic} from '../../math/contract.ts';
import type {SampledCurve,Point,PlotViewport,GapReason} from './contract.ts';
import type {SamplingMeter} from './explicit.ts';
import type {CalculatorRow} from '../../calculator/dependencies.ts';
import {clipChord} from '../clip.ts';
import {sampleParametric} from './parametric.ts';
/** The set is atomic; optional raw straight connections use the same bounded
 * display-space sampler as polygons, including clipping on logarithmic axes. */
export async function samplePointSet(list:CalculatorRow&NumericList&{readonly limits:Limits},viewport:PlotViewport,meter:SamplingMeter,cancelled:()=>boolean):Promise<Result<SampledCurve>>{
 const start=performance.now(),before=meter.evaluations,n=list.values.length;
 if(list.elementType!=='point'&&list.elementType!=='empty')return {ok:false,diagnostic:{code:'invalid-type',message:'Набір має містити лише точки.'}};
 if(cancelled()||performance.now()-meter.start>=meter.limits.maxTimeMs||meter.evaluations+n>meter.limits.maxEvaluations||meter.vertices+n>meter.limits.maxVertices)return {ok:false,diagnostic:{code:'operation-budget',message:'Вичерпано бюджет побудови набору точок.'}};
 const connectionPairs:(readonly [string,string])[]=[],segments:Point[][]=[],connections:Point[][]=[],diagnostics:Diagnostic[]=[];
 for(const value of list.values){if(cancelled()||performance.now()-meter.start>=meter.limits.maxTimeMs)return {ok:false,diagnostic:{code:'operation-budget',message:'Побудову набору точок перервано.'}};if(typeof value==='number'||value.kind!=='point')return {ok:false,diagnostic:{code:'invalid-type',message:'Потрібна точка.'}};segments.push([value.coordinates]);}
 meter.evaluations+=n;meter.vertices+=n;let stopped:GapReason|undefined,yields=0,depth=0;
 const interpolate=(a:number,b:number):RealAst=>a===b?a:Number.isFinite(b-a)?['Add',a,['Multiply',b-a,'t']]:['Add',['Multiply',a,['Subtract',1,'t']],['Multiply',b,'t']];
 if(list.connectPoints)for(let i=1;i<segments.length;i++){
  if(cancelled()){stopped='cancelled';break;}
  if(list.slots&&list.slots.positions[i]!==list.slots.positions[i-1]+1)continue;
  const a=segments[i-1][0],b=segments[i][0];if(a[0]===b[0]&&a[1]===b[1])continue;
  const clipped=clipChord(a,b,viewport);if(!clipped)continue;
  const coordinates=[interpolate(clipped[0][0],clipped[1][0]),interpolate(clipped[0][1],clipped[1][1])] as const;
  const edge=await sampleParametric({...list,kind:'parametric-curve',parameter:'t',interval:[0,1],coordinates,rawAst:['WithArguments',...coordinates],symbols:[],dependencies:[]},viewport,meter,{cancelled});
  for(const d of edge.diagnostics)if(diagnostics.length<8&&!diagnostics.some(old=>old.code===d.code&&old.reason===d.reason))diagnostics.push(d);
  connections.push(...edge.segments.map(path=>[...path]));connectionPairs.push(...edge.segments.map(()=>[list.keys[i-1],list.keys[i]] as const));yields+=edge.stats.yields;depth=Math.max(depth,edge.stats.depth);
  if(edge.status!=='sampled'){stopped=edge.status==='cancelled'?'cancelled':edge.gaps.find(g=>g.reason!=='domain'&&g.reason!=='offscreen')?.reason??'unresolved';break;}
 }
 if(stopped==='cancelled'){segments.length=0;connections.length=0;connectionPairs.length=0;}
 return {ok:true,value:{topology:'points',elementKeys:stopped==='cancelled'?[]:list.keys,...(list.slots?{elementPositions:stopped==='cancelled'?[]:list.slots.positions}:{}),...(list.connectPoints?{connectionSegments:connections,connectionPairs}:{}),status:stopped==='cancelled'?'cancelled':stopped?['time','evaluations','vertices','intervals'].includes(stopped)?'budget-exhausted':'unresolved':'sampled',segments,
  gaps:stopped?[{xMin:viewport.xMin,xMax:viewport.xMax,reason:stopped}]:[],diagnostics,stats:{evaluations:meter.evaluations-before,vertices:[...segments,...connections].reduce((n,path)=>n+path.length,0),depth,yields,elapsedMs:performance.now()-start},tolerancePx:.5}};
}
