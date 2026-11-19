import test from 'node:test';
import assert from 'node:assert/strict';
import {createCalculatorRuntime} from '../../src/calculator/dependencies.ts';
import {createRealRuntime} from '../../src/math/runtime.ts';
import {createSnapshotEvaluator} from '../../src/workers/evaluate.ts';
import {isPlotGeometry} from '../../src/workers/protocol.ts';
import {createSamplingMeter} from '../../src/plot/sampling/explicit.ts';
import {sampleGeneratedCurve} from '../../src/plot/sampling/generated.ts';
import {createDomainAnalysis} from '../../src/plot/sampling/domain.ts';
import {REAL_LIMITS} from '../../src/math/contract.ts';
import type {RealAst} from '../../src/math/contract.ts';
import type {PlotViewport,SampledCurve,SamplingBudget} from '../../src/plot/sampling/contract.ts';
import {prepareSingleExpressionPaste} from '../../src/calculator/editor/clipboard.ts';
import {createDocumentStore,createEmptyDocument,createMathItem,defaultWorkspaceLayout} from '../../src/state/index.ts';
import {exportPortable,readPortable} from '../../src/persistence/serialize.ts';
import {newWork} from '../../src/persistence/work.ts';
import {defaultCoordinates} from '../../src/plot/coordinates/settings.ts';
const viewport:PlotViewport={xMin:-3,xMax:3,yMin:-3,yMax:5,width:400,height:400};
async function sample(source:string,definitions:{id:string;source:string}[]=[],v=viewport,budget:SamplingBudget={}){
 const out=await createSnapshotEvaluator()({rows:[...definitions,{id:'g',source}],plot:{curves:[{id:'g',source}],viewport:v,budget}},()=>false);
 assert.ok(out?.geometry&&isPlotGeometry(out.geometry),JSON.stringify(out));
 const result=out.geometry.curves[0].result;assert.ok(result.ok&&!('kind' in result.value),JSON.stringify(result));return result.value;
}
const points=(s:SampledCurve)=>s.segments.flat();
const marker=(s:SampledCurve,x:number,y:number,closed:boolean)=>s.markers?.some(m=>m.closed===closed&&Math.abs(m.coordinates[0]-x)<1e-12&&Math.abs(m.coordinates[1]-y)<1e-12);
test('P4 continuous for: bounded descriptor, raw AST and no eager infinite materialization',()=>{
 const runtime=createRealRuntime(),p=runtime.parse('(cos(c),sin(c)) for 0<c<=2*pi');assert.ok(p.ok);assert.deepEqual(p.value.rawAst,['For',['Point',['Cos','c'],['Sin','c']],['Bind','c',['Interval',0,['Multiply',2,'Pi'],'False','True']]]);
 const result=runtime.evaluateValue(p.value);assert.ok(!result.ok&&result.diagnostic.reason==='continuous-interval');
 const r=createCalculatorRuntime(),prepared=r.preparePlot({id:'g',source:'c for -∞<c<∞'});assert.ok(prepared.ok&&prepared.value.kind==='generated-curve');assert.deepEqual(prepared.value.domains.map(d=>[d.min,d.max]),[[-Infinity,Infinity]]);
 const read=r.evaluate([{id:'g',source:'c for -∞<c<∞'}]);assert.ok(read.ok&&read.value.rows[0].result.ok);assert.equal(read.value.rows[0].result.value.kind,'function');
});
test('P4 continuous circle and scalar locus agree with independent geometry',async()=>{
 const circle=await sample('(cos(c),sin(c)) for 0<=c<=2*pi');assert.equal(circle.status,'sampled');assert.ok(points(circle).length>20);for(const [x,y] of points(circle))assert.ok(Math.abs(x*x+y*y-1)<1e-12);assert.ok(marker(circle,1,0,true));
 const parabola=await sample('c^2 for 0<=c<=2');assert.equal(parabola.status,'sampled');for(const [x,y] of points(parabola))assert.ok(Math.abs(y-x*x)<1e-12);assert.ok(marker(parabola,0,0,true)&&marker(parabola,2,4,true));
});
test('P4 interval markers use the one-sided active branch and retain a different included boundary value',async()=>{
 const open=await sample('cases(c>0:1,2) for 0<c<=1');assert.equal(open.status,'sampled');assert.ok(marker(open,0,1,false)&&marker(open,1,1,true));assert.ok(!marker(open,0,2,true));
 const closed=await sample('cases(c>0:1,2) for 0<=c<=1');assert.equal(closed.status,'sampled');assert.ok(marker(closed,0,1,false)&&marker(closed,0,2,true));for(const [,y] of points(closed))assert.equal(y,1);
 const pole=await sample('1/c for 0<c<=1');assert.ok(!pole.markers?.some(m=>m.coordinates[0]===0));assert.ok(points(pole).every(([x,y])=>x>0&&y>0));
});
test('P4 finite binders partition membership without false open markers at artificial cuts',async()=>{
 const generated=await sample('(a,c) for a=[1,2],0<c<a');assert.equal(generated.status,'sampled');assert.equal(generated.markers?.length,4);assert.ok(!marker(generated,2,1,false));
 for(const path of generated.segments){assert.ok(path.every(([x,y])=>x===path[0][0]&&y>=0&&y<=x));}
 const singleton=await sample('(a,c) for a=[1,2],a<=c<=a');assert.equal(singleton.status,'sampled');assert.equal(singleton.segments.length,0);assert.deepEqual(singleton.markers?.map(m=>m.coordinates),[[1,1],[2,2]]);
 for(const source of ['c for 1<c<1','c for 2<=c<=1']){const empty=await sample(source);assert.equal(empty.status,'sampled');assert.equal(points(empty).length,0);assert.equal(empty.markers?.length??0,0);}
});
test('P4 interval scopes generalize definitions without changing global bindings; alias and degrees use normal Worker path',async()=>{
 const definitions=[{id:'b',source:'b=99'},{id:'V',source:'V=(b,b^2)'}],generated=await sample('V for 0<=b<=2',definitions);assert.equal(generated.status,'sampled');for(const [x,y] of points(generated))assert.ok(Math.abs(y-x*x)<1e-12);
 const alias=await sample('G',[{id:'G',source:'G=(c,c) for 0<c<1'}]);assert.equal(alias.status,'sampled');assert.ok(marker(alias,0,0,false)&&marker(alias,1,1,false));
 const degrees=await sample('(cos(c),sin(c)) for 0<=c<=360',[],{...viewport,coordinates:{...defaultCoordinates,angle:'degrees'}});assert.equal(degrees.status,'sampled');for(const [x,y] of points(degrees))assert.ok(Math.abs(x*x+y*y-1)<1e-12);
});
test('P4 exact open-parameter boundary proofs do not spread through widened arithmetic',()=>{
 const interval={xMin:0,xMax:1,xMinClosed:false,xMaxClosed:false};
 for(const condition of [['Greater','x',0],['Less','x',1],['Not',['GreaterEqual','x',1]],['Not',['LessEqual','x',0]]] as RealAst[]){const result=createDomainAnalysis(['Restrict',1,condition],()=>{},REAL_LIMITS).enclose(interval);assert.equal(result.domain,'valid',JSON.stringify(condition));}
 const uncertain=createDomainAnalysis(['Restrict',1,['Greater',['Add','x',0],0]],()=>{},REAL_LIMITS).enclose(interval);assert.equal(uncertain.domain,'uncertain');
});
test('P4 continuous generators stay bounded, cancellable and obey marker vertex wire accounting',async()=>{
 const r=createCalculatorRuntime(),p=r.preparePlot({id:'g',source:'(c,c) for -∞<c<∞'});assert.ok(p.ok&&p.value.kind==='generated-curve');let cancelled=false;
 const pending=sampleGeneratedCurve(p.value,viewport,createSamplingMeter(),{cancelled:()=>cancelled});cancelled=true;const result=await pending;assert.equal(result.status,'cancelled');assert.equal(result.stats.vertices,0);assert.deepEqual(result.segments,[]);assert.deepEqual(result.markers,[]);
 const limited=await sample('(c,c) for 0<=c<=1',[],viewport,{maxVertices:1});assert.equal(limited.status,'budget-exhausted');assert.ok(limited.stats.vertices<=1);assert.ok(limited.markers?.length===1);
 const unbounded=await sample('(c,c) for -∞<c<∞');assert.ok(['sampled','unresolved','budget-exhausted'].includes(unbounded.status));assert.ok(points(unbounded).every(([x,y])=>Number.isFinite(x)&&x===y));assert.ok(points(unbounded).some(([x])=>x< -1)&&points(unbounded).some(([x])=>x>1));assert.ok(unbounded.stats.evaluations<=20_000);
});
test('P4 continuous shuffle realization is explicit and persists the actual finite permutation',async()=>{
 const r=createCalculatorRuntime(),source='(shuffle([1,2])[1],c) for 0<c<1',action=r.evaluate([{id:'g',source}],{},'g');assert.ok(action.ok);const orders=action.value.shuffleProposal?.find(p=>p.rowId==='g')?.orders;assert.ok(orders?.length===1);
 const document={...createEmptyDocument(),items:[{...createMathItem(source,'g'),shuffleOrders:orders}]},state={document,selection:createDocumentStore(document).getSnapshot().session,workspace:defaultWorkspaceLayout,resources:[],work:newWork()};
 const file=await exportPortable(state),restored=await readPortable(file);assert.deepEqual(restored.document,document);
 const rows=restored.document.items.map(item=>{assert.ok(item.kind==='math');return item;});const out=await createSnapshotEvaluator()({rows,plot:{automatic:true,curves:[],viewport}},()=>false);assert.ok(out?.geometry&&isPlotGeometry(out.geometry));const result=out.geometry.curves[0].result;assert.ok(result.ok&&!('kind'in result.value)&&result.value.status==='sampled');const xs=new Set(points(result.value).map(([x])=>x));assert.equal(xs.size,1);assert.ok(xs.has(1)||xs.has(2));
});
test('P4 interval paste accepts endpoint infinity only and finite types fail coherently',()=>{
 const r=createCalculatorRuntime();for(const source of ['c for -∞<c<∞','c for 0<c<∞',String.raw`c for \infty>c>0`,'c for 0<=c<=2','c for 0≤c≤2','c for −∞<c<∞']){const pasted=prepareSingleExpressionPaste(source);assert.ok(pasted.ok,source);assert.ok(r.preparePlot({id:'g',source:pasted.latex}).ok,source);}
 for(const source of ['∞','1+∞','c for c=∞','c for -∞+1<c<∞'])assert.equal(prepareSingleExpressionPaste(source).ok,false,source);
 for(const source of ['polygon((0,0),(1,0),(0,1)) for 0<c<1','c for (0,0)<c<1','c for 0<c>1','c for 0<c','c for 0<c<width+x'])assert.equal(r.preparePlot({id:'g',source}).ok,false,source);
});
