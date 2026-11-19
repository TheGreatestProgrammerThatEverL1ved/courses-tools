import test from 'node:test';
import assert from 'node:assert/strict';
import {createSnapshotEvaluator} from '../../src/workers/evaluate.ts';
import {isComputeSnapshot,isComputeResponse} from '../../src/workers/protocol.ts';
import type {ComputeSnapshot} from '../../src/workers/protocol.ts';
import {copyFeatureBinding,featureSource} from '../../src/math/analysis/feature-binding.ts';
import {calculatorRows} from '../../src/calculator/tables/projection.ts';
import {createEmptyDocument,createDocumentStore,createMathItem,defaultWorkspaceLayout} from '../../src/state/index.ts';
import {usesNativeParameter} from '../../src/plot/feature-command.ts';
import type {InspectionTarget} from '../../src/plot/feature-command.ts';
import {exportPortable,readPortable} from '../../src/persistence/serialize.ts';
import {newWork} from '../../src/persistence/work.ts';
const viewport={xMin:-3,xMax:3,yMin:-3,yMax:5,width:400,height:400};
const versions={documentEpoch:0,mathRevision:0,inputRevision:0,viewportRevision:0};
const close=(a:number,b:number)=>assert.ok(Math.abs(a-b)<=1e-8,`${a} != ${b}`);
async function run(snapshot:ComputeSnapshot){assert.ok(isComputeSnapshot(snapshot));const out=await createSnapshotEvaluator()(snapshot,()=>false);assert.ok(out&&isComputeResponse({...out,type:'result',sessionId:'s',requestId:'r',...versions}),JSON.stringify(out));return out;}
test('P4 generated native trace, roots and extrema evaluate the original continuous source',async()=>{
 const out=await run({rows:[{id:'g',source:'(u^2,u) for -2<=u<=2'}],inspection:{sourceId:'g',mode:'trace',parameter:true,x:-1,viewport}});assert.ok(out.inspection?.ok&&out.inspection.value.status==='complete',JSON.stringify(out));assert.deepEqual(out.inspection.value.points[0].coordinates,[1,-1]);assert.equal(out.inspection.value.points[0].parameter,-1);assert.ok(out.inspection.value.points[0].branches?.[0]);
 for(const mode of ['roots','extrema'] as const){const out=await run({rows:[{id:'g',source:'(u,u^2-1) for -2<=u<=2'}],inspection:{sourceId:'g',mode,parameter:true,viewport}});assert.ok(out.inspection?.ok&&out.inspection.value.status==='complete',JSON.stringify(out));assert.equal(out.inspection.value.points.length,mode==='roots'?2:1);for(const p of out.inspection.value.points){close(p.coordinates[0],p.parameter!);if(mode==='roots')close(Math.abs(p.parameter!),1);else {close(p.parameter!,0);close(p.coordinates[1],-1);}}}
 const raw=await run({rows:[{id:'g',source:'u+x for 0<=u<=2'}],inspection:{sourceId:'g',mode:'trace',parameter:true,x:1,viewport}});assert.ok(raw.inspection&&!raw.inspection.ok);assert.match(raw.inspection.diagnostic.message,/одного локального параметра/);
});
test('P4 generated cursor projection and scalar/implicit/native intersections use shared numerical kernels',async()=>{
 const g={id:'g',source:'(u,u^2) for -2<=u<=2'},cursor=await run({rows:[g],inspection:{sourceId:'g',mode:'trace',parameter:true,x:.5,cursor:[.5,.25],viewport}});assert.ok(cursor.inspection?.ok,JSON.stringify(cursor));close(cursor.inspection.value.points[0].parameter!,.5);
 for(const [other,expected] of [[{id:'o',source:'y=1'},2],[{id:'o',source:'x=0'},1],[{id:'o',source:'(t,1)',parameterBounds:{min:'-2',max:'2'}},2]] as const){for(const reverse of [false,true]){const out=await run({rows:[g,other],inspection:{sourceId:reverse?'o':'g',otherId:reverse?'g':'o',mode:'intersections',parameter:true,viewport}});assert.ok(out.inspection?.ok&&out.inspection.value.status==='complete',JSON.stringify(out));assert.equal(out.inspection.value.points.length,expected);}}
});
test('P4 generated live key and native root ordinal survive Cartesian reorder, and retain portable capabilities',async()=>{
 const source=createMathItem('(a*u,u^2-1) for -2<=u<=2','g'),out=await run({rows:calculatorRows([createMathItem('a=1','a'),source]),inspection:{sourceId:'g',mode:'roots',parameter:true,viewport}});assert.ok(out.inspection?.ok&&out.inspection.value.status==='complete');const binding=copyFeatureBinding({kind:'root',parameter:true,branches:out.inspection.value.points[0].branches,sources:['g'],symbol:'P_1',interval:[-2,2],ordinal:0,expectedCount:2}),live={...createMathItem(featureSource(binding),'live'),featureBinding:binding};
 for(const a of [1,-3]){const changed=await run({rows:calculatorRows([createMathItem('a='+a,'a'),source,live])});assert.ok(changed.result.ok);const p=changed.result.value.rows.find(r=>r.id==='live')!.result;assert.ok(p.ok&&p.value.kind==='point',JSON.stringify(p));close(p.value.coordinates[0],-a);close(p.value.coordinates[1],0);}
 const s=createDocumentStore({...createEmptyDocument(),items:[createMathItem('a=1','a'),source,live]}).getSnapshot(),file=await exportPortable({document:s.document,selection:s.session,workspace:defaultWorkspaceLayout,resources:[],work:newWork()});assert.deepEqual((await readPortable(file)).document.items,s.document.items);const json=JSON.parse(await file.text());assert.ok(json.requiredCapabilities.includes('plot.family-features.v1'));assert.ok(json.requiredCapabilities.includes('plot.parameter-features.v1'));
 const target={publication:{result:out.result},selectedId:'g'} as InspectionTarget;assert.equal(usesNativeParameter(target),true);
});
test('P4 generated families retain finite member keys and infinite domains stay within an explicit finite native window',async()=>{
 const out=await run({rows:[{id:'g',source:'(a*u,u^2-1) for a=[1,2],-2<=u<=2'}],inspection:{sourceId:'g',mode:'roots',parameter:true,viewport}});assert.ok(out.inspection?.ok&&out.inspection.value.status==='complete',JSON.stringify(out));assert.equal(out.inspection.value.points.length,4);assert.equal(new Set(out.inspection.value.points.map(p=>p.branches?.[0])).size,2);
 const infinite=await run({rows:[{id:'g',source:'u^2-1 for -∞<u<∞'}],inspection:{sourceId:'g',mode:'roots',parameter:true,viewport}});assert.ok(infinite.inspection?.ok&&infinite.inspection.value.status==='complete',JSON.stringify(infinite));assert.deepEqual(infinite.inspection.value.parameterDomain,[-3,3]);assert.equal(infinite.inspection.value.points.length,2);
 const limited=await run({rows:[{id:'g',source:'sin(100*u) for -2<=u<=2'}],inspection:{sourceId:'g',mode:'roots',parameter:true,viewport,budget:{maxEvaluations:8}}});assert.ok(limited.inspection?.ok&&limited.inspection.value.status==='partial');
});

test('P4 generated/generated and generated/family pairs retain both source keys and parameter order',async()=>{
 const g={id:'g',source:'(u,u^2) for -2<=u<=2'};
 for(const [other,count] of [[{id:'o',source:'(v,1) for -2<=v<=2'},2],[{id:'o',source:'y=[1,4]'},4]] as const)for(const reverse of [false,true]){
  const out=await run({rows:[g,other],inspection:{sourceId:reverse?'o':'g',otherId:reverse?'g':'o',mode:'intersections',parameter:true,viewport}});assert.ok(out.inspection?.ok&&out.inspection.value.status==='complete',JSON.stringify(out));assert.equal(out.inspection.value.points.length,count);assert.ok(out.inspection.value.points.every(p=>p.branches?.every(k=>k!==null)));
 }
});
