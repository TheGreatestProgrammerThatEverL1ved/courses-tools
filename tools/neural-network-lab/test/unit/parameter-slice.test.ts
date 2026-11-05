import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createNetwork,copyNetwork,setNetworkValue,resizeNetwork} from '../../src/network/model.ts';
import {networkCurve,computeNetwork} from '../../src/network/compute.ts';
import {bindingFormula,bindingSource,bindingExists,isNetworkBinding} from '../../src/network/bindings.ts';
import type {NetworkBinding} from '../../src/network/bindings.ts';
import {createSnapshotEvaluator} from '../../src/workers/evaluate.ts';
import {isComputeSnapshot,networkFrameMatches} from '../../src/workers/protocol.ts';
import {createDocumentStore,createMathItem} from '../../src/state/index.ts';
import {exportPortable,preparePortable} from '../../src/persistence/serialize.ts';
import {createCalculatorRuntime} from '../../src/calculator/dependencies.ts';
function example(){
 let n=createNetwork(1,[1],2);n=copyNetwork({...n,layers:n.layers.map(l=>({...l,activation:'identity'}))});
 const h=n.layers[0].neurons[0],[y1,y2]=n.layers[1].neurons;
 for(const [id,value] of [[n.inputs[0].id,2],[h.weights[0].id,3],[h.bias.id,1],[y1.weights[0].id,2],[y1.bias.id,-1],[y2.weights[0].id,-1],[y2.bias.id,4]] as const)n=setNetworkValue(n,id,value);
 return {n,h,y1,y2};
}
const number=(r:any):number=>{assert.equal(r.ok,true,JSON.stringify(r));return r.value;};
const close=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-9,`${a} != ${b}`);
test('C1 MSE avoids intermediate overflow in evaluator, current point, bounds and independent copy',()=>{
 let n=createNetwork(1,[],2);n=copyNetwork({...n,layers:n.layers.map(l=>({...l,activation:'identity'}))});
 const [a,b]=n.layers[0].neurons;
 for(const neuron of [a,b])n=setNetworkValue(n,neuron.weights[0].id,0);
 n=setNetworkValue(n,a.bias.id,1.5e154);
 const binding:NetworkBinding={networkId:n.id,parameterId:a.bias.id,quantity:'loss',targets:[{neuronId:a.id,value:0},{neuronId:b.id,value:0}]};
 const expected=1.125e308,curve=networkCurve(n,binding);
 const relative=(value:number)=>assert.ok(Math.abs(value/expected-1)<2e-14,`${value} != ${expected}`);
 relative(number(curve.evaluate(1.5e154,1000)));
 const frame=computeNetwork({model:n,bindings:[{rowId:'loss',binding}]});
 relative(frame.points.loss.coordinates[1]);assert.ok(networkFrameMatches(frame,{model:n,bindings:[{rowId:'loss',binding}]}));
 const bounds=curve.enclose(1.49e154,1.51e154);assert.equal(bounds.domain,'valid');assert.ok(bounds.range.every(Number.isFinite));
 for(const x of [1.49e154,1.5e154,1.51e154]){const expectedAt=(x/2)*x;assert.ok(bounds.range[0]<=expectedAt&&bounds.range[1]>=expectedAt);assert.ok(bounds.slope[0]<=x&&bounds.slope[1]>=x);}
 const calc=createCalculatorRuntime(),copy=calc.prepareExplicitCurve({id:'copy',source:'y='+bindingFormula(n,binding,true)});assert.ok(copy.ok,JSON.stringify(copy));
 if(copy.ok)relative(number(calc.evaluateExplicitCurve(copy.value,1.5e154)));
 assert.equal(curve.evaluate(2e154,1000).ok,false);assert.equal(curve.enclose(2e154,2.1e154).domain,'uncertain');
 assert.equal(computeNetwork({model:setNetworkValue(n,a.bias.id,2e154),bindings:[{rowId:'loss',binding}]}).points.loss,undefined);
 if(copy.ok)assert.equal(calc.evaluateExplicitCurve(copy.value,2e154).ok,false);
});
test('C1-LINK independent weight/bias→hidden/output and all-output MSE; fixed inputs, formulas and slope bounds',()=>{
 const {n,h,y1,y2}=example(),before=JSON.stringify(n);
 const cases:[NetworkBinding,(x:number)=>number,(x:number)=>number][]=[
  [{networkId:n.id,parameterId:h.weights[0].id,neuronId:h.id,quantity:'a'},x=>2*x+1,()=>2],
  [{networkId:n.id,parameterId:h.bias.id,neuronId:y1.id,quantity:'a'},x=>11+2*x,()=>2],
  [{networkId:n.id,parameterId:h.weights[0].id,quantity:'loss',targets:[{neuronId:y1.id,value:5},{neuronId:y2.id,value:1}]},x=>((4*x-4)**2+(2-2*x)**2)/2,x=>20*x-20],
 ];
 const calc=createCalculatorRuntime();
 for(const [b,expected,derivative] of cases){
  const curve=networkCurve(n,b),copy=calc.prepareExplicitCurve({id:'copy',source:'y='+bindingFormula(n,b,true)});assert.ok(copy.ok,JSON.stringify(copy));
  for(const x of [-2,0,1,3,5]){
   close(number(curve.evaluate(x,1000)),expected(x));if(copy.ok)close(number(calc.evaluateExplicitCurve(copy.value,x)),expected(x));
   const bound=curve.enclose(x,x+.125);for(const xx of [x,x+.0625,x+.125]){assert.ok(bound.range[0]<=expected(xx)&&bound.range[1]>=expected(xx));assert.ok(bound.slope[0]<=derivative(xx)&&bound.slope[1]>=derivative(xx));}
  }
 }
 assert.equal(JSON.stringify(n),before); // no sequential replacement of current inputs/parameters
 const loss=cases[2][0],frame=computeNetwork({model:n,bindings:[{rowId:'loss',binding:loss}]});
 assert.deepEqual(frame.points.loss.coordinates,[3,40]);assert.ok(networkFrameMatches(frame,{model:n,bindings:[{rowId:'loss',binding:loss}]}));
 assert.equal(networkFrameMatches({...frame,points:{loss:{kind:'point',coordinates:[2,40]}}},{model:n,bindings:[{rowId:'loss',binding:loss}]}),false);
});
test('C1-LINK sigmoid/ReLU chain, downstream independent parameter and overflow diagnostics',()=>{
 const {n,h,y1}=example(),b:NetworkBinding={networkId:n.id,parameterId:h.weights[0].id,neuronId:y1.id,quantity:'a'};
 for(const activation of ['sigmoid','relu'] as const){const model=copyNetwork({...n,layers:n.layers.map((l,i)=>i===0?{...l,activation}:l)}),curve=networkCurve(model,b);
  for(const x of [-2,-.5,0,2]){const value=activation==='sigmoid'?1/(1+Math.exp(-(2*x+1))):Math.max(0,2*x+1);close(number(curve.evaluate(x,1000)),2*value-1);}
 }
 const downstream={...b,parameterId:y1.bias.id,neuronId:h.id};assert.equal(number(networkCurve(n,downstream).evaluate(900,1000)),7);
 assert.equal(networkCurve(n,b).evaluate(Number.MAX_VALUE,1000).ok,false);
});
test('C1-LINK Worker schema, bounded MSE geometry, model changes and rejected stale result matches',async()=>{
 const {n,h,y1,y2}=example(),binding:NetworkBinding={networkId:n.id,parameterId:h.weights[0].id,quantity:'loss',targets:[{neuronId:y1.id,value:5},{neuronId:y2.id,value:1}]};
 const row={id:'mse',source:bindingSource(binding)},request={model:n,bindings:[{rowId:row.id,binding}]};
 const snapshot={rows:[row],network:request,plot:{automatic:true as const,curves:[],viewport:{xMin:-1,xMax:4,yMin:-1,yMax:95,width:800,height:600}}};
 assert.equal(isComputeSnapshot(snapshot),true);const result=await createSnapshotEvaluator()(snapshot,()=>false);assert.ok(result?.geometry);const g=result.geometry.curves[0].result;assert.ok(g.ok);if(!g.ok||'kind'in g.value)return;
 assert.equal(g.value.status,'sampled');for(const seg of g.value.segments)for(const [x,y] of seg)close(y,10*(x-1)**2);
 assert.ok(g.value.stats.evaluations<=20000&&g.value.stats.vertices<=8192);
 const changed=setNetworkValue(n,n.inputs[0].id,4);assert.notEqual(number(networkCurve(changed,binding).evaluate(3,1000)),40);assert.equal(networkFrameMatches(result.network,{...request,model:changed}),false);
 assert.equal(await createSnapshotEvaluator()(snapshot,()=>true),undefined);
 for(const bad of [{...binding,targets:[]},{...binding,targets:[binding.targets[0],binding.targets[0]]},{...binding,targets:[{neuronId:y1.id,value:Infinity}]},{...binding,neuronId:y1.id}])assert.equal(isNetworkBinding(bad),false);
 assert.equal(bindingExists(n,{...binding,parameterId:n.inputs[0].id}),false);
 assert.equal(bindingExists(resizeNetwork(n,1,[1],3),binding),false);
});
test('C1-LINK immutable targets, capability-gated roundtrip, target edit Undo/Redo, missing source and independent copy',async()=>{
 const {n,h,y1,y2}=example(),store=createDocumentStore();const targets=[{neuronId:y1.id,value:5},{neuronId:y2.id,value:1}];
 const binding:NetworkBinding={networkId:n.id,parameterId:h.weights[0].id,quantity:'loss',targets};const item={...createMathItem(bindingSource(binding)),binding};
 store.dispatch({type:'set-network',network:n});store.dispatch({type:'add-items',items:[item]});store.selectItem(item.id);targets[0].value=99;
 const original=store.getSnapshot();assert.equal((original.document.items.at(-1) as typeof item).binding.targets[0].value,5);assert.equal(original.session.selectedNetworkId,h.weights[0].id);
 const changed={...binding,targets:[{neuronId:y1.id,value:6},{neuronId:y2.id,value:2}]};store.dispatch({type:'set-binding',id:item.id,binding:changed});assert.ok(store.getSnapshot().versions.mathRevision>original.versions.mathRevision);store.undo();assert.deepEqual(store.getSnapshot().document,original.document);store.redo();
 const s=store.getSnapshot(),work={document:s.document,selection:s.session,workspace:s.workspace,work:s.work,resources:s.resources};const data=JSON.parse(await(await exportPortable(work)).text());assert.ok(data.requiredCapabilities.includes('network.parameter-slice.v1'));
 const imported=await preparePortable(data);assert.deepEqual(imported.document,s.document);
 const bad=structuredClone(data);bad.requiredCapabilities=bad.requiredCapabilities.filter((c:string)=>c!=='network.parameter-slice.v1');await assert.rejects(preparePortable(bad),/capability/);
 store.dispatch({type:'copy-linked',id:item.id});const independent=store.getSnapshot().document.items.at(-1)!;assert.ok(independent.kind==='math'&&!independent.binding);
 store.dispatch({type:'set-network'});assert.equal(bindingExists(store.getSnapshot().document.network,binding),false);store.undo();assert.equal(bindingExists(store.getSnapshot().document.network,binding),true);
});
