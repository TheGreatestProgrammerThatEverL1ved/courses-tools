import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createNetwork, copyNetwork, resizeNetwork, setNetworkValue, parameters } from '../../src/network/model.ts';
import { teachingNetwork, randomize } from '../../src/network/presets.ts';
import { forward } from '../../src/network/forward.ts';
import { bindingFormula, bindingExists, bindingSource } from '../../src/network/bindings.ts';
import { networkCurve } from '../../src/network/compute.ts';
import { createSnapshotEvaluator } from '../../src/workers/evaluate.ts';
import { isComputeSnapshot, isComputeResponse, networkFrameMatches } from '../../src/workers/protocol.ts';
import { createDocumentStore, createMathItem } from '../../src/state/index.ts';
import type { NetworkBinding } from '../../src/network/bindings.ts';
const close=(actual:number,expected:number)=>assert.ok(Math.abs(actual-expected)<=1e-8,`${actual} != ${expected}`);
const number=(r:{ok:boolean;value?:number})=>{assert.equal(r.ok,true);return r.value!;};
const viewport={xMin:-2,xMax:5,yMin:-2,yMax:12,width:500,height:400};

test('NN контроль: незалежні x=0/2/4 fixtures, z/a; Identity=10 без зміни параметрів',()=>{
 const n=teachingNetwork(),a=n.layers[0].neurons,b=n.layers[1].neurons[0];
 const fixtures=[{x:0,h1:0.006692850924284855,h2:0.0000003059022269256247,y:0.00669254502205793},{x:2,h1:0.9933071490757153,h2:0.006692850924284855,y:0.9866142981514305},{x:4,h1:0.999999694097773,h2:0.9933071490757153,y:0.006692545022057739}];
 for(const f of fixtures){const values=forward(n,f.x);close(number(values.neurons[a[0].id].a),f.h1);close(number(values.neurons[a[1].id].a),f.h2);close(number(values.neurons[b.id].a),f.y);close(number(values.neurons[a[0].id].z),5*f.x-5);}
 const identity=copyNetwork({...n,layers:n.layers.map((l,i)=>i===0?{...l,activation:'identity'}:l)});
 for(const x of [-10,0,2,4,20])close(number(forward(identity,x).neurons[b.id].a),10);
 assert.deepEqual(parameters(identity),parameters(n));
});
test('NN direct 2x−3, negative/zero/>1, independent weights, overflow stays error through sigmoid',()=>{
 let n=createNetwork(1,[],1);const neuron=n.layers[0].neurons[0];n=setNetworkValue(setNetworkValue(n,neuron.weights[0].id,2),neuron.bias.id,-3);
 for(const x of [-4,0,2,10])assert.equal(number(forward(n,x).neurons[neuron.id].a),2*x-3);
 const zero=setNetworkValue(n,neuron.weights[0].id,0);assert.equal(number(forward(zero,20).neurons[neuron.id].a),-3);
 const many=createNetwork(2,[],2),w=many.layers[0].neurons[0].weights;const changed=setNetworkValue(many,w[0].id,-2.75);assert.equal(changed.layers[0].neurons[0].weights[1].value,1);assert.equal(many.layers[0].neurons[0].weights[0].value,1);
 const huge=copyNetwork({...setNetworkValue(n,neuron.weights[0].id,1e308),layers:[{...setNetworkValue(n,neuron.weights[0].id,1e308).layers[0],activation:'sigmoid'}]});
 assert.equal(forward(huge,2).neurons[neuron.id].z.ok,false);assert.equal(forward(huge,2).neurons[neuron.id].a.ok,false);
});
test('resize retains survivors/output, drops only vanished edges, never reuses deleted IDs',()=>{
 const n=teachingNetwork(),output=n.layers[1],hidden=n.layers[0],smaller=resizeNetwork(n,1,[1],1);
 assert.equal(smaller.layers[1].id,output.id);assert.deepEqual(smaller.layers[0].neurons[0],hidden.neurons[0]);assert.equal(smaller.layers[1].neurons[0].weights[0].id,output.neurons[0].weights[0].id);
 const bigger=resizeNetwork(smaller,2,[2,3],2);assert.equal(bigger.layers[0].neurons[0].id,hidden.neurons[0].id);assert.notEqual(bigger.layers[0].neurons[1].id,hidden.neurons[1].id);
 assert.equal(bigger.layers.at(-1)!.neurons[0].id,output.neurons[0].id);assert.equal(bigger.inputs[1].value,0);assert.ok(bigger.layers[1].neurons.every(neuron=>neuron.bias.value===0&&neuron.weights.every(w=>w.value===1)));
 assert.equal(new Set(parameters(bigger).map(p=>p.id)).size,parameters(bigger).length);
 const direct=resizeNetwork(n,1,[],1);assert.equal(direct.layers.length,1);assert.equal(direct.layers[0].neurons[0].id,output.neurons[0].id);assert.equal(direct.layers[0].neurons[0].weights[0].from,n.inputs[0].id);assert.notEqual(direct.layers[0].neurons[0].weights[0].id,output.neurons[0].weights[0].id);
 assert.throws(()=>resizeNetwork(n,0,[],1));assert.throws(()=>setNetworkValue(n,n.id,4));assert.throws(()=>setNetworkValue(n,n.inputs[0].id,NaN));
});
test('random explicit independent distributions, scales/offsets, immutable parameters, reproducible source',()=>{
 const n=teachingNetwork(),settings={weights:{distribution:'uniform' as const,scale:3,offset:-1},biases:{distribution:'normal' as const,scale:0,offset:7}};
 const sequence=[0,.25,.5,.75];let i=0;const randomized=randomize(n,settings,()=>sequence[i++%4]);
 assert.deepEqual(randomized.inputs,n.inputs);assert.equal(randomized.layers[0].neurons[0].bias.value,7);assert.equal(randomized.layers[0].neurons[0].weights[0].value,-1);
 assert.deepEqual(parameters(randomized).map(p=>p.id),parameters(n).map(p=>p.id));assert.equal(n.layers[0].neurons[0].bias.value,-5);
 const normal=randomize(n,{weights:{distribution:'normal',scale:2,offset:-3},biases:{distribution:'uniform',scale:0,offset:4}},(()=>{let at=0;const sequence=[0,1-Math.exp(-.5),0];return ()=>sequence[at++%sequence.length];})());
 close(normal.layers[0].neurons[0].weights[0].value,-1);assert.equal(normal.layers[0].neurons[0].bias.value,4);
 assert.throws(()=>randomize(n,{...settings,weights:{...settings.weights,scale:Infinity}}));assert.throws(()=>randomize(n,settings,()=>1));
});
test('binding missing/Undo, independent copy expands fixed inputs and survives edits/removal',()=>{
 const store=createDocumentStore(),n=teachingNetwork(),b:NetworkBinding={networkId:n.id,neuronId:n.layers[0].neurons[1].id,quantity:'a'},item={...createMathItem(bindingSource(b)),binding:b};
 store.dispatch({type:'set-network',network:n});store.dispatch({type:'add-items',items:[item]});store.selectItem(item.id);assert.equal(store.getSnapshot().session.selectedNetworkId,b.neuronId);
 store.dispatch({type:'copy-linked',id:item.id});const copy=store.getSnapshot().document.items.at(-1)!;assert.equal(copy.kind,'math');if(copy.kind!=='math')return;assert.equal(copy.binding,undefined);assert.match(copy.source,/sigmoid/);assert.ok(!copy.source.includes('network:'));
 store.dispatch({type:'resize-network',inputs:1,hidden:[1],outputs:1});assert.equal(bindingExists(store.getSnapshot().document.network,b),false);
 store.undo();assert.equal(bindingExists(store.getSnapshot().document.network,b),true);store.redo();assert.equal(bindingExists(store.getSnapshot().document.network,b),false);
 store.dispatch({type:'set-network'});assert.equal(store.getSnapshot().document.items.find(i=>i.id===copy.id)?.kind,'math');assert.equal((store.getSnapshot().document.items.find(i=>i.id===copy.id) as typeof copy).source,copy.source);
 assert.throws(()=>store.setItemSource(item.id,'x'));assert.throws(()=>bindingFormula(n,{...b,neuronId:'gone'},true));
});
test('network store input/math/style revisions and gesture history/epoch interruption',()=>{
 const store=createDocumentStore(),n=teachingNetwork(),id=n.layers[0].neurons[0].bias.id;store.dispatch({type:'set-network',network:n});const before=store.getSnapshot();
 store.beginTransaction();store.updateTransaction({type:'network-value',id,value:-4});store.updateTransaction({type:'network-value',id,value:-3});store.commitTransaction();assert.equal(store.getSnapshot().history.undoDepth,before.history.undoDepth+1);store.undo();assert.equal(store.getSnapshot().document.network!.layers[0].neurons[0].bias.value,-5);store.redo();assert.equal(store.getSnapshot().document.network!.layers[0].neurons[0].bias.value,-3);
 const versions=store.getSnapshot().versions;store.dispatch({type:'network-value',id:n.inputs[0].id,value:2});assert.equal(store.getSnapshot().versions.mathRevision,versions.mathRevision);assert.equal(store.getSnapshot().versions.inputRevision,versions.inputRevision+1);
 const revisions=store.getSnapshot().versions;store.dispatch({type:'network-slider',id,settings:{min:-100,max:100,step:.01}});assert.deepEqual(store.getSnapshot().versions,revisions);
 store.beginTransaction();const token=store.getTransactionToken();store.updateTransaction({type:'network-value',id,value:500});store.replaceDocument(before.document);assert.notEqual(store.getTransactionToken(),token);assert.equal(store.getSnapshot().document.network!.layers[0].neurons[0].bias.value,-5);assert.throws(()=>store.updateTransaction({type:'network-value',id,value:9}));
});
test('2×2 slice independent values, derivatives and fixed-input copy',()=>{
 let n=createNetwork(2,[],2);const [a,b]=n.layers[0].neurons;
 for(const [id,v] of [[n.inputs[0].id,3],[n.inputs[1].id,4],[a.weights[0].id,2],[a.weights[1].id,-1],[a.bias.id,5],[b.weights[0].id,0],[b.weights[1].id,3],[b.bias.id,-2]] as const)n=setNetworkValue(n,id,v);
 const bind:NetworkBinding={networkId:n.id,neuronId:a.id,quantity:'a'};const curve=networkCurve(n,bind);
 for(const x of [-2,0,3,5]){assert.equal(number(curve.evaluate(x,1000)),2*x+1);const enclosure=curve.enclose(x,x+.1);assert.ok(enclosure.range[0]<=2*x+1&&enclosure.range[1]>=2*(x+.1)+1);assert.ok(enclosure.slope[0]<=2&&enclosure.slope[1]>=2);}
 assert.equal(number(forward(n).neurons[a.id].a),7);assert.equal(number(forward(n).neurons[b.id].a),10);assert.match(bindingFormula(n,bind,true),/\(4\)/);
 const swapped=copyNetwork({...n,sweepInputId:n.inputs[1].id});assert.equal(number(networkCurve(swapped,bind).evaluate(6,1000)),5);assert.equal(number(forward(swapped).neurons[a.id].a),7);
});
test('Worker atomic formula/forward/curve/point; full DAG avoids 8-slot helpers',async()=>{
 const n=teachingNetwork(),binding:NetworkBinding={networkId:n.id,neuronId:n.layers[1].neurons[0].id,quantity:'a'},row={id:'linked',source:bindingSource(binding)};
 const request={model:n,bindings:[{rowId:row.id,binding}]},snapshot={rows:[row],network:request,plot:{automatic:true as const,curves:[],viewport}};
 assert.ok(isComputeSnapshot(snapshot));const evaluated=await createSnapshotEvaluator()(snapshot,()=>false);assert.ok(evaluated?.network);assert.ok(evaluated.geometry);assert.equal(evaluated.geometry.curves.length,1);assert.deepEqual(evaluated.network.points.linked.coordinates,[0,0.00669254502205793]);
 assert.ok(networkFrameMatches(evaluated.network,request));assert.ok(!networkFrameMatches({...evaluated.network,networkId:'old'},request));
 const response={type:'result',sessionId:'s',requestId:'r',documentEpoch:0,mathRevision:1,inputRevision:0,viewportRevision:0,...evaluated};assert.ok(isComputeResponse(response));
 const curve=evaluated.geometry.curves[0].result;assert.ok(curve.ok);if(!curve.ok||'kind' in curve.value)return;
 assert.equal(curve.value.status,'sampled');for(const segment of curve.value.segments)for(const [x,y] of segment)close(y,1/(1+Math.exp(-(5*x-5)))-1/(1+Math.exp(-(5*x-15))));
 const big=createNetwork(4,[32,32],4),b:NetworkBinding={networkId:big.id,neuronId:big.layers.at(-1)!.neurons[0].id,quantity:'a'};
 const result=await createSnapshotEvaluator()({rows:[{id:'large',source:bindingSource(b)}],network:{model:big,bindings:[{rowId:'large',binding:b}]},plot:{automatic:true,curves:[],viewport,budget:{maxTimeMs:100}}},()=>false);
 assert.equal(result?.result.ok,true);assert.equal(result?.geometry?.curves.length,1);assert.equal(result?.geometry?.diagnostic,undefined);
});
test('Worker missing-source is local and cancellation does not publish partial network groups',async()=>{
 const n=teachingNetwork(),binding:NetworkBinding={networkId:n.id,neuronId:'removed',quantity:'a'};
 const snapshot={rows:[{id:'missing',source:bindingSource(binding)},{id:'ok',source:'7'}],network:{model:n,bindings:[{rowId:'missing',binding}]},plot:{automatic:true as const,curves:[],viewport}};
 const outcome=await createSnapshotEvaluator()(snapshot,()=>false);assert.ok(outcome?.result.ok);assert.equal(outcome.result.value.rows[0].result.ok,false);assert.equal(outcome.result.value.rows[1].result.ok,true);assert.match(outcome.network!.formulas.missing,/missing-source/);assert.deepEqual(outcome.network!.points,{});
 assert.equal(await createSnapshotEvaluator()(snapshot,()=>true),undefined);
});

