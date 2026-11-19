import test from 'node:test';
import assert from 'node:assert/strict';
import {createSnapshotEvaluator} from '../../src/workers/evaluate.ts';
import {isPlotGeometry,isComputeSnapshot} from '../../src/workers/protocol.ts';
import {defaultCoordinates} from '../../src/plot/coordinates/settings.ts';
import {createCalculatorRuntime} from '../../src/calculator/dependencies.ts';
import {sampleParametric} from '../../src/plot/sampling/parametric.ts';
import {createSamplingMeter} from '../../src/plot/sampling/explicit.ts';
import {createDocumentStore} from '../../src/state/index.ts';
import {createMathItem} from '../../src/state/items.ts';
const viewport={xMin:-3,xMax:3,yMin:-3,yMax:3,width:400,height:400};
const near=(a:number,b:number)=>assert.ok(Math.abs(a-b)<=1e-10,`${a} ≈ ${b}`);
test('P4 a certified constant parametric image remains a visible included point, including open generated domains',async()=>{
 for(const source of ['(0*t+1,0*t+2)','(1,2) for 0<c<1']){const out=await createSnapshotEvaluator()({rows:[{id:'c',source}],plot:{curves:[],automatic:true,viewport}},()=>false);assert.ok(out?.geometry&&isPlotGeometry(out.geometry));const result=out.geometry.curves[0].result;assert.ok(result.ok&&!('kind'in result.value));assert.equal(result.value.status,'sampled');assert.ok(result.value.markers?.some(marker=>marker.closed&&marker.coordinates[0]===1&&marker.coordinates[1]===2),JSON.stringify(result));assert.ok(!result.value.markers?.some(marker=>!marker.closed&&marker.coordinates[0]===1&&marker.coordinates[1]===2));}
});
test('P4 parametric/polar circles have independent raw radius/endpoints in both angle modes',async()=>{
 for(const angle of ['radians','degrees'] as const)for(const [source,radius] of [['(cos(t),sin(t))',1],['r=2',2]] as const){
  const out=await createSnapshotEvaluator()({rows:[{id:'c',source}],plot:{curves:[],automatic:true,viewport:{...viewport,coordinates:{...defaultCoordinates,angle}}}},()=>false);
  assert.ok(out?.geometry);assert.ok(isPlotGeometry(out.geometry));const r=out.geometry.curves[0].result;assert.ok(r.ok&&!('kind' in r.value));assert.equal(r.value.status,'sampled');assert.equal(r.value.topology,'path');assert.equal(r.value.segments.length,1);
  const points=r.value.segments[0];for(const [x,y] of points)near(Math.hypot(x,y),radius);
  near(points[0][0],radius);near(points[0][1],0);near(points.at(-1)![0],radius);near(points.at(-1)![1],0);
  assert.ok(points.some(([x,y])=>Math.abs(x)<1e-10&&Math.abs(y-radius)<1e-10));
 }
});
test('P4 parameter bounds depend on shared symbols and invalid bounds stay local',async()=>{
 const run=createSnapshotEvaluator();for(const max of [1,2]){
  const out=await run({rows:[{id:'a',source:`a=${max}`},{id:'c',source:'(t,t^2)',parameterBounds:{min:'0',max:'a'}}],plot:{curves:[],automatic:true,viewport:{...viewport,yMax:5}}},()=>false);
  assert.ok(out?.geometry);assert.ok(isPlotGeometry(out.geometry));const r=out.geometry.curves[0].result;assert.ok(r.ok&&!('kind' in r.value));assert.equal(r.value.status,'sampled');near(r.value.segments[0][0][0],0);near(r.value.segments[0].at(-1)![0],max);for(const [x,y] of r.value.segments.flat())near(y,x*x);
 }
 const bad=await run({rows:[{id:'c',source:'(t,t^2)',parameterBounds:{min:'2',max:'1'}},{id:'ok',source:'2+3'}],plot:{curves:[],automatic:true,viewport}},()=>false);
 assert.ok(bad?.geometry);assert.equal(bad.geometry.curves.find(r=>r.id==='c')?.result.ok,false);assert.ok(bad.result.ok&&bad.result.value.rows.find(r=>r.id==='ok')!.result.ok);
 assert.equal(isComputeSnapshot({rows:[{id:'c',source:'(t,t)',parameterBounds:{min:'0',max:''}}]}),false);
});
test('P4 parametric discontinuities, cancellation, and bounds history keep their contracts',async()=>{
 const r=createCalculatorRuntime(),p=r.preparePlot({id:'c',source:'(t,1/t)',parameterBounds:{min:'-1',max:'1'}});assert.ok(p.ok&&p.value.kind==='parametric-curve');
 const g=await sampleParametric(p.value,viewport,createSamplingMeter());assert.ok(g.segments.length);for(const segment of g.segments)for(let i=1;i<segment.length;i++)assert.ok(!(segment[i-1][0]<0&&segment[i][0]>0));
 const cancelled=await sampleParametric(p.value,viewport,createSamplingMeter(),{cancelled:()=>true});assert.equal(cancelled.status,'cancelled');assert.deepEqual(cancelled.segments,[]);
 const store=createDocumentStore();store.dispatch({type:'add-items',items:[createMathItem('(t,t^2)','curve')]});const before=store.getSnapshot();
 store.dispatch({type:'set-parameter-bounds',id:'curve',bounds:{min:'0',max:'2'}});assert.equal(store.getSnapshot().versions.mathRevision,before.versions.mathRevision+1);assert.equal(store.getSnapshot().history.undoDepth,before.history.undoDepth+1);
 store.undo();assert.equal(store.getSnapshot().document.items.find(i=>i.id==='curve'&&i.kind==='math')?.kind,'math');store.redo();const item=store.getSnapshot().document.items.find(i=>i.id==='curve');assert.ok(item?.kind==='math');assert.deepEqual(item.parameterBounds,{min:'0',max:'2'});
});
