import type { PreparedSpatialCurve } from '../../calculator/dependencies.ts';
import { createRealRuntime } from '../../math/runtime.ts';
import type { RealAst, Diagnostic } from '../../math/contract.ts';
import { displayViewport, displayPoint, worldPoint } from '../coordinates/transform.ts';
import { createDomainAnalysis } from './domain.ts';
import {regionCondition} from '../../math/region-condition.ts';
import {linearRegion} from './linear-region.ts';
import {cornerPolynomialSign} from './corner-sign.ts';
import { isViewport, SAMPLING_POLICY } from './contract.ts';
import type { PlotViewport, Point, SampledCurve, SamplingControl, RawCurveEnclosure, SamplingRange } from './contract.ts';
import { slopeErrorBound } from './explicit.ts';
import type { SamplingMeter } from './explicit.ts';
class Stop extends Error {readonly reason:'time'|'evaluations'|'vertices'|'intervals'|'cancelled';constructor(reason:Stop['reason']){super(reason);this.reason=reason;}}
type Cell={a:number;b:number;c:number;d:number;depth:number};
/** Bounded interval subdivision and residual-checked contour roots. Ambiguous
 * cells remain explicit gaps; no corner-sign guess joins a saddle or a pole. */
export async function sampleImplicit(prepared:PreparedSpatialCurve,v:PlotViewport,meter:SamplingMeter,control:SamplingControl={}):Promise<SampledCurve>{
 if(!isViewport(v))throw new RangeError('Некоректний viewport.');
 const runtime=createRealRuntime(),d=displayViewport(v),start=performance.now(),before={evaluations:meter.evaluations,vertices:meter.vertices};
 const regions=prepared.kind==='inequality',regionAst=regions?regionCondition(prepared.rawAst):prepared.rawAst,paths:Point[][]=[],fills:Point[][]=[],boundaryKinds:('strict'|'inclusive')[]=[],diagnostics:Diagnostic[]=[];
 let unresolved=false,stopped:Stop['reason']|undefined,yields=0,maxDepth=0,chunk=performance.now(),chunkEvaluations=meter.evaluations,work=0;
 const ranges:Record<string,SamplingRange>={y:[v.yMin,v.yMax]};
 const check=()=>{if(control.cancelled?.())throw new Stop('cancelled');if(performance.now()-meter.start>=meter.limits.maxTimeMs)throw new Stop('time');};
 const yieldChunk=async()=>{if(performance.now()-chunk>=meter.limits.maxChunkMs||meter.evaluations-chunkEvaluations>=meter.limits.maxChunkEvaluations){await new Promise<void>(resolve=>setTimeout(resolve,0));yields++;chunk=performance.now();chunkEvaluations=meter.evaluations;check();}};
 const diagnostic=(message:string)=>{unresolved=true;if(!diagnostics.length)diagnostics.push({code:'domain-error',message,reason:'ambiguous-geometry'});};
 const scalarTree=(ast:RealAst):RealAst=>{
  if(!Array.isArray(ast))throw Error('invalid-inequality');
  const [op,...args]=ast;
  if(op==='Greater'||op==='GreaterEqual')return ['Subtract',args[0],args[1]];
  if(op==='Less'||op==='LessEqual')return ['Subtract',args[1],args[0]];
  throw Error('compound-inequality');
 };
 // A region can have multiple primitive boundaries; min/max combines their
 // signs without making the boolean runtime accept numeric truthiness.
 interface Field {evaluate(p:Point):number|undefined;enclose(lo:number,hi:number):RawCurveEnclosure&{tree?:RealAst};boundary(p:Point):'strict'|'inclusive'}
 const fields=(ast:RealAst):Field=>{
  if(regions&&Array.isArray(ast)&&['Less','LessEqual','Greater','GreaterEqual'].includes(ast[0])&&ast.length>3)return fields(['And',...(ast as readonly RealAst[]).slice(2).map((b,i)=>[ast[0],ast[i+1],b] as RealAst)]);
  if(regions&&Array.isArray(ast)&&(ast[0]==='And'||ast[0]==='Or')){
   const children=(ast as readonly RealAst[]).slice(1).map(a=>fields(a)),minimum=ast[0]==='And';
   return {boundary(p){const values=children.map(c=>c.evaluate(p)),nearest=Math.min(...values.map(v=>Math.abs(v??Infinity))),active=children.filter((_,i)=>Math.abs(values[i]??Infinity)<=nearest+1e-12).map(c=>c.boundary(p));return minimum?(active.includes('strict')?'strict':'inclusive'):(active.includes('inclusive')?'inclusive':'strict');},evaluate(p){const values=children.map(c=>c.evaluate(p));if(values.some(x=>x===undefined))return;return minimum?Math.min(...values as number[]):Math.max(...values as number[]);},
    enclose(lo,hi){const all=children.map(c=>c.enclose(lo,hi));if(all.every(c=>c.domain==='valid')){const active=all.find((candidate,i)=>all.every((other,j)=>i===j||(minimum?candidate.range[1]<=other.range[0]:candidate.range[0]>=other.range[1])));if(active)return active;}return {domain:all.every(c=>c.domain==='valid')?'valid':'uncertain',range:[(minimum?Math.min:Math.max)(...all.map(c=>c.range[0])),(minimum?Math.min:Math.max)(...all.map(c=>c.range[1]))],slope:[-Infinity,Infinity]};}};
  }
  const tree=regions?scalarTree(ast):ast,analysis=createDomainAnalysis(tree,check,prepared.limits,ranges),expression={source:prepared.source,rawAst:tree,symbols:prepared.symbols};
  return {boundary(){return Array.isArray(ast)&&(ast[0]==='Less'||ast[0]==='Greater')?'strict':'inclusive';},evaluate(p){check();if(meter.evaluations>=meter.limits.maxEvaluations)throw new Stop('evaluations');meter.evaluations++;const value=runtime.evaluate(expression,{x:p[0],y:p[1]},{...prepared.limits,maxTimeMs:Math.max(1,Math.min(prepared.limits.maxTimeMs,Math.floor(meter.limits.maxTimeMs-(performance.now()-meter.start))))});if(value.ok)return value.value;if(diagnostics.length<8&&!diagnostics.some(d=>d.code===value.diagnostic.code&&d.reason===value.diagnostic.reason))diagnostics.push(value.diagnostic);},
   enclose(lo,hi){return {...analysis.enclose({xMin:lo,xMax:hi,xMinClosed:true,xMaxClosed:true}),tree};}};
 };
 let field:Field;
 try{field=fields(regionAst);}catch{return {topology:regions?'region':'path',...(regions?{boundary:'inclusive' as const}:{}),status:'unresolved',segments:[],gaps:[{xMin:v.xMin,xMax:v.xMax,reason:'unresolved'}],diagnostics:[{code:'unsupported-node',message:'Ця складена область ще не має безпечної числової геометрії.'}],stats:{evaluations:0,vertices:0,depth:0,yields:0,elapsedMs:0},tolerancePx:SAMPLING_POLICY.tolerancePx};}
  const baseProof=regions&&Array.isArray(regionAst)&&['Less','LessEqual','Greater','GreaterEqual'].includes(regionAst[0])&&regionAst.length===3?scalarTree(regionAst):!regions?prepared.rawAst:undefined;
  const unwrap=(node:RealAst):RealAst=>Array.isArray(node)&&node[0]==='Delimiter'&&node.length===2?unwrap(node[1]):node;
  const literal=(value:RealAst)=>typeof value==='number'?value:typeof value==='object'&&!Array.isArray(value)&&'num'in value?Number(value.num):NaN;
  // For the ordinary circle, the outside corner at a tangency is the
  // nearest point of the cell to the center. This avoids subdividing a
  // proven isolated touch just because interval widening straddles zero.
  const circleCenter=(tree:RealAst|undefined)=>{
    if(!Array.isArray(tree)||tree[0]!=='Subtract'||tree.length!==3)return;
    const radiusSecond=Number.isFinite(literal(tree[2])),sign=radiusSecond?1:-1;
    if(!Number.isFinite(literal(tree[radiusSecond?2:1])))return;
    const squares=unwrap(tree[radiusSecond?1:2]);
    if(!Array.isArray(squares)||squares[0]!=='Add'||squares.length!==3)return;
    const center=new Map<string,number>();
    for(const square of [squares[1],squares[2]]){
      if(!Array.isArray(square)||square[0]!=='Power'||square.length!==3||square[2]!==2)return;
      const term=unwrap(square[1]),axis=Array.isArray(term)?term[1]:term;
      if(axis!=='x'&&axis!=='y'||center.has(axis))return;
      if(!Array.isArray(term))center.set(axis,0);
      else {
        const offset=literal(term[2]);
        if(term.length!==3||term[0]!=='Add'&&term[0]!=='Subtract'||!Number.isFinite(offset))return;
        center.set(axis,term[0]==='Add'?-offset:offset);
      }
    }
    return {x:center.get('x')!,y:center.get('y')!,sign};
  };
  const circle=circleCenter(baseProof);
 const swappedRanges:Record<string,SamplingRange>={x:[v.xMin,v.xMax]},yAnalysis=baseProof?createDomainAnalysis(baseProof,check,prepared.limits,swappedRanges,'y'):undefined;
 const bool=regions?createDomainAnalysis(['Which',regionAst,1,'True',0],check,prepared.limits,ranges):undefined;
 const pathKeys=new Set<string>();
 const add=(target:Point[][],points:Point[])=>{if(target===paths){const key=points.map(p=>p.join(',')).sort().join('|');if(pathKeys.has(key))return;pathKeys.add(key);if(regions)boundaryKinds.push(field.boundary([points[0][0]/2+points[1][0]/2,points[0][1]/2+points[1][1]/2]));}if(meter.vertices+points.length>meter.limits.maxVertices)throw new Stop('vertices');meter.vertices+=points.length;target.push(points);};
 const toWorld=(x:number,y:number):Point=>worldPoint([x,y],v);
 const cache=new Map<string,number|undefined>();
 const value=(p:Point)=>{const key=p.join(',');if(cache.has(key))return cache.get(key);const result=field.evaluate(p);cache.set(key,result);return result;};
 const rootUncached=async(a:Point,b:Point,fa:number,fb:number):Promise<Point|undefined>=>{
  if(fa===0)return a;if(fb===0)return b;
  if(Math.sign(fa)===Math.sign(fb))return;
  const threshold=1e-10*Math.max(Number.MIN_VALUE,Math.min(1,Math.max(Math.abs(fa),Math.abs(fb))));
  let best:Point|undefined,bestResidual=Infinity;
  for(let i=0;i<48;i++){
   let t=fa/(fa-fb);if(!(t>0&&t<1))t=.5;
   const p:Point=[a[0]*(1-t)+b[0]*t,a[1]*(1-t)+b[1]*t];if(p[0]===a[0]&&p[1]===a[1]||p[0]===b[0]&&p[1]===b[1])break;
   const f=value(p);await yieldChunk();if(f===undefined)return;
   if(Math.abs(f)<bestResidual){best=p;bestResidual=Math.abs(f);}if(Math.abs(f)<=threshold)return p;
   if(Math.sign(f)===Math.sign(fa)){a=p;fa=f;}else {b=p;fb=f;}
  }
  return bestResidual<=threshold?best:undefined;
 };
 const roots=new Map<string,Point|false>();
 const root=async(a:Point,b:Point,fa:number,fb:number)=>{const key=[a.join(','),b.join(',')].sort().join('|');if(roots.has(key))return roots.get(key)||undefined;const p=await rootUncached(a,b,fa,fb);roots.set(key,p??false);return p;};
 const stack:Cell[]=[{a:d.xMin,b:d.xMax,c:d.yMin,d:d.yMax,depth:0}];
 try{
  await new Promise<void>(resolve=>setTimeout(resolve,0));yields++;
  if(regions){const affine=linearRegion(regionAst,v,prepared.limits,{check,work(){if(++work>meter.limits.maxIntervals*8)throw new Stop('intervals');},value,test(p){check();if(meter.evaluations>=meter.limits.maxEvaluations)throw new Stop('evaluations');meter.evaluations++;const result=runtime.evaluateCondition({source:prepared.source,rawAst:regionAst,symbols:prepared.symbols},{x:p[0],y:p[1]},{...prepared.limits,maxTimeMs:Math.max(1,Math.min(prepared.limits.maxTimeMs,Math.floor(meter.limits.maxTimeMs-(performance.now()-meter.start))))});return result.ok?result.value:undefined;},boundary:field.boundary});if(affine){for(const path of affine.paths)add(paths,path);for(const fill of affine.fills)add(fills,fill);stack.length=0;}}
  while(stack.length){
   check();await yieldChunk();if(++work>meter.limits.maxIntervals*8)throw new Stop('intervals');
   const c=stack.pop()!;maxDepth=Math.max(maxDepth,c.depth);
   const corners=[toWorld(c.a,c.c),toWorld(c.b,c.c),toWorld(c.b,c.d),toWorld(c.a,c.d)];
   ranges.y=[corners[0][1],corners[2][1]];
   if(regions){const known=bool!.enclose({xMin:corners[0][0],xMax:corners[2][0],xMinClosed:true,xMaxClosed:true});if(known.domain==='valid'&&known.range[0]===0&&known.range[1]===0)continue;if(known.domain==='valid'&&known.range[0]===1&&known.range[1]===1){add(fills,[...corners,corners[0]]);continue;}}
   const e=field.enclose(corners[0][0],corners[2][0]);
   if(e.domain==='invalid'||e.domain==='valid'&&(regions?e.range[1]<0:e.range[0]>0||e.range[1]<0))continue;
   const px=(c.b-c.a)/(d.xMax-d.xMin)*v.width,py=(c.d-c.c)/(d.yMax-d.yMin)*v.height;
   const x=c.a/2+c.b/2,y=c.c/2+c.d/2,center=toWorld(x,y);
   const canSplit=c.depth<meter.limits.maxDepth&&x!==c.a&&x!==c.b&&y!==c.c&&y!==c.d;
   const subdivide=()=>{stack.push({a:x,b:c.b,c:y,d:c.d,depth:c.depth+1},{a:c.a,b:x,c:y,d:c.d,depth:c.depth+1},{a:x,b:c.b,c:c.c,d:y,depth:c.depth+1},{a:c.a,b:x,c:c.c,d:y,depth:c.depth+1});};
   if((Math.max(px,py)>6||e.domain!=='valid')&&canSplit){subdivide();continue;}
   if(e.domain!=='valid'){diagnostic('Неуточнені клітинки: область визначення або числова геометрія неоднозначні.');continue;}
   const fs=corners.map(value),fc=value(center);
   if(fs.some(f=>f===undefined)||fc===undefined){if(canSplit){subdivide();continue;}diagnostic('Числова відмова на межі області.');continue;}
   const all=[...fs,fc] as number[];
   if(all.every(f=>f===0)){diagnostic('Рівняння нульове в цілій клітинці; однозначної лінії немає.');continue;}
   if(all.every(f=>f<0)||all.every(f=>f>0)){
    if(canSplit){subdivide();continue;}diagnostic('Можлива дотична або мала компонента без визначеної топології.');continue;
   }
   const localPaths:Point[][]=[],localFills:Point[][]=[];let failed=false;
   for(let i=0;i<4;i++){
    const tri=[corners[i],corners[(i+1)%4],center],f=[fs[i]!,fs[(i+1)%4]!,fc],crossings:Point[]=[],polygon:Point[]=[];
    for(let j=0;j<3;j++){
     const k=(j+1)%3;if(regions&&f[j]>=0)polygon.push(tri[j]);
     if(f[j]===0)crossings.push(tri[j]);
     if(f[j]*f[k]<0||Math.sign(f[j])!==Math.sign(f[k])&&f[j]!==0&&f[k]!==0){const p=await root(tri[j],tri[k],f[j],f[k]);if(!p){failed=true;break;}crossings.push(p);if(regions)polygon.push(p);}
    }
    const unique=crossings.filter((p,j)=>crossings.findIndex(q=>p[0]===q[0]&&p[1]===q[1])===j);
    if(unique.length===2)localPaths.push(unique);else if(unique.length>2)failed=true;
    if(regions&&polygon.length>=3)localFills.push([...polygon,polygon[0]]);
   }
   // Residual on the chord midpoint rejects false crossings and requests more
   // resolution when curvature is large relative to this cell's field scale.
    const proofTree=e.tree??baseProof;
    if(!failed&&!localPaths.length&&!localFills.length&&all.some(f=>f===0)){
      const zeroes=all.flatMap((f,i)=>f===0?[i]:[]),index=zeroes[0],sign=Math.sign(all.find(f=>f!==0)??0);
      let cornerOnly=false;
      if(proofTree&&index<4&&zeroes.length===1&&all.every(f=>f===0||Math.sign(f)===sign)){
        const [zx,zy]=corners[index],sx=index===0||index===3?1:-1,sy=index<2?1:-1;
        swappedRanges.x=[corners[0][0],corners[2][0]];
        const fy=(proofTree===baseProof?yAnalysis!:createDomainAnalysis(proofTree,check,prepared.limits,swappedRanges,'y')).enclose({xMin:corners[0][1],xMax:corners[2][1],xMinClosed:true,xMaxClosed:true});
        const monotone=(range:SamplingRange,direction:number)=>direction>0?range[0]>0:range[1]<0;
        const cornerSign=cornerPolynomialSign(proofTree,[zx,zy]);
        cornerOnly=(cornerSign===0||cornerSign===sign)&&((
          fy.domain==='valid'&&monotone(e.slope,sign*sx)&&monotone(fy.slope,sign*sy)
        )||!!circle&&sign===circle.sign&&(zx-circle.x)*sx>=0&&(zy-circle.y)*sy>=0);
      }
      if(!cornerOnly){
        if(canSplit){subdivide();continue;}
        diagnostic('Кутовий нуль не виключає прихованого контуру або області.');
        continue;
      }
    }
   if(regions&&!proofTree&&(localPaths.length||localFills.length)){if(canSplit&&Math.max(px,py)>.25){subdivide();continue;}diagnostic('Складена межа не має однозначного interval-сертифіката в цій клітинці.');continue;}
   if(proofTree&&(localPaths.length||regions&&localFills.length&&e.range[0]<0)){
    swappedRanges.x=[corners[0][0],corners[2][0]];
    const fy=(proofTree===baseProof?yAnalysis!:createDomainAnalysis(proofTree,check,prepared.limits,swappedRanges,'y')).enclose({xMin:corners[0][1],xMax:corners[2][1],xMinClosed:true,xMaxClosed:true});
    const normal=(r:SamplingRange)=>r[0]>0?r[0]:r[1]<0?-r[1]:0;
    const normals=[normal(e.slope),normal(fy.slope)],scales=[v.width/(d.xMax-d.xMin),v.height/(d.yMax-d.yMin)];
    // A zero probe can otherwise hide another negative component inside a
    // nominally filled triangle. Bound that whole uncertainty band as well.
    if(regions&&localFills.length&&!localPaths.length&&Math.min(...normals.map((n,i)=>n>0?-e.range[0]/n*scales[i]*(v.coordinates?.[i===0?'x':'y'].scale==='log'?1/(Math.LN10*corners[0][i]):1):Infinity))>.25)failed=true;
    for(const path of localPaths){
      const [a,b]=path;
      const da=displayPoint(a,v),db=displayPoint(b,v);
      const axis=(i:0|1):RealAst=>{const line:RealAst=['Add',da[i],['Multiply','x',db[i]-da[i]]];return v.coordinates?.[i===0?'x':'y'].scale==='log'?['Exp',['Multiply',Math.LN10,line]]:line;};
      const substitute=(node:RealAst):RealAst=>node==='x'?axis(0):node==='y'?axis(1):Array.isArray(node)?[node[0],...(node as readonly RealAst[]).slice(1).map(substitute)] as RealAst:node;
      const tree=substitute(proofTree),chord=createDomainAnalysis(tree,check,prepared.limits).enclose({xMin:0,xMax:1,xMinClosed:true,xMaxClosed:true});
      const log=v.coordinates?.x.scale==='log'||v.coordinates?.y.scale==='log';
      const endpoint=(t:number,p:Point)=>{if(!log)return value(p);check();if(meter.evaluations>=meter.limits.maxEvaluations)throw new Stop('evaluations');meter.evaluations++;const r=runtime.evaluate({source:prepared.source,rawAst:tree,symbols:['x']},{x:t},{...prepared.limits,maxTimeMs:Math.max(1,Math.min(prepared.limits.maxTimeMs,Math.floor(meter.limits.maxTimeMs-(performance.now()-meter.start))))});return r.ok?r.value:undefined;};
      const fa=endpoint(0,a),fb=endpoint(1,b);
      const bound=chord.domain==='valid'&&fa!==undefined&&fb!==undefined?Math.min(Math.max(Math.abs(chord.range[0]),Math.abs(chord.range[1])),slopeErrorBound(fa,fb,1,chord.slope,0)):Infinity;
      const errors=normals.map((n,i)=>n>0?bound/n*scales[i]*(v.coordinates?.[i===0?'x':'y'].scale==='log'?1/(Math.LN10*corners[0][i]):1):Infinity);
      if(Math.min(...errors)>.25)failed=true;
    }
   }
   for(const path of localPaths){const middle:Point=[path[0][0]/2+path[1][0]/2,path[0][1]/2+path[1][1]/2],f=value(middle);if(f===undefined||Math.abs(f)/Math.max(...all.map(Math.abs),Number.MIN_VALUE)*Math.max(px,py)>.25)failed=true;}
   if(failed){if(canSplit){subdivide();continue;}diagnostic('Не вдалося підтвердити residual або топологію контуру.');continue;}
   for(const path of localPaths)add(paths,path);for(const fill of localFills)add(fills,fill);
   if(performance.now()-chunk>=meter.limits.maxChunkMs){await new Promise<void>(resolve=>setTimeout(resolve,0));yields++;chunk=performance.now();}
  }
 }catch(error){if(!(error instanceof Stop))throw error;stopped=error.reason;}
 const cancelled=stopped==='cancelled',partial=!!stopped||unresolved;
 const strict=(ast:RealAst):boolean=>Array.isArray(ast)&&(ast[0]==='Less'||ast[0]==='Greater'||(ast as readonly RealAst[]).slice(1).some(a=>strict(a)));
 return {topology:regions?'region':'path',...(regions?{boundary:strict(regionAst)?'strict' as const:'inclusive' as const,boundarySegments:cancelled?[]:paths,boundaryKinds:cancelled?[]:boundaryKinds}:{}),status:cancelled?'cancelled':stopped?'budget-exhausted':unresolved?'unresolved':'sampled',segments:cancelled?[]:regions?fills:paths,
  gaps:partial?[{xMin:v.xMin,xMax:v.xMax,reason:stopped??'unresolved'}]:[],diagnostics,
  stats:{evaluations:meter.evaluations-before.evaluations,vertices:cancelled?0:meter.vertices-before.vertices,depth:maxDepth,yields,elapsedMs:performance.now()-start},tolerancePx:SAMPLING_POLICY.tolerancePx};
}
