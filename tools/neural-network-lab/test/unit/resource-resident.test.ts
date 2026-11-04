import assert from 'node:assert/strict';
import {test} from 'node:test';
import {withResidentMeasurement} from '../browser/resource-resident.ts';
test('optional RSS instrumentation never gates the functional resource job',async()=>{
 let ran=0;const job=async()=>{ran++;return 'actual resource result';};
 assert.equal((await withResidentMeasurement(job,{read(){throw Error('must not sample by default');}})).resident.available,false);
 const unavailable=await withResidentMeasurement(job,{enabled:true,read(){throw Error('fatal library error, lookup self');}});
 assert.equal(unavailable.value,'actual resource result');assert.equal(unavailable.resident.available,false);assert.match(unavailable.resident.reason,/lookup self/);assert.equal(ran,2);
 const good=await withResidentMeasurement(job,{enabled:true,read:()=>1234});assert.equal(good.resident.available,true);assert.equal(good.resident.before,1234);
});
test('RSS sample failure during the job is explicit and original job rejection is preserved',async()=>{
 let reads=0;const unavailable=await withResidentMeasurement(async()=>{await new Promise(resolve=>setTimeout(resolve,15));return 7;},{enabled:true,intervalMs:1,read(){if(reads++)throw Error('sample failed');return 1234;}});
 assert.equal(unavailable.value,7);assert.equal(unavailable.resident.available,false);assert.match(unavailable.resident.reason,/sample failed/);
 const original=Error('resource failure');await assert.rejects(withResidentMeasurement(async()=>{throw original;},{enabled:true,read:()=>1234}),error=>error===original);
});
