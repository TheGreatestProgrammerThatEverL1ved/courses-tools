import assert from 'node:assert/strict';
import {test} from 'node:test';
import {canonicalRecorder} from '../browser/physical-fixture/recorder.ts';
test('canonical trace deduplicates viewport-only updates, preserves same-content new epoch and bounds retained text',()=>{
 const trace=canonicalRecorder(3,12);assert.equal(trace.add(1,0,'data'),true);assert.equal(trace.add(2,0,'data'),true);assert.equal(trace.entries.length,1);assert.equal(trace.add(3,1,'data'),true);assert.equal(trace.entries.length,2);assert.equal(trace.add(4,1,'next'),true);assert.equal(trace.units,12);assert.equal(trace.add(5,2,'!'),false);assert.equal(trace.dropped,1);assert.deepEqual(trace.entries.map(e=>e.epoch),[0,1,1]);
});
