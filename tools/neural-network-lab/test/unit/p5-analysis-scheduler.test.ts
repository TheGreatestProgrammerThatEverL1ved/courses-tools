import test from 'node:test';
import assert from 'node:assert/strict';
import {createAnalysisScheduler} from '../../src/workers/analysis-scheduler.ts';
import {analysisIdentity,isAnalysisInput,isAnalysisResponse} from '../../src/workers/analysis-protocol.ts';
import type { AnalysisRequest, AnalysisSnapshot } from '../../src/workers/analysis-protocol.ts';

const versions={documentEpoch:1,mathRevision:8,inputRevision:2,viewportRevision:3};
const snapshot:AnalysisSnapshot={rows:[{id:'sum',source:'sum_(n=1)^4 n'}],viewport:{xMin:-1,xMax:1,yMin:-1,yMax:1,width:600,height:400}};
class FakeWorker extends EventTarget{
  handlers:((event:Event)=>void)[]=[];
  sent:unknown[]=[];dead=false;
  addEventListener(...args:Parameters<EventTarget['addEventListener']>){
    if(args[0]==='message')this.handlers.push(args[1] as (event:Event)=>void);
    return super.addEventListener(...args);
  }
  emit(data:unknown){this.dispatchEvent(new MessageEvent('message',{data}));}
  postMessage(message:unknown){this.sent.push(message);}
  terminate(){this.dead=true;}
  request(){const init=this.sent[0] as {sessionId:string;protocol:1;purpose:'analysis'};
    this.emit({...init,type:'ready'});return this.sent[1] as AnalysisRequest;}
}
const flush=()=>new Promise<void>(resolve=>queueMicrotask(resolve));

test('E7.5 exact own-data messages, proxy/getter/cycle refusal before transport',async()=>{
  const req={...versions,type:'run',purpose:'analysis',protocol:1,sessionId:'s',requestId:'r',snapshot};
  assert.ok(isAnalysisInput(req));assert.equal(isAnalysisInput({...req,extra:0}),false);
  assert.equal(isAnalysisInput(new Proxy(req,{})),false);
  assert.equal(isAnalysisInput({...req,snapshot:new Proxy(snapshot,{})}),false);
  const accessor=Object.defineProperty({...req},'snapshot',{enumerable:true,get(){assert.fail('getter executed');}});
  assert.equal(isAnalysisInput(accessor),false);
  const cyclic:unknown[]=[];cyclic.push(cyclic);
  assert.equal(isAnalysisInput({...req,snapshot:{...snapshot,rows:cyclic}}),false);
  const happy={...versions,type:'result',purpose:'analysis',protocol:1,sessionId:'s',requestId:'r',entries:[{key:'[]',outcome:{ok:true,value:{kind:'measurement',value:1,error:0}}}]};
  assert.equal(isAnalysisResponse(happy),true);
  assert.equal(isAnalysisResponse({...happy,entries:[{key:'a',outcome:{ok:true,value:{kind:'measurement',value:1,error:-1}}}]}),false);
  assert.equal(isAnalysisResponse(new Proxy(happy,{})),false);
  assert.equal(isAnalysisResponse({...happy,entries:[...happy.entries,...happy.entries]}),false);
  const lane=createAnalysisScheduler({createWorker:()=>{assert.fail('invalid inputs must not create transport');}});
  const bad=await lane.submit(new Proxy(snapshot,{}),versions).completion;
  assert.equal(bad.status,'error');if(bad.status==='error')assert.equal(bad.failure.code,'invalid-request');
  lane.dispose();
});

test('E7.5 scheduler fences all revisions, duplicate and old Worker callbacks; no history side effects',async()=>{
  const workers:FakeWorker[]=[];
  const lane=createAnalysisScheduler({createWorker:()=>{const w=new FakeWorker();workers.push(w);return w;}});
  const t1=lane.submit(snapshot,versions);await flush();
  const w=workers[0],r=w.request(),identity=analysisIdentity(r),value={...identity,type:'result',entries:[]};
  for(const key of ['documentEpoch','mathRevision','inputRevision','viewportRevision'] as const)w.emit({...value,[key]:value[key]+1});
  w.emit({...value,requestId:'foreign'});w.emit({...value,purpose:'fit'});
  assert.equal(lane.getSnapshot().phase,'waiting');
  const t2=lane.submit(snapshot,{...versions,mathRevision:9});
  assert.equal((await t1.completion).status,'superseded');assert.equal(w.dead,true);
  w.handlers[0](new MessageEvent('message',{data:value}));
  const w2=workers[1],r2=w2.request(),value2={...analysisIdentity(r2),type:'result',entries:[]};
  w2.emit({...analysisIdentity(r2),type:'started'});
  w2.emit(value2);assert.equal((await t2.completion).status,'current');
  const done=lane.getSnapshot();w2.handlers[0](new MessageEvent('message',{data:value2}));
  assert.equal(lane.getSnapshot(),done);
  const cancelled=lane.submit(snapshot,versions);await flush();lane.cancel();
  assert.equal((await cancelled.completion).status,'cancelled');assert.equal(workers[2].dead,true);
  const restarting=lane.submit(snapshot,versions);await flush();lane.restart();
  assert.equal((await restarting.completion).status,'restarted');assert.equal(workers[3].dead,true);
  const disposed=lane.submit(snapshot,versions);await flush();lane.dispose();
  assert.equal((await disposed.completion).status,'disposed');assert.equal(lane.getSnapshot().phase,'disposed');assert.equal(workers[4].dead,true);
});

