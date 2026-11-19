import test from 'node:test';
import assert from 'node:assert/strict';
import {createSnapshotEvaluator} from '../../src/workers/evaluate.ts';
import {createCalculatorRuntime} from '../../src/calculator/dependencies.ts';
import {createRealRuntime} from '../../src/math/runtime.ts';
import {isPlotGeometry} from '../../src/workers/protocol.ts';
import {sampleCurveFamily} from '../../src/plot/sampling/curve-family.ts';
import {createSamplingMeter} from '../../src/plot/sampling/explicit.ts';
import type {SampledCurve,SamplingBudget} from '../../src/plot/sampling/contract.ts';
import {defaultCoordinates} from '../../src/plot/coordinates/settings.ts';
const viewport={xMin:-2,xMax:2,yMin:-10,yMax:10,width:400,height:400};
async function sample(source:string,budget?:SamplingBudget):Promise<SampledCurve>{
 const out=await createSnapshotEvaluator()({rows:[{id:'c',source}],plot:{automatic:true,curves:[],viewport,...(budget?{budget}:{})}},()=>false);assert.ok(out?.geometry&&isPlotGeometry(out.geometry),JSON.stringify(out));const row=out.geometry.curves[0].result;assert.ok(row.ok&&!('kind' in row.value),JSON.stringify(row));return row.value;
}
test('P4 numeric list families preserve independent linear values and stable branch keys through elementwise operations',async()=>{
 for(const [source,factors] of [['y=[1,2,3]*x',[1,2,3]],['y=repeat([x,2*x],[1,2])',[1,2,2]],['y=join([x],[2*x])',[1,2]],['y=unique([x,x])',[1]],['y=[1,2,3][3,1]*x',[3,1]]] as const){
  const g=await sample(source);assert.equal(g.status,'sampled',source);assert.equal(g.segments.length,factors.length,source);assert.equal(new Set(g.branchKeys).size,factors.length);assert.equal(g.branchKeys?.length,g.segments.length);
  g.segments.forEach((path,i)=>path.forEach(([x,y])=>assert.ok(Math.abs(y-factors[i]*x)<1e-12,source)));
 }
 const empty=await sample('y=[]');assert.equal(empty.status,'sampled');assert.deepEqual(empty.segments,[]);assert.deepEqual(empty.branchKeys,[]);
});
test('P4 family sort/index decisions retain original branch semantics and never bridge changes',async()=>{
 const sorted=await sample('y=sort([x,-x])+[1,10]');assert.ok(sorted.segments.length>1);for(const path of sorted.segments){assert.ok(!(path[0][0]<0&&path.at(-1)![0]>0));for(const [x,y] of path)assert.ok(Math.min(Math.abs(y-(1-Math.abs(x))),Math.abs(y-(10+Math.abs(x))))<1e-10);}
 const consumer=await sample('y=sort([x,-x])[1]');assert.ok(consumer.segments.length);for(const [x,y] of consumer.segments.flat())assert.ok(Math.abs(y+Math.abs(x))<1e-12);
 const selected=await sample('y=[2,3][floor(x)]');assert.ok(selected.segments.length>0,JSON.stringify(selected));for(const path of selected.segments)for(const [x,y] of path){assert.ok(x>=1);assert.equal(y,[2,3][Math.floor(x)-1]);}
 assert.ok(selected.gaps.length>0);
});
test('P4 family checks preserve unused invalid elements, singularities and lazy branch changes',async()=>{
 const pole=await sample('y=[1/x,x]');assert.ok(pole.segments.length>0);for(const path of pole.segments){assert.ok(!(path[0][0]<=0&&path.at(-1)![0]>=0));for(const [x,y] of path)assert.ok(Math.min(Math.abs(y-x),Math.abs(y-1/x))<1e-10);}
 const squareRoot=await sample('y=[sqrt(x),x]');assert.ok(squareRoot.segments.length);for(const path of squareRoot.segments)for(const [x] of path)assert.ok(x>=0);assert.ok(squareRoot.gaps.some(g=>g.reason==='domain'&&g.xMin===-2));
 const lazy=await sample('y=cases(x<0:[x,2*x],3*x)');assert.ok(lazy.segments.some(p=>p[0][0]<0)&&lazy.segments.some(p=>p.at(-1)![0]>0));for(const path of lazy.segments)for(const [x,y] of path)assert.ok(x<0?Math.min(Math.abs(y-x),Math.abs(y-2*x))<1e-12:Math.abs(y-3*x)<1e-12);
 const inactive=await sample('y=cases(1>0:[x,2*x],[sqrt(-1)])');assert.equal(inactive.status,'sampled');
});
test('P4 list restrictions keep keys and use each element as local y in values and families',async()=>{
 const r=createCalculatorRuntime(),out=r.evaluate([{id:'L',source:'L=[-2,1,3]{y>0}'},{id:'S',source:'L[1]'}]);assert.ok(out.ok);const row=out.value.rows[0].result;assert.ok(row.ok&&row.value.kind==='list');assert.deepEqual(row.value.values,[1,3]);assert.deepEqual(out.value.rows[1].result,{ok:true,value:{kind:'scalar',value:1}});
 const g=await sample('y=[x,2*x]{y>0}');assert.ok(g.segments.length>0);for(const path of g.segments)for(const [x,y] of path){assert.ok(x>0);assert.ok(y>0);assert.ok(Math.min(Math.abs(y-x),Math.abs(y-2*x))<1e-12);}
});
test('P4 family trace retains exact exponent provenance instead of rounded list numbers',()=>{
 const r=createRealRuntime(),parsed=r.parse('(-2)^{[9007199254740993-9007199254740992]}*x');assert.ok(parsed.ok);const traced=r.traceValue(parsed.value,{x:2});assert.ok(traced.result.ok&&typeof traced.result.value!=='number'&&traced.result.value.kind==='list');assert.deepEqual(traced.result.value.values,[-4]);assert.ok(traced.trace.elements?.length===1);
 const projected=r.evaluate({source:parsed.value.source,rawAst:traced.trace.elements[0],symbols:[]},{x:3});assert.deepEqual(projected,{ok:true,value:-6});
});
test('P4 family uses shared request budgets, bounded gaps and asynchronous cancellation',async()=>{
 const limited=await sample('y=[1,2,3]*x',{maxEvaluations:4,maxVertices:3});assert.equal(limited.status,'budget-exhausted');assert.ok(limited.gaps.length);assert.ok(limited.stats.evaluations<=4&&limited.stats.vertices<=3);
 const p=createCalculatorRuntime().preparePlot({id:'c',source:'y=[sin(100*x),cos(100*x)]'});assert.ok(p.ok&&p.value.kind==='curve-family');let cancelled=false;setTimeout(()=>{cancelled=true;},0);const g=await sampleCurveFamily(p.value,viewport,createSamplingMeter(),{cancelled:()=>cancelled});assert.equal(g.status,'cancelled');assert.deepEqual(g.segments,[]);
});
test('P4 families preserve raw log 1/10/100 values and degrees mode while hiding nonpositive log branches',async()=>{
 const v={...viewport,xMin:1,xMax:100,yMin:1,yMax:100,coordinates:{...defaultCoordinates,angle:'degrees' as const,x:{...defaultCoordinates.x,scale:'log' as const},y:{...defaultCoordinates.y,scale:'log' as const}}};
 for(const [source,expected] of [['y=[sin(90),10,100]',[1,10,100]],['y=[-1,10]',[10]]] as const){
  const out=await createSnapshotEvaluator()({rows:[{id:'c',source}],plot:{automatic:true,curves:[],viewport:v}},()=>false);assert.ok(out?.geometry&&isPlotGeometry(out.geometry));const result=out.geometry.curves[0].result;assert.ok(result.ok&&!('kind' in result.value));assert.equal(result.value.status,'sampled');assert.equal(result.value.segments.length,expected.length);result.value.segments.forEach((path,i)=>path.forEach(([x,y])=>{assert.ok(x>=1&&x<=100);assert.ok(Math.abs(y-expected[i])<1e-12);assert.ok(y>0);}));
  if(expected.length===3){const positions=result.value.segments.map(path=>Math.log10(path[0][1])/2*v.height);assert.deepEqual(positions,[0,v.height/2,v.height]);}
 }
});
