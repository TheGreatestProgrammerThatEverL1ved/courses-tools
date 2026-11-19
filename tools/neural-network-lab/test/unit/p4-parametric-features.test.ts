import {calculatorRows} from '../../src/calculator/tables/projection.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createSnapshotEvaluator} from '../../src/workers/evaluate.ts';
import {isComputeSnapshot,isComputeResponse} from '../../src/workers/protocol.ts';
import type {ComputeSnapshot} from '../../src/workers/protocol.ts';
import {copyFeatureBinding,featureSource} from '../../src/math/analysis/feature-binding.ts';
import {createMathItem,createEmptyDocument,createDocumentStore,defaultWorkspaceLayout} from '../../src/state/index.ts';
import {exportPortable,readPortable} from '../../src/persistence/serialize.ts';
import {newWork} from '../../src/persistence/work.ts';
import {defaultCoordinates} from '../../src/plot/coordinates/settings.ts';
const viewport={xMin:-3,xMax:3,yMin:-3,yMax:5,width:400,height:400};
const versions={documentEpoch:0,mathRevision:0,inputRevision:0,viewportRevision:0};
const close=(a:number,b:number)=>assert.ok(Math.abs(a-b)<=1e-8,`${a} != ${b}`);
async function run(snapshot:ComputeSnapshot){assert.ok(isComputeSnapshot(snapshot));const out=await createSnapshotEvaluator()(snapshot,()=>false);assert.ok(out&&isComputeResponse({...out,type:'result',sessionId:'s',requestId:'r',...versions}),JSON.stringify(out));return out;}
const curve=(source:string)=>({id:'p',source,parameterBounds:{min:'-2',max:'2'}});
test('P4 parametric feature coordinates remain original XY while trace and root brackets use native t',async()=>{
 const rows=[curve('(t^2,t)')];for(const mode of ['trace','roots'] as const){const out=await run({rows,inspection:{sourceId:'p',mode,parameter:true,viewport,...(mode==='trace'?{x:-1}:{})}});assert.ok(out.inspection?.ok,JSON.stringify(out));assert.deepEqual(out.inspection.value.parameterDomain,[-2,2]);assert.equal(out.inspection.value.status,'complete');const point=out.inspection.value.points[0];assert.equal(point.parameter,mode==='trace'?-1:0);assert.deepEqual(point.coordinates,mode==='trace'?[1,-1]:[0,0]);}
 const original=curve('(t,t^2)'),out=await run({rows:[original],inspection:{sourceId:'p',mode:'extrema',parameter:true,viewport}});assert.ok(out.inspection?.ok);assert.equal(out.inspection.value.status,'complete');assert.equal(out.inspection.value.points.length,1);assert.equal(out.inspection.value.points[0].kind,'minimum');close(out.inspection.value.points[0].parameter!,0);assert.deepEqual(out.inspection.value.points[0].coordinates,[0,0]);
});
test('P4 circle/polar parameter trace and parameter→scalar intersections retain original residuals in radians/degrees',async()=>{
 const circle={id:'p',source:'(cos(t),sin(t))'};for(const mode of ['roots','extrema'] as const){const out=await run({rows:[circle],inspection:{sourceId:'p',mode,parameter:true,viewport}});assert.ok(out.inspection?.ok,JSON.stringify(out));assert.ok(out.inspection.value.points.length>=2,JSON.stringify(out.inspection));for(const p of out.inspection.value.points){close(Math.hypot(...p.coordinates),1);if(mode==='roots')close(p.coordinates[1],0);else close(Math.abs(p.coordinates[1]),1);}}
 for(const angle of ['radians','degrees'] as const){const v={...viewport,coordinates:{...defaultCoordinates,angle}},out=await run({rows:[{id:'p',source:'r=2'}],inspection:{sourceId:'p',mode:'trace',parameter:true,x:angle==='degrees'?90:Math.PI/2,viewport:v}});assert.ok(out.inspection?.ok);close(out.inspection.value.points[0].coordinates[0],0);close(out.inspection.value.points[0].coordinates[1],2);}
 const out=await run({rows:[curve('(t,t^2)'),{id:'line',source:'y=1'}],inspection:{sourceId:'p',otherId:'line',mode:'intersections',parameter:true,viewport}});assert.ok(out.inspection?.ok);assert.equal(out.inspection.value.status,'complete');assert.equal(out.inspection.value.points.length,2);for(const p of out.inspection.value.points){close(Math.abs(p.parameter!),1);close(p.coordinates[1],1);close(p.coordinates[0],p.parameter!);}
});
test('P4 scalar/parameter intersection is symmetric and a live descriptor retains the parameter source even when it is second',async()=>{
 const param={...createMathItem('(t,t^2)','p'),parameterBounds:{min:'-2',max:'2'}},line=createMathItem('y=1','line'),out=await run({rows:calculatorRows([param,line]),inspection:{sourceId:'line',otherId:'p',mode:'intersections',viewport}});assert.ok(out.inspection?.ok&&out.inspection.value.status==='complete');assert.equal(out.inspection.value.points.length,2);
 const binding=copyFeatureBinding({kind:'intersection',parameter:true,symbol:'P_1',sources:['line','p'],interval:[-2,2],ordinal:0,expectedCount:2}),live={...createMathItem(featureSource(binding),'live'),featureBinding:binding},resolved=await run({rows:calculatorRows([param,line,live])});assert.ok(resolved.result.ok);const point=resolved.result.value.rows.find(r=>r.id==='live')!.result;assert.ok(point.ok&&point.value.kind==='point');close(point.value.coordinates[0],-1);close(point.value.coordinates[1],1);
});
test('P4 parameter cursor trace minimizes screen distance and verifies actual source coordinates, including log axes',async()=>{
 const out=await run({rows:[curve('(t,t^2)')],inspection:{sourceId:'p',mode:'trace',parameter:true,x:.5,cursor:[.5,.25],viewport}});assert.ok(out.inspection?.ok,JSON.stringify(out));const point=out.inspection.value.points[0];close(point.parameter!,.5);close(point.coordinates[0],.5);close(point.coordinates[1],.25);
 const v={...viewport,xMin:1,xMax:100,yMin:1,yMax:100,coordinates:{...defaultCoordinates,x:{...defaultCoordinates.x,scale:'log' as const},y:{...defaultCoordinates.y,scale:'log' as const}}},log=await run({rows:[{id:'p',source:'(10^t,t+1)',parameterBounds:{min:'0',max:'2'}}],inspection:{sourceId:'p',mode:'trace',parameter:true,x:10,cursor:[10,2],viewport:v}});assert.ok(log.inspection?.ok,JSON.stringify(log));const q=log.inspection.value.points[0];close(q.parameter!,1);close(q.coordinates[0],10);close(q.coordinates[1],2);
});
test('P4 parameter feature descriptors preserve their space, bounds and portable capability; changing curve type refuses reinterpretation',async()=>{
 const featureBinding=copyFeatureBinding({kind:'trace',parameter:true,sources:['p'],symbol:'P_1',x:-1}),p={...createMathItem('(t^2,t)','p'),parameterBounds:{min:'-2',max:'2'}},live={...createMathItem(featureSource(featureBinding),'live'),featureBinding},out=await run({rows:calculatorRows([p,live])});assert.ok(out.result.ok);assert.deepEqual(out.result.value.rows.find(r=>r.id==='live')?.result,{ok:true,value:{kind:'point',coordinates:[1,-1]}});
 const changed=await run({rows:calculatorRows([createMathItem('y=x^2','p'),live])});assert.ok(changed.result.ok);assert.equal(changed.result.value.rows.find(r=>r.id==='live')?.result.ok,false);
 const snapshot=createDocumentStore({...createEmptyDocument(),items:[p,live]}).getSnapshot(),work={document:snapshot.document,selection:snapshot.session,workspace:defaultWorkspaceLayout,work:newWork(),resources:[]},file=await exportPortable(work),read=await readPortable(file);assert.deepEqual(read.document.items,work.document.items);const json=JSON.parse(await file.text());assert.ok(json.requiredCapabilities.includes('plot.parameter-features.v1'));json.requiredCapabilities=json.requiredCapabilities.filter((c:string)=>c!=='plot.parameter-features.v1');await assert.rejects(()=>readPortable(new Blob([JSON.stringify(json)])),/capability/);
});
test('P4 live parameter root ordering follows t rather than changing Cartesian X and rejects malformed space metadata',async()=>{
 const featureBinding=copyFeatureBinding({kind:'root',parameter:true,symbol:'P_1',sources:['p'],interval:[-2,2],ordinal:0,expectedCount:2}),live={...createMathItem(featureSource(featureBinding),'live'),featureBinding};
 for(const a of [2,-3]){const out=await run({rows:calculatorRows([createMathItem('a='+a,'a'),{...createMathItem('(a*t,t^2-1)','p'),parameterBounds:{min:'-2',max:'2'}},live])});assert.ok(out.result.ok);const point=out.result.value.rows.find(row=>row.id==='live')!.result;assert.ok(point.ok&&point.value.kind==='point',JSON.stringify(point));close(point.value.coordinates[0],-a);close(point.value.coordinates[1],0);}
 for(const parameter of [false,0,'t',undefined])assert.throws(()=>copyFeatureBinding({...featureBinding,parameter}));let reads=0;assert.throws(()=>copyFeatureBinding({...featureBinding,get parameter(){reads++;return true;}}));assert.equal(reads,0);
 const snapshot={rows:[curve('(t^2,t)')],inspection:{sourceId:'p',mode:'trace' as const,parameter:true as const,x:1,viewport}},out=await run(snapshot),wire={...out,type:'result',sessionId:'s',requestId:'r',...versions};assert.equal(isComputeSnapshot({...snapshot,inspection:{...snapshot.inspection,parameter:false}}),false);
 const bad=structuredClone(wire);assert.ok(bad.inspection?.ok);(bad.inspection.value.points[0] as {parameter:number}).parameter=Infinity;assert.equal(isComputeResponse(bad),false);
});
