import test from 'node:test';
import assert from 'node:assert/strict';
import {createSnapshotEvaluator} from '../../src/workers/evaluate.ts';
import {isComputeSnapshot,isComputeResponse} from '../../src/workers/protocol.ts';
import type {ComputeSnapshot} from '../../src/workers/protocol.ts';
import {copyFeatureBinding,featureSource,remapFeatureBranches} from '../../src/math/analysis/feature-binding.ts';
import {calculatorRows} from '../../src/calculator/tables/projection.ts';
import {createEmptyDocument,createDocumentStore,createMathItem,defaultWorkspaceLayout} from '../../src/state/index.ts';
import {exportPortable,readPortable} from '../../src/persistence/serialize.ts';
import {generatorKey} from '../../src/math/collections/generators.ts';
import {newWork} from '../../src/persistence/work.ts';
const viewport={xMin:-4,xMax:4,yMin:-4,yMax:8,width:400,height:400};
const versions={documentEpoch:0,mathRevision:0,inputRevision:0,viewportRevision:0};
const close=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);
async function run(snapshot:ComputeSnapshot){assert.ok(isComputeSnapshot(snapshot));const out=await createSnapshotEvaluator()(snapshot,()=>false);assert.ok(out&&isComputeResponse({...out,type:'result',sessionId:'s',requestId:'r',...versions}),JSON.stringify(out));return out;}
test('P4 family roots, extrema and all source-pair intersections use original values and branch identities',async()=>{
 const rows=[{id:'f',source:'y=[x-1,2*x-1]'}],out=await run({rows,inspection:{sourceId:'f',mode:'roots',viewport}});assert.ok(out.inspection?.ok&&out.inspection.value.status==='complete',JSON.stringify(out));assert.deepEqual(out.inspection.value.points.map(p=>p.coordinates),[[.5,0],[1,0]]);assert.ok(out.inspection.value.points.every(p=>p.branches?.length===1));assert.equal(new Set(out.inspection.value.points.map(p=>p.branches![0])).size,2);
 const extrema=await run({rows:[{id:'f',source:'y=[x^2,(x-1)^2+2]'}],inspection:{sourceId:'f',mode:'extrema',viewport}});assert.ok(extrema.inspection?.ok&&extrema.inspection.value.status==='complete',JSON.stringify(extrema));assert.deepEqual(extrema.inspection.value.points.map(p=>p.coordinates),[[0,0],[1,2]]);
 const intersections=await run({rows:[{id:'f',source:'y=[x,2*x]'},{id:'g',source:'y=[1,3]'}],inspection:{sourceId:'f',otherId:'g',mode:'intersections',viewport}});assert.ok(intersections.inspection?.ok&&intersections.inspection.value.status==='complete',JSON.stringify(intersections));assert.deepEqual(intersections.inspection.value.points.map(p=>p.coordinates),[[.5,1],[1,1],[1.5,3],[3,3]]);assert.ok(intersections.inspection.value.points.every(p=>p.branches?.length===2));
});
test('P4 family manual trace returns all elements; cursor selects the nearest original member',async()=>{
 for(const cursor of [undefined,[1,1.9] as const]){const out=await run({rows:[{id:'f',source:'y=[x,2*x]'}],inspection:{sourceId:'f',mode:'trace',x:1,viewport,...(cursor?{cursor}:{})}});assert.ok(out.inspection?.ok&&out.inspection.value.status==='complete');assert.deepEqual(out.inspection.value.points.map(p=>p.coordinates),cursor?[[1,2]]:[[1,1],[1,2]]);}
 const empty=await run({rows:[{id:'f',source:'y=[]'}],inspection:{sourceId:'f',mode:'trace',x:1,viewport}});assert.ok(empty.inspection?.ok);assert.deepEqual(empty.inspection.value.points,[]);
});
test('P4 live family root retains authored member after sort reorder and reports removed membership',async()=>{
 const source=createMathItem('y=sort([2,a])*x-1','f'),out=await run({rows:calculatorRows([createMathItem('a=1','a'),source]),inspection:{sourceId:'f',mode:'roots',viewport}});assert.ok(out.inspection?.ok&&out.inspection.value.status==='complete');const branch=out.inspection.value.points.find(p=>p.coordinates[0]===1)!.branches!;
 const featureBinding=copyFeatureBinding({kind:'root',symbol:'P_1',sources:['f'],branches:branch,interval:[-4,4],ordinal:0,expectedCount:1}),live={...createMathItem(featureSource(featureBinding),'live'),featureBinding};
 for(const a of [1,3]){const changed=await run({rows:calculatorRows([createMathItem('a='+a,'a'),source,live])});assert.ok(changed.result.ok);const point=changed.result.value.rows.find(r=>r.id==='live')!.result;assert.ok(point.ok&&point.value.kind==='point',JSON.stringify(point));close(point.value.coordinates[0],1/a);close(point.value.coordinates[1],0);}
 const changed=await run({rows:calculatorRows([createMathItem('y=sort([2])*x-1','f'),live])});assert.ok(changed.result.ok);assert.equal(changed.result.value.rows.find(r=>r.id==='live')!.result.ok,false);
 const store=createDocumentStore({...createEmptyDocument(),items:[createMathItem('a=1','a'),source,live]}),snapshot=store.getSnapshot(),file=await exportPortable({document:snapshot.document,selection:snapshot.session,workspace:defaultWorkspaceLayout,resources:[],work:newWork()});assert.deepEqual((await readPortable(file)).document.items,snapshot.document.items);
 const json=JSON.parse(await file.text());assert.ok(json.requiredCapabilities.includes('plot.family-features.v1'));json.requiredCapabilities=json.requiredCapabilities.filter((c:string)=>c!=='plot.family-features.v1');await assert.rejects(()=>readPortable(new Blob([JSON.stringify(json)])),/capability/);
});
test('P4 family selectors reject malformed metadata and remap owned list keys when duplicated',async()=>{
 const branches=[generatorKey('["f","0.1"]',['["f","0"]#0'])];assert.deepEqual(remapFeatureBranches(branches,new Map([['f','new']])),[generatorKey('["new","0.1"]',['["new","0"]#0'])]);
 const binding={kind:'trace',symbol:'P_1',sources:['f'],x:1};for(const branches of [[],[null],[''],['a','b'],[Infinity],['a'.repeat(4097)]])assert.throws(()=>copyFeatureBinding({...binding,branches}));assert.equal(copyFeatureBinding({...binding,branches:['a'],parameter:true}).parameter,true);
 const out=await run({rows:[{id:'f',source:'y=[x,2*x]'}],inspection:{sourceId:'f',mode:'trace',x:1,viewport}});assert.ok(out.inspection?.ok);const wire={...out,type:'result',sessionId:'s',requestId:'r',...versions},bad=structuredClone(wire);assert.ok(bad.inspection?.ok);(bad.inspection.value.points[0] as {branches:unknown}).branches=[null];assert.equal(isComputeResponse(bad),false);
});
test('P4 families do not invent a root at a pole and keep incomplete searches bounded',async()=>{
 const out=await run({rows:[{id:'f',source:'y=[1/x,2/x]'}],inspection:{sourceId:'f',mode:'roots',viewport}});assert.ok(out.inspection?.ok);assert.deepEqual(out.inspection.value.points,[]);
 const limited=await run({rows:[{id:'f',source:'y=[sin(100*x),cos(100*x)]'}],inspection:{sourceId:'f',mode:'roots',viewport,budget:{maxEvaluations:12,maxTimeMs:500}}});assert.ok(limited.inspection?.ok&&limited.inspection.value.status==='partial');assert.ok(limited.inspection.value.points.length<=64);
});

