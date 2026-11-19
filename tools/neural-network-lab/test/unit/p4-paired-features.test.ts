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
const close=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);
async function run(snapshot:ComputeSnapshot){assert.ok(isComputeSnapshot(snapshot));const out=await createSnapshotEvaluator()(snapshot,()=>false);assert.ok(out&&isComputeResponse({...out,type:'result',sessionId:'s',requestId:'r',...versions}),JSON.stringify(out));return out;}
const param=(source:string,id:string)=>({...createMathItem(source,id),parameterBounds:{min:'-2',max:'2'}});
test('P4 two-parameter intersections isolate original coordinate residuals, including subdivision boundaries',async()=>{
 for(const [first,second,expected] of [['(t,t)','(t,2-t)',[[1,1]]],['(t,t^2)','(t,2-t^2)',[[-1,1],[1,1]]]] as const){const out=await run({rows:calculatorRows([param(first,'a'),param(second,'b')]),inspection:{sourceId:'a',otherId:'b',mode:'intersections',parameter:true,viewport,budget:{maxTimeMs:1500,maxEvaluations:10000}}});assert.ok(out.inspection?.ok&&out.inspection.value.status==='complete',JSON.stringify(out));assert.equal(out.inspection.value.points.length,expected.length);out.inspection.value.points.forEach((p,i)=>{close(p.coordinates[0],expected[i][0]);close(p.coordinates[1],expected[i][1]);close(p.parameter!,p.otherParameter!);assert.ok(p.otherBracket);assert.ok(p.residual!<=1e-8);});}
});
test('P4 implicit pair intersects the original circle and vertical line without contour interpolation',async()=>{
 const out=await run({rows:[{id:'c',source:'x^2+y^2=1'},{id:'l',source:'x=0'}],inspection:{sourceId:'c',otherId:'l',mode:'intersections',viewport,budget:{maxTimeMs:1500,maxEvaluations:10000}}});assert.ok(out.inspection?.ok&&out.inspection.value.status==='complete',JSON.stringify(out));assert.equal(out.inspection.value.points.length,2);for(const p of out.inspection.value.points){close(p.coordinates[0],0);close(Math.abs(p.coordinates[1]),1);}
});
test('P4 coincident parametric loci remain partial and bounded, without invented isolated intersections',async()=>{
 const out=await run({rows:calculatorRows([param('(t,t)','a'),param('(t,t)','b')]),inspection:{sourceId:'a',otherId:'b',mode:'intersections',parameter:true,viewport,budget:{maxEvaluations:100,maxIntervals:32,maxTimeMs:500}}});assert.ok(out.inspection?.ok&&out.inspection.value.status==='partial',JSON.stringify(out));assert.deepEqual(out.inspection.value.points,[]);
});
test('P4 live paired recipe retains both native intervals, follows source edits and roundtrips capability',async()=>{
 const binding=copyFeatureBinding({kind:'intersection',symbol:'P_1',sources:['a','b'],parameter:true,interval:[-2,2],secondInterval:[-2,2],ordinal:0,expectedCount:1}),live={...createMathItem(featureSource(binding),'live'),featureBinding:binding},first=param('(a*t,t)','a'),second=param('(t,1-t)','b');
 for(const a of [1,3]){const out=await run({rows:calculatorRows([createMathItem('a='+a,'scalar'),first,second,live])});assert.ok(out.result.ok);const p=out.result.value.rows.find(r=>r.id==='live')!.result;assert.ok(p.ok&&p.value.kind==='point',JSON.stringify(p));close(p.value.coordinates[0],a/(a+1));close(p.value.coordinates[1],1/(a+1));}
 const s=createDocumentStore({...createEmptyDocument(),items:[createMathItem('a=1','scalar'),first,second,live]}).getSnapshot(),file=await exportPortable({document:s.document,selection:s.session,workspace:defaultWorkspaceLayout,resources:[],work:newWork()});assert.deepEqual((await readPortable(file)).document.items,s.document.items);const json=JSON.parse(await file.text());assert.ok(json.requiredCapabilities.includes('plot.paired-features.v1'));json.requiredCapabilities=json.requiredCapabilities.filter((c:string)=>c!=='plot.paired-features.v1');await assert.rejects(()=>readPortable(new Blob([JSON.stringify(json)])),/capability/);
 assert.throws(()=>copyFeatureBinding({...binding,parameter:undefined}));assert.throws(()=>copyFeatureBinding({...binding,secondInterval:[1,1]}));assert.throws(()=>copyFeatureBinding({...binding,kind:'root',sources:['a']}));
});
