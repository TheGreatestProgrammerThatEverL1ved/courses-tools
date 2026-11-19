import test from 'node:test';
import assert from 'node:assert/strict';
import {createNetwork,setNetworkValue,copyNetwork} from '../../src/network/model.ts';
import {bindingSource} from '../../src/network/bindings.ts';
import type {NetworkBinding} from '../../src/network/bindings.ts';
import {createSnapshotEvaluator} from '../../src/workers/evaluate.ts';
import type {ComputeSnapshot} from '../../src/workers/protocol.ts';
import {isComputeSnapshot,isComputeResponse} from '../../src/workers/protocol.ts';
import {copyFeatureBinding,featureSource} from '../../src/math/analysis/feature-binding.ts';
import {createEmptyDocument,createMathItem,createDocumentStore,defaultWorkspaceLayout} from '../../src/state/index.ts';
import {exportPortable,readPortable} from '../../src/persistence/serialize.ts';
import {newWork} from '../../src/persistence/work.ts';
import {calculatorRows} from '../../src/calculator/tables/projection.ts';
const viewport={xMin:-3,xMax:3,yMin:-8,yMax:8,width:400,height:400};
const versions={documentEpoch:0,mathRevision:0,inputRevision:0,viewportRevision:0};
function linear(){let model=createNetwork(1,[],1),neuron=model.layers[0].neurons[0];model=copyNetwork({...model,layers:model.layers.map(l=>({...l,activation:'identity'}))});model=setNetworkValue(setNetworkValue(model,neuron.weights[0].id,2),neuron.bias.id,-1);return model;}
async function evaluate(snapshot:ComputeSnapshot,evaluator=createSnapshotEvaluator()){
 assert.ok(isComputeSnapshot(snapshot),JSON.stringify(snapshot));const out=await evaluator(snapshot,()=>false);assert.ok(out?.result.ok);assert.ok(isComputeResponse({...out,type:'result',sessionId:'s',requestId:'r',...versions}),JSON.stringify(out));return out;
}
const close=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);
test('P4 NN inspection uses the original compiled scalar and parameter slices for trace, roots, intersections and loss extrema',async()=>{
 let model=linear();const neuron=model.layers[0].neurons[0],binding:NetworkBinding={networkId:model.id,neuronId:neuron.id,quantity:'a'},row={id:'nn',source:bindingSource(binding)},base={rows:[row,{id:'line',source:'y=x'}],network:{model,bindings:[{rowId:row.id,binding}]}};
 for(const mode of ['trace','roots','intersections'] as const){const out=await evaluate({...base,inspection:{sourceId:'nn',mode,viewport,...(mode==='trace'?{x:2}:{}),...(mode==='intersections'?{otherId:'line'}:{})}});assert.ok(out.inspection?.ok,JSON.stringify(out));assert.equal(out.inspection.value.status,'complete');const p=out.inspection.value.points[0];assert.equal(out.inspection.value.points.length,1);close(p.coordinates[0],mode==='trace'?2:mode==='roots'?.5:1);close(p.coordinates[1],mode==='trace'?3:mode==='roots'?0:1);}
 model=setNetworkValue(model,model.inputs[0].id,2);const loss:NetworkBinding={networkId:model.id,quantity:'loss',parameterId:neuron.weights[0].id,targets:[{neuronId:neuron.id,value:3}]},out=await evaluate({rows:[{id:'loss',source:bindingSource(loss)}],network:{model,bindings:[{rowId:'loss',binding:loss}]},inspection:{sourceId:'loss',mode:'extrema',viewport}});assert.ok(out.inspection?.ok,JSON.stringify(out));const minimum=out.inspection.value.points.find(p=>p.kind==='minimum');assert.ok(minimum,JSON.stringify(out.inspection));close(minimum.coordinates[0],2);close(minimum.coordinates[1],0);
});
test('P4 live NN roots and trace invalidate on model edits in the same evaluator; missing source never publishes an old coordinate',async()=>{
 let model=linear();const neuron=model.layers[0].neurons[0],binding:NetworkBinding={networkId:model.id,neuronId:neuron.id,quantity:'a'},root=copyFeatureBinding({kind:'root',sources:['nn'],symbol:'P_1',interval:[-3,3],ordinal:0,expectedCount:1}),trace=copyFeatureBinding({kind:'trace',sources:['nn'],symbol:'P_2',x:2}),rows=[{id:'nn',source:bindingSource(binding)},{id:'root',source:featureSource(root),featureBinding:root},{id:'trace',source:featureSource(trace),featureBinding:trace}],evaluator=createSnapshotEvaluator();
 const run=async()=>evaluate({rows,network:{model,bindings:[{rowId:'nn',binding}]}},evaluator),point=(out:Awaited<ReturnType<typeof run>>,id:string)=>{assert.ok(out.result.ok);const value=out.result.value.rows.find(r=>r.id===id)!.result;assert.ok(value.ok&&value.value.kind==='point',JSON.stringify(value));return value.value.coordinates;};
 let out=await run();close(point(out,'root')[0],.5);assert.deepEqual(point(out,'trace'),[2,3]);model=setNetworkValue(model,neuron.bias.id,1);out=await run();close(point(out,'root')[0],-.5);assert.deepEqual(point(out,'trace'),[2,5]);
 const missing=await evaluate({rows,network:{bindings:[{rowId:'nn',binding}]}},evaluator);assert.ok(missing.result.ok);for(const id of ['root','trace']){const r=missing.result.value.rows.find(r=>r.id===id)!.result;assert.ok(!r.ok);assert.match(r.diagnostic.message,/missing-source/);}
});
test('P4 live NN feature files retain ID dependency and one shared Undo without expanded model formulas',async()=>{
 const model=linear(),binding:NetworkBinding={networkId:model.id,neuronId:model.layers[0].neurons[0].id,quantity:'a'},live=copyFeatureBinding({kind:'trace',symbol:'P_1',sources:['nn'],x:2}),source={...createMathItem(bindingSource(binding),'nn'),binding},store=createDocumentStore({...createEmptyDocument(),network:model,items:[source]}),before=store.getSnapshot();
 store.dispatch({type:'add-items',items:[{...createMathItem(featureSource(live),'live'),featureBinding:live}],afterId:'nn'});const after=store.getSnapshot();assert.equal(after.history.undoDepth,before.history.undoDepth+1);store.undo();assert.deepEqual(store.getSnapshot().document,before.document);store.redo();
 const file=await exportPortable({document:after.document,selection:after.session,workspace:defaultWorkspaceLayout,resources:[],work:newWork()}),read=await readPortable(file);assert.deepEqual(read.document,after.document);const json=JSON.parse(await file.text());assert.ok(json.requiredCapabilities.includes('plot.network-features.v1'));json.requiredCapabilities=json.requiredCapabilities.filter((cap:string)=>cap!=='plot.network-features.v1');await assert.rejects(()=>readPortable(new Blob([JSON.stringify(json)])),/capability/);const out=await evaluate({rows:calculatorRows(read.document.items),network:{model:read.document.network,bindings:[{rowId:'nn',binding}]}});assert.ok(out.result.ok);assert.deepEqual(out.result.value.rows.find(r=>r.id==='live')?.result,{ok:true,value:{kind:'point',coordinates:[2,3]}});
});
