import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPersistenceClient } from '../../src/persistence/client.ts';
class WorkerStub extends EventTarget {messages:any[]=[];terminations=0;handlers:EventListener[]=[];
 postMessage(message:unknown){this.messages.push(message);}terminate(){this.terminations++;}
 override addEventListener(kind:string,listener:EventListener){if(kind==='message')this.handlers.push(listener);super.addEventListener(kind,listener);}
 reply(value:unknown){this.dispatchEvent(new MessageEvent('message',{data:value}));}
 late(value:unknown){for(const h of this.handlers)h(new MessageEvent('message',{data:value}));}
}
test('file client latest-only, captured late/duplicate callbacks, failure/cancel/dispose terminate Worker handles',async()=>{
 const workers:WorkerStub[]=[],client=createPersistenceClient(()=>{const worker=new WorkerStub();workers.push(worker);return worker;});
 const old=client.prepare(new Blob(['old']));const oldError=assert.rejects(old,{name:'AbortError'});
 const next=client.prepare(new Blob(['new']));await oldError;assert.equal(workers[0].terminations,1);
 workers[0].late({type:'prepared',requestId:workers[0].messages[0].requestId,work:{old:true}});
 const current=workers[1];current.reply({type:'prepared',requestId:'other',work:{old:true}});
 current.reply({type:'prepared',requestId:current.messages[0].requestId,work:{new:true}});assert.deepEqual(await next,{new:true});current.late({type:'prepared',requestId:current.messages[0].requestId,work:{old:true}});assert.equal(current.terminations,1);
 const pending=client.prepare(new Blob(['cancel'])),rejected=assert.rejects(pending,{name:'AbortError'});client.cancel();await rejected;
 const disposed=client.prepare(new Blob(['dispose'])),gone=assert.rejects(disposed,{name:'AbortError'});client.dispose();await gone;assert.ok(workers.every(w=>w.terminations===1));
});
test('file client watchdog/malformed/error/constructor failures are controlled and permit a new operation',async()=>{
 const worker=new WorkerStub(),client=createPersistenceClient(()=>worker,5);await assert.rejects(client.prepare(new Blob(['wait'])),/перевищила час/);assert.equal(worker.terminations,1);client.dispose();
 const broken=createPersistenceClient(()=>{throw Error('constructor failure');});await assert.rejects(broken.prepare(new Blob(['x'])),/constructor failure/);broken.dispose();
 const w=new WorkerStub(),c=createPersistenceClient(()=>w);const bad=c.prepare(new Blob(['x']));w.reply({type:'unknown',requestId:w.messages[0].requestId});await assert.rejects(bad,/Некоректна/);c.dispose();
});
