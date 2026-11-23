// Explicit repro, outside the default unit glob until E7.3 is resolved.
import assert from 'node:assert/strict';
import test from 'node:test';
import {createCalculatorRuntime} from '../../../src/calculator/dependencies.ts';

test('P11 E7.3 LCM of safe integers with zero is zero, regardless of argument order',()=>{
  const sources=['lcm(0,9007199254740991,2)','lcm(9007199254740991,2,0)'];
  const result=createCalculatorRuntime().evaluate(sources.map((source,i)=>({id:`r${i}`,source})));
  assert.ok(result.ok);
  for(const [i,row] of result.value.rows.entries()){
    assert.deepEqual(row.result,{ok:true,value:{kind:'scalar',value:0}},sources[i]);
  }
});
