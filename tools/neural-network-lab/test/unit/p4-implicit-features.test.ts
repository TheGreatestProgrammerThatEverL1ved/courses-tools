import test from 'node:test';
import assert from 'node:assert/strict';
import {createSnapshotEvaluator} from '../../src/workers/evaluate.ts';
import {isComputeSnapshot,isComputeResponse} from '../../src/workers/protocol.ts';
import type {ComputeSnapshot} from '../../src/workers/protocol.ts';
import {copyFeatureBinding,featureSource} from '../../src/math/analysis/feature-binding.ts';
import {calculatorRows} from '../../src/calculator/tables/projection.ts';
import {createEmptyDocument,createDocumentStore,createMathItem,defaultWorkspaceLayout} from '../../src/state/index.ts';
import {exportPortable,readPortable} from '../../src/persistence/serialize.ts';
import {newWork} from '../../src/persistence/work.ts';
const viewport={xMin:-3,xMax:3,yMin:-3,yMax:3,width:400,height:400};
const versions={documentEpoch:0,mathRevision:0,inputRevision:0,viewportRevision:0};
const close=(a:number,b:number)=>assert.ok(Math.abs(a-b)<=1e-8,`${a} != ${b}`);
async function run(snapshot:ComputeSnapshot){assert.ok(isComputeSnapshot(snapshot));const out=await createSnapshotEvaluator()(snapshot,()=>false);assert.ok(out&&isComputeResponse({...out,type:'result',sessionId:'s',requestId:'r',...versions}),JSON.stringify(out));return out;}
test('P4 implicit circle roots and multi-valued trace use the original residual',async()=>{
 for(const mode of ['roots','trace'] as const){const out=await run({rows:[{id:'c',source:'x^2+y^2=1'}],inspection:{sourceId:'c',mode,viewport,...(mode==='trace'?{x:0}:{})}});assert.ok(out.inspection?.ok&&out.inspection.value.status==='complete',JSON.stringify(out));assert.equal(out.inspection.value.points.length,2);for(const p of out.inspection.value.points){close(p.coordinates[0]**2+p.coordinates[1]**2,1);if(mode==='trace')assert.equal(p.coordinates[0],0);else assert.equal(p.coordinates[1],0);}}
 const cursor=await run({rows:[{id:'c',source:'x^2+y^2=1'}],inspection:{sourceId:'c',mode:'trace',x:0,cursor:[0,.9],viewport}});assert.ok(cursor.inspection?.ok);assert.equal(cursor.inspection.value.points.length,1);close(cursor.inspection.value.points[0].coordinates[1],1);
});
test('P4 implicit/scalar intersections are symmetric, parameter compositions retain native t',async()=>{
 for(const reverse of [false,true]){const out=await run({rows:[{id:'c',source:'x^2+y^2=1'},{id:'l',source:'y=x'}],inspection:{sourceId:reverse?'l':'c',otherId:reverse?'c':'l',mode:'intersections',viewport}});assert.ok(out.inspection?.ok&&out.inspection.value.status==='complete',JSON.stringify(out));assert.equal(out.inspection.value.points.length,2);for(const p of out.inspection.value.points){close(p.coordinates[0],p.coordinates[1]);close(Math.abs(p.coordinates[0]),Math.SQRT1_2);}}
 const out=await run({rows:[{id:'l',source:'x=0'},{id:'c',source:'(cos(t),sin(t))'}],inspection:{sourceId:'l',otherId:'c',mode:'intersections',viewport}});assert.ok(out.inspection?.ok,JSON.stringify(out));assert.equal(out.inspection.value.points.length,2);for(const p of out.inspection.value.points){close(p.coordinates[0],0);close(Math.abs(p.coordinates[1]),1);assert.ok(p.parameter!==undefined);}
});
test('P4 vertical nonisolated trace and singular implicit residual never become fabricated points',async()=>{
 const vertical=await run({rows:[{id:'l',source:'x=2'}],inspection:{sourceId:'l',mode:'trace',x:2,viewport}});assert.ok(vertical.inspection?.ok&&vertical.inspection.value.status==='partial');assert.deepEqual(vertical.inspection.value.points,[]);
 const pole=await run({rows:[{id:'l',source:'1/x+y^2=0'}],inspection:{sourceId:'l',mode:'roots',viewport}});assert.ok(pole.inspection?.ok);assert.deepEqual(pole.inspection.value.points,[]);
});
test('P4 live implicit trace retains Y branch and file capability, refusing source type changes',async()=>{
 const featureBinding=copyFeatureBinding({kind:'trace',symbol:'P_1',sources:['c'],x:0,spatial:[-3,3],ordinal:1,expectedCount:2}),live={...createMathItem(featureSource(featureBinding),'live'),featureBinding},circle=createMathItem('x^2+y^2=a^2','c');
 for(const a of [1,2]){const out=await run({rows:calculatorRows([createMathItem('a='+a,'a'),circle,live])});assert.ok(out.result.ok);const point=out.result.value.rows.find(r=>r.id==='live')!.result;assert.ok(point.ok&&point.value.kind==='point',JSON.stringify(point));close(point.value.coordinates[0],0);close(point.value.coordinates[1],a);}
 const changed=await run({rows:calculatorRows([createMathItem('y=x','c'),live])});assert.ok(changed.result.ok);assert.equal(changed.result.value.rows.find(r=>r.id==='live')!.result.ok,false);
 const s=createDocumentStore({...createEmptyDocument(),items:[createMathItem('a=1','a'),circle,live]}).getSnapshot(),file=await exportPortable({document:s.document,selection:s.session,workspace:defaultWorkspaceLayout,resources:[],work:newWork()});assert.deepEqual((await readPortable(file)).document.items,s.document.items);const json=JSON.parse(await file.text());assert.ok(json.requiredCapabilities.includes('plot.implicit-features.v1'));json.requiredCapabilities=json.requiredCapabilities.filter((c:string)=>c!=='plot.implicit-features.v1');await assert.rejects(()=>readPortable(new Blob([JSON.stringify(json)])),/capability/);
 for(const spatial of [[],[1,1],[-Infinity,1],[1,0],['0',1]])assert.throws(()=>copyFeatureBinding({...featureBinding,spatial}));assert.throws(()=>copyFeatureBinding({...featureBinding,ordinal:2}));assert.throws(()=>copyFeatureBinding({...featureBinding,parameter:true}));
});