test('expanded independent output is a real editable calculator curve, including scientific numbers and fixed inputs',async()=>{
 const {createCalculatorRuntime}=await import('../../src/calculator/dependencies.ts');const calc=createCalculatorRuntime();
 const n=teachingNetwork(),binding:NetworkBinding={networkId:n.id,neuronId:n.layers.at(-1)!.neurons[0].id,quantity:'a'};
 const source='y='+bindingFormula(n,binding,true),curve=calc.prepareExplicitCurve({id:'copy',source});assert.ok(curve.ok,JSON.stringify(curve));if(!curve.ok)return;
 for(const [x,y] of [[0,.00669254502205793],[2,.9866142981514305],[4,.006692545022057739]])close(number(calc.evaluateExplicitCurve(curve.value,x)),y);
 let direct=createNetwork(2,[],1);const out=direct.layers[0].neurons[0];direct=setNetworkValue(direct,direct.inputs[1].id,2e-12);direct=setNetworkValue(direct,out.weights[0].id,3e-12);direct=setNetworkValue(direct,out.weights[1].id,2);direct=setNetworkValue(direct,out.bias.id,-1e-12);
 const copy=calc.prepareExplicitCurve({id:'scientific',source:'y='+bindingFormula(direct,{networkId:direct.id,neuronId:out.id,quantity:'a'},true)});assert.ok(copy.ok,JSON.stringify(copy));if(copy.ok)assert.ok(Math.abs(number(calc.evaluateExplicitCurve(copy.value,4))-15e-12)<1e-22);
});
test('selecting the active linked row after an edge restores shared neuron selection',()=>{
 const store=createDocumentStore(),network=teachingNetwork(),neuron=network.layers[0].neurons[0],binding:NetworkBinding={networkId:network.id,neuronId:neuron.id,quantity:'a'},item={...createMathItem(bindingSource(binding)),binding};
 store.dispatch({type:'set-network',network});store.dispatch({type:'add-items',items:[item]});store.selectItem(item.id);store.selectNetwork(neuron.weights[0].id);assert.equal(store.getSnapshot().session.selectedItemId,item.id);assert.equal(store.getSnapshot().session.selectedNetworkId,neuron.weights[0].id);store.selectItem(item.id);assert.equal(store.getSnapshot().session.selectedNetworkId,neuron.id);
 store.dispatch({type:'set-network'});store.selectItem(item.id);assert.equal(store.getSnapshot().session.selectedNetworkId,null);
});
test('overflow in an independent neuron does not invalidate another neuron enclosure',()=>{
 let n=createNetwork(1,[],2);n=setNetworkValue(n,n.layers[0].neurons[0].weights[0].id,1e308);const target=n.layers[0].neurons[1];const curve=networkCurve(n,{networkId:n.id,neuronId:target.id,quantity:'a'});
 assert.equal(curve.enclose(2,3).domain,'valid');assert.equal(number(curve.evaluate(2,1000)),2);assert.equal(forward(n,2).neurons[n.layers[0].neurons[0].id].a.ok,false);
});
