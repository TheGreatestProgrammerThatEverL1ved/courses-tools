import test from 'node:test';
import assert from 'node:assert/strict';
import {createEmptyDocument,copyDocument} from '../../src/state/document.ts';
import {createMathItem} from '../../src/state/items.ts';
import {newWork} from '../../src/persistence/work.ts';
import {defaultWorkspaceLayout} from '../../src/state/workspace.ts';
import {exportPortable,readPortable} from '../../src/persistence/serialize.ts';
import {createSnapshotEvaluator} from '../../src/workers/evaluate.ts';
import {createCalculatorRuntime} from '../../src/calculator/dependencies.ts';
const capture=(document:ReturnType<typeof createEmptyDocument>)=>({document,selection:{selectedEntityId:null,selectedNetworkId:null,selectedItemId:null,numericDraft:null},workspace:defaultWorkspaceLayout,resources:[],work:newWork()});
const get=async(document:ReturnType<typeof createEmptyDocument>,id:string)=>{
 const rows=document.items.flatMap(i=>i.kind==='math'?[{id:i.id,source:i.source,...(i.legacySyntax?{legacySyntax:true as const}:{})}]:[]),out=await createSnapshotEvaluator()({rows},()=>false);
 assert.ok(out?.result.ok);const r=out.result.value.rows.find(r=>r.id===id)!.result;assert.ok(r.ok&&r.value.kind==='scalar',JSON.stringify(r));return r.value.value;
};
test('P4 legacy v1 preserves old authored tau product, Greek tau and scalar r through new portable roundtrip',async()=>{
 const items=['t=2','a=3','u=4','tau','\\tau=7','\\tau+1','r=3','r+1','n=2','d=4','and','o=5','or','root'].map((s,i)=>createMathItem(s,`i${i}`));
 const state=capture(copyDocument({...createEmptyDocument(),items})),data=JSON.parse(await(await exportPortable(state)).text());
 data.requiredCapabilities=data.requiredCapabilities.filter((c:string)=>c!=='calculator.extended-real.v1');
 const old=await readPortable(new Blob([JSON.stringify(data)]));
 assert.ok(old.document.items.filter(i=>i.kind==='math').every(i=>i.legacySyntax));
 assert.equal(await get(old.document,'i3'),24);assert.equal(await get(old.document,'i5'),8);assert.equal(await get(old.document,'i7'),4);assert.equal(await get(old.document,'i10'),24);assert.equal(await get(old.document,'i12'),15);assert.equal(await get(old.document,'i13'),150);
 assert.deepEqual(old.document.items.map(i=>i.id),items.map(i=>i.id));assert.deepEqual(old.document.items.map(i=>i.kind==='math'?i.source:''),items.map(i=>i.source));
 const exported=await exportPortable(old),restored=await readPortable(exported);assert.deepEqual(restored.document,old.document);assert.equal(await get(restored.document,'i3'),24);
 const bad=JSON.parse(await exported.text());bad.document.items[0].legacySyntax=false;await assert.rejects(readPortable(new Blob([JSON.stringify(bad)])));
});
test('P4 modern files explicitly mark semantics and keep new math/plane source roundtrip',async()=>{
 const state=capture(copyDocument({...createEmptyDocument(),items:[createMathItem('tau','constant'),createMathItem('x^2+y^2<=1','region'),createMathItem('y=cases(x>=0:sqrt(x),0)','piecewise')]}));
 const first=await exportPortable(state),restored=await readPortable(first);
 assert.deepEqual(restored.document,state.document);assert.equal(await get(restored.document,'constant'),2*Math.PI);
 const second=JSON.parse(await(await exportPortable(restored)).text());assert.deepEqual(second,JSON.parse(await first.text()));
 second.requiredCapabilities.push('future.shape.v999');await assert.rejects(readPortable(new Blob([JSON.stringify(second)])));
});
test('P4 source profiles reject accessors and cached scalars cannot bypass lowered semantic budgets',()=>{
 const r=createCalculatorRuntime('radians',{width:800,height:400});const doc=r.evaluate([{id:'a',source:'2+3'}]);assert.ok(doc.ok&&doc.value.rows[0].result.ok);
 const limited=r.evaluate([{id:'a',source:'2+3'}],{maxOperations:1});assert.ok(limited.ok&&!limited.value.rows[0].result.ok);if(limited.ok&&!limited.value.rows[0].result.ok)assert.equal(limited.value.rows[0].result.diagnostic.code,'operation-budget');
 const malicious=Object.defineProperty({id:'a',source:'2'},'legacySyntax',{enumerable:true,get(){assert.fail('getter executed');}});
 assert.equal(r.evaluate([malicious]).ok,false);
});
test('P4 parameter bounds have their own portable capability and stable IDs',async()=>{
 const item={...createMathItem('(cos(t),sin(t))','param'),parameterBounds:{min:'0',max:'pi'}};
 const state=capture(copyDocument({...createEmptyDocument(),items:[item]})),file=await exportPortable(state),data=JSON.parse(await file.text());assert.ok(data.requiredCapabilities.includes('plot.parameter-bounds.v1'));
 const restored=await readPortable(file);assert.deepEqual(restored.document,state.document);assert.equal(restored.document.items[0].id,'param');
 data.requiredCapabilities=data.requiredCapabilities.filter((c:string)=>c!=='plot.parameter-bounds.v1');await assert.rejects(readPortable(new Blob([JSON.stringify(data)])),/capability/);
});