test('P4 implicit stationary points certify Y minima/maxima on the original smooth branches',async()=>{
 for(const [source,expected] of [['x^2+y^2=1',[['minimum',0,-1],['maximum',0,1]]],['x^2+y=0',[['maximum',0,0]]],['y-sin(x)=0',[['minimum',-Math.PI/2,-1],['maximum',Math.PI/2,1]]]] as const){
  const out=await run({rows:[{id:'c',source}],inspection:{sourceId:'c',mode:'extrema',viewport,budget:{maxTimeMs:1500,maxEvaluations:10000}}});assert.ok(out.inspection?.ok&&out.inspection.value.status==='complete',JSON.stringify(out));assert.equal(out.inspection.value.points.length,expected.length);out.inspection.value.points.forEach((p,i)=>{assert.equal(p.kind,expected[i][0]);close(p.coordinates[0],expected[i][1]);close(p.coordinates[1],expected[i][2]);assert.ok(p.errorY!<=1e-8);});
 }
 const featureBinding=copyFeatureBinding({kind:'maximum',symbol:'P_1',sources:['c'],spatial:[-3,3],interval:[-3,3],ordinal:0,expectedCount:1}),live={...createMathItem(featureSource(featureBinding),'live'),featureBinding};for(const a of [1,2]){const out=await run({rows:calculatorRows([createMathItem('a='+a,'a'),createMathItem('x^2+y^2=a^2','c'),live])});assert.ok(out.result.ok);const p=out.result.value.rows.find(r=>r.id==='live')!.result;assert.ok(p.ok&&p.value.kind==='point',JSON.stringify(p));close(p.value.coordinates[0],0);close(p.value.coordinates[1],a);}
});
