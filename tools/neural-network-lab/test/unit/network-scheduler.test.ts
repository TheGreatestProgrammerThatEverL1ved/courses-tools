import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createComputationScheduler } from '../../src/workers/scheduler.ts';
import type { ComputeInput, ComputeRequest } from '../../src/workers/protocol.ts';
import { createSnapshotEvaluator } from '../../src/workers/evaluate.ts';
import { teachingNetwork } from '../../src/network/presets.ts';
import { bindingSource } from '../../src/network/bindings.ts';
import { setNetworkValue } from '../../src/network/model.ts';
import type { Network } from '../../src/network/model.ts';
const versions=(r=0,epoch=1)=>({documentEpoch:epoch,mathRevision:r,inputRevision:0,viewportRevision:0});
function snapshot(model:Network=teachingNetwork()){
 const binding={networkId:model.id,neuronId:model.layers.at(-1)!.neurons[0].id,quantity:'a' as const};
 return {rows:[{id:'linked',source:bindingSource(binding)}],network:{model,bindings:[{rowId:'linked',binding}]},plot:{automatic:true as const,curves:[],viewport:{xMin:0,xMax:4,yMin:-1,yMax:2,width:200,height:100}}};
}
class WorkerStub extends EventTarget {
 messages:ComputeInput[]=[];terminated=0;captured:((event:Event)=>void)[]=[];
 postMessage(message:ComputeInput){this.messages.push(structuredClone(message));}
 terminate(){this.terminated++;}
 ready(){this.reply({...this.messages[0],type:'ready'});}
 reply(value:unknown){this.dispatchEvent(new MessageEvent('message',{data:structuredClone(value)}));}
 get requests(){return this.messages.filter((m):m is ComputeRequest=>m.type==='evaluate');}
}
async function response(request:ComputeRequest){const {snapshot,type:_type,...identity}=request;const data=await createSnapshotEvaluator()(snapshot,()=>false);assert.ok(data);return {...identity,type:'result' as const,...data};}

test('P2 scheduler: complete atomic group immutable, metadata/session/out-of-order/duplicate guards',async t=>{
 const worker=new WorkerStub(),scheduler=createComputationScheduler({createWorker:()=>worker});t.after(()=>scheduler.dispose());
 const input=snapshot(),ticket=scheduler.submit(input,versions());worker.ready();const result=await response(worker.requests[0]);
 for(const patch of [{requestId:'old'},{sessionId:'old'},{documentEpoch:2},{inputRevision:2},{mathRevision:2},{viewportRevision:2}]){worker.reply({...result,...patch});assert.equal(scheduler.getSnapshot().phase,'waiting');}
 worker.reply(result);const done=await ticket.completion;assert.equal(done.status,'current');if(done.status!=='current')return;
 assert.ok(Object.isFrozen(done.publication.network?.forward?.neurons));assert.deepEqual(done.publication.network,result.network);worker.reply(result);assert.equal(scheduler.getSnapshot().phase,'current');
});
test('P2 scheduler: missing/invented source/ID, altered inputs/points cannot be published',async()=>{
 const mutations=[
  (r:any)=>{delete r.network;},
  (r:any)=>{r.network.networkId='deleted';},
  (r:any)=>{r.network.formulas.deleted='y=x';},
  (r:any)=>{delete r.network.forward.neurons[Object.keys(r.network.forward.neurons)[0]];},
  (r:any)=>{r.network.forward.inputs[Object.keys(r.network.forward.inputs)[0]]=99;},
  (r:any)=>{r.network.points.linked.coordinates[1]=99;},
  (r:any)=>{r.network.points.deleted=r.network.points.linked;},
 ];
 for(const mutate of mutations){const worker=new WorkerStub(),scheduler=createComputationScheduler({createWorker:()=>worker,maxAutomaticRestarts:0});
  try{const ticket=scheduler.submit(snapshot(),versions());worker.ready();const r=await response(worker.requests[0]);mutate(r);worker.reply(r);assert.equal((await ticket.completion).status,'error');assert.equal(worker.terminated,1);}finally{scheduler.dispose();}
 }
});
test('P2 latest-only burst has one active/one pending, old result cannot restore model after epoch',async t=>{
 const worker=new WorkerStub(),scheduler=createComputationScheduler({createWorker:()=>worker});t.after(()=>scheduler.dispose());
 const input=snapshot(),first=scheduler.submit(input,versions());worker.ready();const old=await response(worker.requests[0]);
 const tickets=[];for(let i=1;i<=40;i++)tickets.push(scheduler.submit(snapshot(setNetworkValue(input.network.model,input.network.model.inputs[0].id,i)),versions(i)));
 assert.equal(worker.requests.length,1);assert.equal(worker.messages.filter(m=>m.type==='cancel').length,1);assert.equal((await first.completion).status,'superseded');
 worker.reply(old);assert.equal(worker.requests.length,2);const pending=worker.requests[1];assert.equal(pending.snapshot.network?.model?.inputs[0].value,40);
 const final=await response(pending);worker.reply(final);assert.equal((await tickets.at(-1)!.completion).status,'current');for(const ticket of tickets.slice(0,-1))assert.equal((await ticket.completion).status,'superseded');
 const empty=scheduler.submit({rows:[],network:{bindings:[]},plot:input.plot},versions(0,2));worker.reply(final);assert.equal(scheduler.getSnapshot().phase,'waiting');worker.reply(await response(worker.requests[2]));const outcome=await empty.completion;assert.equal(outcome.status,'current');if(outcome.status==='current'){assert.equal(outcome.publication.network?.forward,null);assert.equal(outcome.publication.geometry?.curves.length,0);}
});
test('P2 cancel/restart/dispose removes prior group, new Worker receives full model',async()=>{
 const workers:WorkerStub[]=[],scheduler=createComputationScheduler({createWorker:()=>{const w=new WorkerStub();workers.push(w);return w;}});
 const input=snapshot(),first=scheduler.submit(input,versions());workers[0].ready();const late=await response(workers[0].requests[0]);scheduler.cancel();assert.equal((await first.completion).status,'cancelled');workers[0].reply(late);assert.equal(scheduler.getSnapshot().phase,'cancelled');
 scheduler.restart();const next=scheduler.submit(input,versions(0,2));workers[1].ready();assert.deepEqual(workers[1].requests[0].snapshot.network,input.network);const r=await response(workers[1].requests[0]);scheduler.dispose();workers[1].reply(r);assert.equal((await next.completion).status,'disposed');assert.equal(scheduler.getSnapshot().phase,'disposed');assert.ok(workers.every(w=>w.terminated===1));
});
