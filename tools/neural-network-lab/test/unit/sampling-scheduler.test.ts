import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createComputationScheduler } from '../../src/workers/scheduler.ts';
import { createSnapshotEvaluator } from '../../src/workers/evaluate.ts';
import type { ComputeInput, ComputeRequest, ComputeSnapshot } from '../../src/workers/protocol.ts';

const versions = { documentEpoch: 1, mathRevision: 0, inputRevision: 0, viewportRevision: 0 };
const snapshot: ComputeSnapshot = { rows: [], plot: { curves: [{ id: 'c', source: 'x^2' }],
  viewport: { xMin: -1, xMax: 1, yMin: -1, yMax: 2, width: 100, height: 100 } } };
class WorkerStub extends EventTarget {
  messages: ComputeInput[] = [];
  terminations = 0;
  postMessage(value: ComputeInput) { this.messages.push(structuredClone(value)); }
  terminate() { this.terminations++; }
  reply(value: unknown) { this.dispatchEvent(new MessageEvent('message', { data: structuredClone(value) })); }
  ready() { this.reply({ ...this.messages[0], type: 'ready' }); }
  get requests() { return this.messages.filter((m): m is ComputeRequest => m.type === 'evaluate'); }
}
async function response(request: ComputeRequest) {
  const { snapshot, type: _type, ...metadata } = request;
  const value=await createSnapshotEvaluator()(snapshot, () => false);
  assert.ok(value);return { type: 'result', ...metadata, ...value };
}

test('P4 scheduler: changed bounds metadata cannot acquire the active request identity',async()=>{
  for(const field of ['sliderBounds','parameterBounds','legacySyntax'] as const){
    const worker=new WorkerStub(),scheduler=createComputationScheduler({createWorker:()=>worker,maxAutomaticRestarts:0});
    try{
      const ticket=scheduler.submit({rows:[{id:'a',source:'a=2',sliderBounds:{min:'0',max:'4',step:'1'}}]},versions);worker.ready();
      const result=await response(worker.requests[0]);assert.ok(result.result.ok);
      const row=result.result.value.rows[0];
      const patch=field==='sliderBounds'?{sliderBounds:{min:'0',max:'5',step:'1'}}:field==='parameterBounds'?{parameterBounds:{min:'0',max:'1'}}:{legacySyntax:true as const};
      worker.reply({...result,result:{ok:true,value:{...result.result.value,rows:[{...row,...patch}]}}});
      const done=await ticket.completion;assert.equal(done.status,'error');if(done.status==='error')assert.equal(done.failure.code,'malformed-response');
    }finally{scheduler.dispose();}
  }
});
test('P4 scheduler: aggregate polygon output refusal is an accepted atomic diagnostic, never a malformed frame',async()=>{
 const rows=[{id:'P',source:'P=polygon('+Array.from({length:300},(_,i)=>`(${i},${i%2})`).join(',')+')'},...Array.from({length:160},(_,i)=>({id:'p'+i,source:'P'}))];
 for(const automatic of [false,true]){
  const worker=new WorkerStub(),scheduler=createComputationScheduler({createWorker:()=>worker,maxAutomaticRestarts:0});
  try{
   const ticket=scheduler.submit({rows,plot:{...snapshot.plot!,...(automatic?{automatic:true as const,curves:[]}:{curves:[{id:'c',source:'y=x'}]})}},versions);worker.ready();worker.reply(await response(worker.requests[0]));
   const done=await ticket.completion;assert.equal(done.status,'current');if(done.status==='current'){assert.ok(!done.publication.result.ok);if(!done.publication.result.ok)assert.equal(done.publication.result.diagnostic.code,'document-budget');assert.equal(done.publication.geometry!.curves.length,automatic?0:1);}
  }finally{scheduler.dispose();}
 }
});

test('E2.7b scheduler: matching geometry + scalar publication immutable та атомарна; stale session/revisions відхилені', async t => {
  const worker = new WorkerStub();
  const scheduler = createComputationScheduler({ createWorker: () => worker }); t.after(() => scheduler.dispose());
  const ticket = scheduler.submit(snapshot, versions); worker.ready();
  const result = await response(worker.requests[0]);
  for (const patch of [{ sessionId: 'old' }, { requestId: 'old' }, { documentEpoch: 2 }, { mathRevision: 2 }, { inputRevision: 2 }, { viewportRevision: 2 }]) {
    worker.reply({ ...result, ...patch }); assert.equal(scheduler.getSnapshot().phase, 'waiting');
  }
  worker.reply(result);
  const done = await ticket.completion;
  assert.equal(done.status, 'current');
  if (done.status !== 'current') return;
  assert.ok(done.publication.geometry);
  const points = done.publication.geometry.curves[0].result;
  assert.ok(points.ok); assert.ok(!('kind' in points.value)); assert.ok(Object.isFrozen(points.value.segments[0][0]));
  const first = structuredClone(done.publication);
  const second = scheduler.submit({ ...snapshot, plot: { ...snapshot.plot!, curves: [{ id: 'c', source: '2x+1' }] } }, { ...versions, mathRevision: 1 });
  worker.reply(await response(worker.requests[1])); await second.completion;
  assert.deepEqual(done.publication, first);
});

