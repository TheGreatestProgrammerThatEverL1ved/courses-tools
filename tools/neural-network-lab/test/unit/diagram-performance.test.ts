import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createNetwork,copyNetwork} from '../../src/network/model.ts';
import {createDocumentStore} from '../../src/state/index.ts';
import {diagramEdges,diagramExtent,diagramRasterExtent,closestDiagramEdge,DIAGRAM_PIXEL_LIMIT} from '../../src/network/diagram-layout.ts';
import {createDiagramScheduler} from '../../src/workers/diagram-scheduler.ts';
import {isWireData,isComputeSnapshot} from '../../src/workers/protocol.ts';
import {networkCurve} from '../../src/network/compute.ts';
test('C1-PERF owned immutable network/items survive viewport history; external objects are copied and validated',()=>{
 const store=createDocumentStore(),n=createNetwork(20,Array(10).fill(20),20);store.dispatch({type:'set-network',network:n});const before=store.getSnapshot();
 assert.equal(copyNetwork(n),n);const external:any=structuredClone(n),copy=copyNetwork(external);assert.notEqual(copy,external);external.inputs[0].value=99;assert.equal(copy.inputs[0].value,0);
 const frozen=Object.freeze({...external,inputs:external.inputs});assert.notEqual(copyNetwork(frozen),frozen);external.inputs[0].value=Infinity;assert.throws(()=>copyNetwork(frozen));
 store.dispatch({type:'set-viewport',viewport:{xMin:-2,xMax:2,yMin:-4,yMax:4}});let s=store.getSnapshot();assert.equal(s.document.network,before.document.network);assert.equal(s.document.items,before.document.items);assert.equal(s.versions.mathRevision,before.versions.mathRevision);
 store.undo();s=store.getSnapshot();assert.equal(s.document.network,n);store.redo();assert.equal(store.getSnapshot().document.network,n);
});
test('C1-PERF independent diagram geometry, segment hit tests and bounded raster allocation',()=>{
 const n=createNetwork(1,[2],1),edges=diagramEdges(n);assert.equal(edges.length,4);assert.deepEqual(diagramExtent(n),{width:330,height:190});
 assert.deepEqual([edges[0].x1,edges[0].y1,edges[0].x2,edges[0].y2],[82,50,135,50]);assert.equal(closestDiagramEdge(edges,108,50,3)?.id,edges[0].id);assert.equal(closestDiagramEdge(edges,108,1000,3),undefined);
 for(const [w,h] of [[330,190],[1540,4530],[1,1]]){const r=diagramRasterExtent(w,h);assert.ok(r.width*r.height<=DIAGRAM_PIXEL_LIMIT&&r.width>0&&r.height>0);}
 const capped=diagramRasterExtent(1000,10000);assert.equal(capped.width,632);assert.equal(capped.height,6324);
 assert.equal(500*capped.scaleX*1000/capped.width,500);assert.equal(5000*capped.scaleY*10000/capped.height,5000);
});
test('C1-PERF latest-only diagram worker queue, stale/duplicate replies, errors, restart and dispose',()=>{
 const workers:any[]=[],published:any[]=[];
 const factory=()=>{const listeners=new Map<string,Function>(),w={sent:[] as any[],terminated:false,addEventListener:(type:string,cb:Function)=>listeners.set(type,cb),removeEventListener:(type:string)=>listeners.delete(type),postMessage(data:any){this.sent.push(data);},terminate(){this.terminated=true;},deliver(data:any){listeners.get('message')?.({data});},error(){listeners.get('error')?.({});},saved:(type='message')=>listeners.get(type)!};workers.push(w);return w;};
 const scheduler=createDiagramScheduler(factory,(...args)=>published.push(args)),model=createNetwork(),request=(color:string)=>({model,color,background:'white'});
 const a=request('a'),b=request('b'),c=request('c');scheduler.submit(a);scheduler.submit(b);scheduler.submit(c);assert.equal(workers.length,1);assert.equal(workers[0].sent.length,1);
 const good=(id:number)=>({id,blob:new Blob(['png'],{type:'image/png'}),edges:diagramEdges(model),width:330,height:190,pixels:330*190});
 workers[0].deliver(good(1));assert.equal(published.length,0);assert.equal(workers[0].sent.length,2);assert.equal(workers[0].sent[1].color,'c');workers[0].deliver(good(1));assert.equal(published.length,0);
 workers[0].deliver(good(2));assert.equal(published[0][0],c);const oldError=workers[0].saved('error');scheduler.submit(a);workers[0].deliver({...good(3),pixels:Infinity});assert.ok(published.at(-1)[1] instanceof Error);assert.equal(workers[0].terminated,true);
 scheduler.submit(b);assert.equal(workers.length,2);oldError({});assert.equal(workers[1].terminated,false);const stale=workers[1].saved();scheduler.dispose();stale({data:good(4)});assert.equal(published.length,2);assert.equal(workers[1].terminated,true);scheduler.submit(c);assert.equal(workers.length,2);
});
test('C1-PERF cached owned wire subtree retains node/depth/string bounds and accessor rejection',()=>{
 const model=createNetwork(20,Array(10).fill(20),20),copy=structuredClone(model);
 for(const n of [model,copy]){
  assert.equal(isComputeSnapshot({rows:[],network:{model:n,bindings:[]}}),true);
  let deep:any=n;for(let i=0;i<160;i++)deep={deep};assert.equal(isWireData(deep),false);
  assert.equal(isWireData({n,payload:'x'.repeat(2_000_000)}),false);
 }
 let reads=0;const hostile={...copy};Object.defineProperty(hostile,'inputs',{get(){reads++;return copy.inputs;},enumerable:true});Object.freeze(hostile);
 assert.equal(isComputeSnapshot({rows:[],network:{model:hostile,bindings:[]}}),false);assert.equal(reads,0);
});
test('C1-PERF compiled deep network preserves independently derived all-output MSE and finite-overflow behavior',()=>{
 const n=createNetwork(20,Array(10).fill(20),20),outputs=n.layers.at(-1)!.neurons,parameter=outputs[0].bias.id;
 const b={networkId:n.id,parameterId:parameter,quantity:'loss' as const,targets:outputs.map(o=>({neuronId:o.id,value:0}))};
 let sum=10;for(let i=1;i<10;i++)sum=20/(1+Math.exp(-sum));const prediction=sum;
 const curve=networkCurve(n,b);
 for(const x of [-10,0,5]){const value=curve.evaluate(x,1000);assert.ok(value.ok);if(value.ok)assert.ok(Math.abs(value.value-((prediction+x)**2+19*prediction**2)/20)<1e-9);}
 assert.equal(curve.evaluate(Infinity,1000).ok,false);
});
test('C1-PERF diagram watchdog terminates its worker and permits a bounded fresh attempt',async()=>{
 let terminated=0;const results:any[]=[];const factory=()=>({postMessage(){},terminate(){terminated++;},addEventListener(){},removeEventListener(){}});
 const scheduler=createDiagramScheduler(factory,(...r)=>results.push(r),5);scheduler.submit({model:createNetwork(),color:'black',background:'white'});
 await new Promise(resolve=>setTimeout(resolve,15));assert.equal(terminated,1);assert.ok(results[0][1] instanceof Error);scheduler.submit({model:createNetwork(),color:'black',background:'white'});scheduler.dispose();assert.equal(terminated,2);
});
test('C1-PERF a frozen shell with foreign mutable/accessor descendants cannot enter the owned wire cache',()=>{
 const external:any=structuredClone(createNetwork());let reads=0;const extra={};Object.defineProperty(extra,'unsafe',{get(){reads++;return 1;},enumerable:true});external.inputs[0].extra=extra;
 const copied=copyNetwork(external);assert.equal(isWireData(copied),false);assert.equal(reads,0);
});