test('P4 family/implicit and family/native intersections preserve keyed members in both source orders',async()=>{
 const family={id:'f',source:'y=[0,0.5]'};
 for(const other of [{id:'o',source:'x^2+y^2=1'},{id:'o',source:'(t,t^2-1)',parameterBounds:{min:'-2',max:'2'}}])for(const reverse of [false,true]){
  const out=await run({rows:[family,other],inspection:{sourceId:reverse?'o':'f',otherId:reverse?'f':'o',mode:'intersections',viewport}});assert.ok(out.inspection?.ok&&out.inspection.value.status==='complete',JSON.stringify(out));assert.equal(out.inspection.value.points.length,4);assert.ok(out.inspection.value.points.every(p=>p.branches?.[reverse?1:0]!==null));
 }
 const outside=await run({rows:[{id:'f',source:'y=cases(x>5:[x-6],[])'},{id:'o',source:'(t,0)',parameterBounds:{min:'-10',max:'10'}}],inspection:{sourceId:'f',otherId:'o',mode:'intersections',viewport,budget:{maxTimeMs:1500,maxEvaluations:10000}}});assert.ok(outside.inspection?.ok,JSON.stringify(outside));assert.ok(outside.inspection.value.points.some(p=>Math.abs(p.coordinates[0]-6)<1e-8),JSON.stringify(outside.inspection));
});