test('E2.7b scheduler: missing/mismatched geometry й бюджет не стають current', async () => {
  for (const mutate of [
    (r: any) => { delete r.geometry; },
    (r: any) => { r.geometry.curves[0].source = 'x+1'; },
    (r: any) => { r.geometry.limits.maxVertices--; },
    (r: any) => { r.geometry.curves[0].result.value.stats.vertices++; },
  ]) {
    const worker = new WorkerStub();
    const scheduler = createComputationScheduler({ createWorker: () => worker, maxAutomaticRestarts: 0 });
    try {
      const ticket = scheduler.submit(snapshot, versions); worker.ready();
      const result = await response(worker.requests[0]); mutate(result); worker.reply(result);
      const done = await ticket.completion;
      assert.equal(done.status, 'error');
      if (done.status === 'error') assert.equal(done.failure.code, 'malformed-response');
      assert.equal(scheduler.getSnapshot().phase, 'error');
    } finally { scheduler.dispose(); }
  }
});

test('E2.7b scheduler: лише один cooperative cancel; ack звільняє slot, current ack відхилено', async t => {
  const worker = new WorkerStub();
  const scheduler = createComputationScheduler({ createWorker: () => worker, maxAutomaticRestarts: 0 }); t.after(() => scheduler.dispose());
  const old = scheduler.submit(snapshot, versions); worker.ready();
  const next = Array.from({ length: 20 }, (_, i) => scheduler.submit(snapshot, { ...versions, mathRevision: i + 1 }));
  assert.equal(worker.messages.filter(m => m.type === 'cancel').length, 1);
  assert.equal((await old.completion).status, 'superseded');
  const { snapshot: _snapshot, type: _type, ...metadata } = worker.requests[0];
  worker.reply({ type: 'cancelled', ...metadata });
  assert.equal(worker.requests.length, 2);
  for (const ticket of next.slice(0, -1)) assert.equal((await ticket.completion).status, 'superseded');
  const { snapshot: _next, type: _kind, ...current } = worker.requests[1];
  worker.reply({ type: 'cancelled', ...current });
  const done = await next.at(-1)!.completion;
  assert.equal(done.status, 'error');
  if (done.status === 'error') assert.equal(done.failure.code, 'malformed-response');
});

test('package/P1 scheduler: automatic document geometry cannot omit/duplicate/reidentify slots or invent cap diagnostics', async()=>{
 const automatic:ComputeSnapshot={rows:[{id:'f',source:'f(x)=x^2'},{id:'p',source:'(2,4)'}],plot:{...snapshot.plot!,automatic:true,curves:[]}};
 for(const mutate of [
  (r:any)=>{r.geometry.curves.pop();},
  (r:any)=>{r.geometry.curves[1]=r.geometry.curves[0];},
  (r:any)=>{r.geometry.curves[0].id='deleted';},
  (r:any)=>{delete r.geometry.automatic;},
  (r:any)=>{r.geometry.diagnostic={code:'operation-budget',message:'forged'};},
 ]){
  const w=new WorkerStub(),s=createComputationScheduler({createWorker:()=>w,maxAutomaticRestarts:0});
  try{const ticket=s.submit(automatic,versions);w.ready();const r=await response(w.requests[0]);mutate(r);w.reply(r);assert.equal((await ticket.completion).status,'error');}finally{s.dispose();}
 }
 const overflow:ComputeSnapshot={...automatic,rows:Array.from({length:9},(_,i)=>({id:'r'+i,source:`(${i},${i})`}))};
 for(const alter of [false,true]){
  const w=new WorkerStub(),s=createComputationScheduler({createWorker:()=>w,maxAutomaticRestarts:0});
  try{const ticket=s.submit(overflow,versions);w.ready();const r=await response(w.requests[0]);if(alter)Reflect.deleteProperty(r.geometry!,'diagnostic');w.reply(r);assert.equal((await ticket.completion).status,alter?'error':'current');}finally{s.dispose();}
 }
});
