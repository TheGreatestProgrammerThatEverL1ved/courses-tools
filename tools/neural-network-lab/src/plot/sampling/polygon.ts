import type {CalculatorRow} from '../../calculator/dependencies.ts';
import type {NumericPolygon,Limits,RealAst} from '../../math/contract.ts';
import type {SamplingMeter} from './explicit.ts';
import {clipChord,clipCrossing} from '../clip.ts';
import {sampleParametric} from './parametric.ts';
import {SAMPLING_POLICY} from './contract.ts';
import type {PlotViewport,Point,SampledCurve,SamplingControl,GapReason} from './contract.ts';
/** Polygon interiors are clipped in raw coordinates; each resulting straight
 * edge uses the same certified display-space sampler as parametric curves.
 * Real boundaries are sampled separately, so clipping never adds an outline. */
export async function samplePolygon(p:CalculatorRow&NumericPolygon&{readonly limits:Limits},v:PlotViewport,meter:SamplingMeter,control:SamplingControl={}):Promise<SampledCurve>{
 const start=performance.now(),before={evaluations:meter.evaluations,vertices:meter.vertices};
 let stopped:GapReason|undefined,yields=0,depth=0;
 const check=()=>{if(control.cancelled?.()){stopped='cancelled';return false;}if(performance.now()-meter.start>=meter.limits.maxTimeMs){stopped='time';return false;}return true;};
 let vertices:readonly Point[]=p.vertices;
 for(const [axis,bound,lower] of [[0,v.xMin,true],[0,v.xMax,false],[1,v.yMin,true],[1,v.yMax,false]] as const){
  const out:Point[]=[];
  for(let i=0;i<vertices.length;i++){
   if(!check())break;
   const a=vertices[i],b=vertices[(i+1)%vertices.length],insideA=lower?a[axis]>=bound:a[axis]<=bound,insideB=lower?b[axis]>=bound:b[axis]<=bound;
   if(insideA)out.push(a);if(insideA!==insideB)out.push(clipCrossing(a,b,axis,bound));
  }
  vertices=out;
 }
 const interpolate=(a:number,b:number):RealAst=>a===b?a:Number.isFinite(b-a)?['Add',a,['Multiply',b-a,'t']]:['Add',['Multiply',a,['Subtract',1,'t']],['Multiply',b,'t']];
 const edge=async(a:Point,b:Point):Promise<readonly (readonly Point[])[]>=>{
  if(!check())return [];
  const coordinates=[interpolate(a[0],b[0]),interpolate(a[1],b[1])] as const;
  const result=await sampleParametric({...p,kind:'parametric-curve',coordinates,rawAst:['WithArguments',...coordinates],interval:[0,1],parameter:'t',symbols:[],dependencies:[]},v,meter,control);
  yields+=result.stats.yields;depth=Math.max(depth,result.stats.depth);
  if(result.status!=='sampled')stopped=result.status==='cancelled'?'cancelled':result.gaps.find(g=>g.reason!=='domain'&&g.reason!=='offscreen')?.reason??'unresolved';
  // Preserve exact authored/clipped endpoints, within Float64 interpolation
  // rounding, so one polygon remains exactly closed on the wire.
  return result.segments.map((path,i)=>path.map((point,j)=>i===0&&j===0?a:i===result.segments.length-1&&j===path.length-1?b:point));
 };
 const fill:Point[]=[],boundary:Point[][]=[];
 if(!p.degenerate&&vertices.length>=3)for(let i=0;i<vertices.length&&!stopped;i++){
  const paths=await edge(vertices[i],vertices[(i+1)%vertices.length]);
  if(paths.length!==1){stopped??='unresolved';break;}
  fill.push(...(i?paths[0].slice(1):paths[0]));
 }
 // Never draw an incomplete fill as a closed polygon.
 if(stopped)fill.length=0;
 if(!stopped)for(let i=0;i<p.vertices.length&&!stopped;i++){
  const clipped=clipChord(p.vertices[i],p.vertices[(i+1)%p.vertices.length],v);
  if(clipped)boundary.push(...(await edge(...clipped)).map(path=>[...path]));
 }
 const cancelled=stopped==='cancelled',segments=cancelled?[]:p.degenerate?boundary:fill.length?[fill]:[],boundaries=cancelled||p.degenerate?[]:boundary;
 const count=[...segments,...boundaries].reduce((n,path)=>n+path.length,0),charged=meter.vertices-before.vertices;
 if(count>charged)meter.vertices+=count-charged;
 if(meter.vertices>meter.limits.maxVertices){stopped='vertices';segments.length=0;boundaries.length=0;}
 const partial=!!stopped;
 return {topology:p.degenerate?'path':'region',...(p.degenerate?{}:{boundarySegments:boundaries,boundary:'inclusive' as const}),status:cancelled?'cancelled':partial?'budget-exhausted':'sampled',segments,
  gaps:partial?[{xMin:v.xMin,xMax:v.xMax,reason:stopped!}]:[],diagnostics:[],stats:{evaluations:meter.evaluations-before.evaluations,vertices:[...segments,...boundaries].reduce((n,path)=>n+path.length,0),depth,yields,elapsedMs:performance.now()-start},tolerancePx:SAMPLING_POLICY.tolerancePx};
}