test('E7.5 watchdog bounded restart ignores foreign and duplicate ready, errors and manual recovery',async()=>{
  const workers:FakeWorker[]=[];
  const lane=createAnalysisScheduler({startupTimeoutMs:1000,watchdogMs:30,maxAutomaticRestarts:1,createWorker:()=>{
    const w=new FakeWorker();workers.push(w);
    const post=w.postMessage.bind(w);w.postMessage=v=>{
      post(v);
      if(typeof v==='object'&&v&&'type'in v&&v.type==='init')queueMicrotask(()=>{
        w.emit({...v,type:'ready'});w.emit({...v,type:'ready'});
      });
    };
    return w;
  }});
  const ticket=lane.submit(snapshot,versions);
  const done=await ticket.completion;assert.equal(done.status,'error');
  if(done.status==='error')assert.equal(done.failure.code,'watchdog');
  assert.equal(workers.length,2);assert.ok(workers.every(w=>w.dead));
  lane.restart();
  const good=lane.submit(snapshot,{...versions,inputRevision:3});await flush();await flush();
  const r=workers[2].sent[1] as AnalysisRequest;
  workers[2].emit({...analysisIdentity(r),type:'started'});
  workers[2].emit({...analysisIdentity(r),type:'result',entries:[]});
  assert.equal((await good.completion).status,'current');
  lane.dispose();
});

test('E7.5 only the matching started phase after ready/run enables result or task-error',async t=>{
  const worker=new FakeWorker(),lane=createAnalysisScheduler({maxAutomaticRestarts:0,createWorker:()=>worker});
  t.after(()=>lane.dispose());
  const ticket=lane.submit(snapshot,versions);await flush();
  const init=worker.sent[0] as {purpose:'analysis';protocol:1;sessionId:string};
  const identity={...init,...versions,requestId:ticket.requestId};
  const started={...identity,type:'started'},error={...identity,type:'task-error'},result={...identity,type:'result',entries:[]};
  worker.emit(started);worker.emit(result);worker.emit(error);
  assert.equal(lane.getSnapshot().phase,'waiting');assert.equal(worker.sent.length,1);
  worker.request();
  worker.emit({...started,inputRevision:versions.inputRevision+1});
  worker.emit(result);worker.emit(error);
  assert.equal(lane.getSnapshot().phase,'waiting');assert.equal(worker.dead,false);
  worker.emit(started);worker.emit(started);worker.emit({...init,type:'ready'});
  assert.equal(worker.sent.length,2);
  worker.emit(error);
  const outcome=await ticket.completion;
  assert.ok(outcome.status==='error'&&outcome.failure.code==='runtime-error');
  assert.equal(worker.dead,true);
  worker.handlers[0](new MessageEvent('message',{data:result}));
  assert.equal(lane.getSnapshot().phase,'error');
});

test('E7.5 synchronous transport fault has explicit state; observer restart fences old callback',async()=>{
  const worker=new FakeWorker(),lane=createAnalysisScheduler({maxAutomaticRestarts:0,createWorker:()=>worker});
  const ticket=lane.submit(snapshot,versions);await flush();const req=worker.request();
  const wrong={...analysisIdentity(req),type:'task-error',viewportRevision:req.viewportRevision+1};
  worker.emit(wrong);assert.equal(lane.getSnapshot().phase,'waiting');
  worker.dispatchEvent(new Event('messageerror'));
  const done=await ticket.completion;assert.equal(done.status,'error');
  if(done.status==='error')assert.equal(done.failure.code,'message-error');
  assert.equal(worker.dead,true);
  lane.restart();
  worker.handlers[0](new MessageEvent('message',{data:{...analysisIdentity(req),type:'result',entries:[]}}));
  assert.equal(lane.getSnapshot().phase,'idle');
  lane.dispose();
});
