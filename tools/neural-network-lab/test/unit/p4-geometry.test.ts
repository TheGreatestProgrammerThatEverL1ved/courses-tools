import test from 'node:test';
import assert from 'node:assert/strict';
import {createCalculatorRuntime} from '../../src/calculator/dependencies.ts';
import {createRealRuntime} from '../../src/math/runtime.ts';
import {createSnapshotEvaluator} from '../../src/workers/evaluate.ts';
import {isPlotGeometry,isComputeResponse} from '../../src/workers/protocol.ts';
import {copyDocument,createEmptyDocument} from '../../src/state/document.ts';
import {createMathItem} from '../../src/state/items.ts';
import {newWork} from '../../src/persistence/work.ts';
import {defaultWorkspaceLayout} from '../../src/state/workspace.ts';
import {exportPortable,readPortable} from '../../src/persistence/serialize.ts';
import {defaultCoordinates} from '../../src/plot/coordinates/settings.ts';
import {displayPoint,displayViewport} from '../../src/plot/coordinates/transform.ts';
const value=(source:string)=>{const r=createCalculatorRuntime().evaluate([{id:'g',source}]);assert.ok(r.ok);const result=r.value.rows[0].result;assert.ok(result.ok,JSON.stringify(result));return result.value;};
const view={xMin:-1,xMax:5,yMin:-1,yMax:5,width:400,height:400};
const area=(path:readonly (readonly [number,number])[])=>Math.abs(path.slice(1).reduce((sum,p,i)=>sum+path[i][0]*p[1]-p[0]*path[i][1],0))/2;
test('P4 geometry: independent midpoint/distance examples, coincident and Float64 extremes',()=>{
 assert.deepEqual(value('midpoint((0,0),(2,4))'),{kind:'point',coordinates:[1,2]});assert.deepEqual(value('distance((0,0),(3,4))'),{kind:'scalar',value:5});assert.deepEqual(value('distance((2,4),(2,4))'),{kind:'scalar',value:0});
 const r=createRealRuntime(),run=(ast:any)=>r.evaluateValue({source:'fixture',rawAst:ast,symbols:[]});
 assert.deepEqual(run(['Midpoint',['Point',Number.MAX_VALUE,Number.MIN_VALUE],['Point',Number.MAX_VALUE,Number.MIN_VALUE]]),{ok:true,value:{kind:'point',coordinates:[Number.MAX_VALUE,Number.MIN_VALUE]}});
 assert.deepEqual(run(['Midpoint',['Point',Number.MAX_VALUE,0],['Point',-Number.MAX_VALUE,0]]),{ok:true,value:{kind:'point',coordinates:[0,0]}});
 const d=run(['Distance',['Point',1e308,0],['Point',0,1e308]]);assert.ok(d.ok&&typeof d.value==='number');assert.ok(Math.abs(d.value/(Math.SQRT2*1e308)-1)<1e-15);
 const overflow=run(['Distance',['Point',Number.MAX_VALUE,0],['Point',-Number.MAX_VALUE,0]]);assert.ok(!overflow.ok);if(!overflow.ok)assert.equal(overflow.diagnostic.code,'nonfinite-result');
});
test('P4 polygon: exact degeneracy keeps thin/subnormal geometry distinct from a line',()=>{
 for(const [vertices,degenerate] of [
  [[[0,0],[1,1],[2,2]],true],[[[1,1],[1,1],[1,1]],true],[[[0,0],[Number.MIN_VALUE,0],[0,Number.MIN_VALUE]],false],
  [[[1e300,1e300],[1e300+1e284,1e300],[1e300,1e300+1e284]],false],
 ] as const){const r=createRealRuntime().evaluateValue({source:'fixture',rawAst:['Polygon',...vertices.map(([x,y])=>['Point',x,y] as const)],symbols:[]});assert.ok(r.ok&&typeof r.value!=='number'&&r.value.kind==='polygon');assert.equal(r.value.degenerate,degenerate);assert.deepEqual(r.value.vertices,vertices);}
});
test('P4 typed points flow through variables, function arguments, lazy branches and dependencies',()=>{
 const r=createCalculatorRuntime();for(const a of [0,2,-3]){
  const result=r.evaluate([{id:'a',source:`a=${a}`},{id:'A',source:'A=(a,0)'},{id:'B',source:'B=(2,4)'},{id:'M',source:'M=midpoint(A,B)'},{id:'D',source:'distance(A,B)'},{id:'F',source:'f(t)=midpoint(t,B)'},{id:'C',source:'f(A)'}]);assert.ok(result.ok);
  assert.deepEqual(result.value.rows[3].result,{ok:true,value:{kind:'point',coordinates:[(a+2)/2,2]}});assert.deepEqual(result.value.rows[3].dependencies,['A','B']);
  assert.deepEqual(result.value.rows[4].result,{ok:true,value:{kind:'scalar',value:Math.hypot(a-2,4)}});assert.deepEqual(result.value.rows[6].result,result.value.rows[3].result);
 }
 assert.deepEqual(value('cases(1>0:(2,4),(sqrt(-1),0))'),{kind:'point',coordinates:[2,4]});
});
test('P4 typed geometry rejects dimension/type/domain errors and retains scalar API contract',()=>{
 for(const source of ['midpoint((0,0),(1,2,3))','distance(1,(0,0))','polygon((0,0),(1,0))','polygon((0,0),(1,0),2)','midpoint((1/0,0),(2,4))','(1,2)+(3,4)']){
  const r=createCalculatorRuntime().evaluate([{id:'a',source}]);assert.ok(r.ok);assert.equal(r.value.rows[0].result.ok,false,source);
 }
 const r=createRealRuntime();assert.equal(r.evaluateSource('(1,2)').ok,false);assert.equal(r.evaluateSource('sin((1,2))').ok,false);assert.deepEqual(r.evaluateSource('distance((0,0),(3,4))'),{ok:true,value:5});
});
test('P4 type preparation rejects scalar/point/boolean mismatches before sampling and preserves inactive branches',()=>{
 const calculator=createCalculatorRuntime();
 for(const source of ['y=sin((x,0))','y=distance((x,0),2)','x=(1,2)','((1,2),t)','y=(x>0)+1','y=(1,2)']){
  const p=calculator.preparePlot({id:'c',source});assert.ok(!p.ok,source);if(!p.ok)assert.equal(p.diagnostic.code,'invalid-type',source);
 }
 for(const source of ['cases(1>0:2,(sqrt(-1),0))','cases(1<0:(1,2)+1,2)']){
  const p=calculator.prepareExplicitCurve({id:'c',source});assert.ok(p.ok,JSON.stringify(p));assert.deepEqual(calculator.evaluateExplicitCurve(p.value,17),{ok:true,value:2});
 }
});
test('P4 distance participates in scalar curves with domain-safe enclosures and unused typed arguments',async()=>{
 for(const [source,definitions,factor] of [
  ['y=distance((x,0),(0,0))',[],1],
  ['y=distance(midpoint((x,0),(0,0)),(0,0))',[],0.5],
  ['y=f((x,0))',[{id:'f',source:'f(t)=distance(t,(0,0))'}],1],
 ] as const){
  const out=await createSnapshotEvaluator()({rows:[...definitions,{id:'c',source}],plot:{automatic:true,curves:[],viewport:view}},()=>false);assert.ok(out?.geometry&&isPlotGeometry(out.geometry));
  const g=out.geometry.curves.find(c=>c.id==='c')!.result;assert.ok(g.ok&&!('kind' in g.value));assert.equal(g.value.status,'sampled',JSON.stringify(g));
  for(const [x,y] of g.value.segments.flat())assert.ok(Math.abs(y-factor*Math.abs(x))<1e-10);
 }
 const out=await createSnapshotEvaluator()({rows:[{id:'f',source:'f(t)=0'},{id:'c',source:'y=f((1/x,0))'}],plot:{automatic:true,curves:[],viewport:view}},()=>false);assert.ok(out?.geometry&&isPlotGeometry(out.geometry));
 const g=out.geometry.curves.find(c=>c.id==='c')!.result;assert.ok(g.ok&&!('kind' in g.value));for(const path of g.value.segments)for(let i=1;i<path.length;i++)assert.ok(!(path[i-1][0]<=0&&path[i][0]>=0));
});
test('P4 polygon Worker geometry has independent area, closed fill, real boundaries and shared budgets',async()=>{
 const out=await createSnapshotEvaluator()({rows:[{id:'p',source:'polygon((0,0),(3,0),(0,4))'}],plot:{automatic:true,curves:[],viewport:view}},()=>false);assert.ok(out?.geometry);assert.ok(isPlotGeometry(out.geometry));
 const g=out.geometry.curves[0].result;assert.ok(g.ok&&!('kind' in g.value));assert.equal(g.value.status,'sampled');assert.equal(g.value.topology,'region');assert.equal(g.value.segments.length,1);assert.ok(Math.abs(area(g.value.segments[0])-6)<1e-12);assert.deepEqual(g.value.segments[0][0],g.value.segments[0].at(-1));assert.equal(g.value.boundarySegments?.length,3);
 assert.ok(isComputeResponse({...out,type:'result',sessionId:'s',requestId:'r',documentEpoch:0,mathRevision:0,inputRevision:0,viewportRevision:0}));
 const limited=await createSnapshotEvaluator()({rows:[{id:'p',source:'polygon((0,0),(3,0),(0,4))'}],plot:{automatic:true,curves:[],viewport:view,budget:{maxEvaluations:1}}},()=>false);assert.ok(limited?.geometry&&isPlotGeometry(limited.geometry));const bad=limited.geometry.curves[0].result;assert.ok(bad.ok&&!('kind' in bad.value));assert.equal(bad.value.status,'budget-exhausted');assert.equal(bad.value.segments.length,0);
});
test('P4 polygon clipping fills viewport without inventing a boundary; degeneracy has no fill',async()=>{
 for(const [source,expectedArea,boundaries] of [['polygon((-10,-10),(10,-10),(10,10),(-10,10))',36,0],['polygon((0,0),(1,1),(2,2))',0,0]] as const){
  const out=await createSnapshotEvaluator()({rows:[{id:'p',source}],plot:{automatic:true,curves:[],viewport:view}},()=>false);assert.ok(out?.geometry&&isPlotGeometry(out.geometry));const g=out.geometry.curves[0].result;assert.ok(g.ok&&!('kind' in g.value));assert.equal(g.value.status,'sampled');if(expectedArea){assert.ok(Math.abs(area(g.value.segments[0])-expectedArea)<1e-10);assert.equal(g.value.boundarySegments?.length,boundaries);}else assert.equal(g.value.topology,'path');
 }
});
test('P4 polygon log projection samples raw straight edges within independent display tolerance',async()=>{
 const viewport={...view,xMin:1,xMax:100,yMin:1,yMax:100,coordinates:{...defaultCoordinates,x:{...defaultCoordinates.x,scale:'log' as const},y:{...defaultCoordinates.y,scale:'log' as const}}};
 const out=await createSnapshotEvaluator()({rows:[{id:'p',source:'polygon((1,10),(100,10),(100,100))'}],plot:{automatic:true,curves:[],viewport}},()=>false);assert.ok(out?.geometry&&isPlotGeometry(out.geometry));const g=out.geometry.curves[0].result;assert.ok(g.ok&&!('kind' in g.value));assert.equal(g.value.status,'sampled');
 const d=displayViewport(viewport);for(const path of g.value.boundarySegments??[])for(let i=1;i<path.length;i++){
  const a=path[i-1],b=path[i],mid=displayPoint([(a[0]+b[0])/2,(a[1]+b[1])/2],viewport),ad=displayPoint(a,viewport),bd=displayPoint(b,viewport);
  assert.ok(Math.hypot((mid[0]-(ad[0]+bd[0])/2)*viewport.width/(d.xMax-d.xMin),(mid[1]-(ad[1]+bd[1])/2)*viewport.height/(d.yMax-d.yMin))<=0.51);
 }
});
test('P4 point/polygon source has typed capability and portable roundtrip, including invalid draft',async()=>{
 const document=copyDocument({...createEmptyDocument(),items:['a=2','A=(a,0)','B=(0,3)','midpoint(A,B)','polygon(A,B,(0,0))','distance(A,(1,))'].map((s,i)=>createMathItem(s,'p'+i))});
 const state={document,selection:{selectedEntityId:null,selectedNetworkId:null,selectedItemId:null,numericDraft:null},workspace:defaultWorkspaceLayout,resources:[],work:newWork()},file=await exportPortable(state),restored=await readPortable(file);assert.deepEqual(restored.document,document);
 const json=JSON.parse(await file.text());assert.ok(json.requiredCapabilities.includes('calculator.values.v1'));json.requiredCapabilities=json.requiredCapabilities.filter((c:string)=>c!=='calculator.values.v1');await assert.rejects(readPortable(new Blob([JSON.stringify(json)])),/capability/);
});
test('P4 aggregate typed-value wire overflow is a document diagnostic with a valid atomic frame',async()=>{
 const polygon='P=polygon('+Array.from({length:300},(_,i)=>`(${i},${i%2})`).join(',')+')';
 const rows=[{id:'P',source:polygon},...Array.from({length:160},(_,i)=>({id:'p'+i,source:'P'}))],before=structuredClone(rows);
 for(const plot of [undefined,{automatic:true as const,curves:[],viewport:view}]){
  const out=await createSnapshotEvaluator()({rows,...(plot?{plot}:{})},()=>false);assert.ok(out);assert.equal(out.result.ok,false);
  if(!out.result.ok)assert.equal(out.result.diagnostic.code,'document-budget');
  assert.ok(isComputeResponse({...out,type:'result',sessionId:'s',requestId:'r',documentEpoch:0,mathRevision:0,inputRevision:0,viewportRevision:0}));
  if(plot){assert.ok(out.geometry);assert.deepEqual(out.geometry.curves,[]);assert.equal(out.geometry.diagnostic,undefined);}
 }
 assert.deepEqual(rows,before);
});
