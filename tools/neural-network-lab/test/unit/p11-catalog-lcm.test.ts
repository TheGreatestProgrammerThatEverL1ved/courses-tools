import assert from 'node:assert/strict';
import test from 'node:test';
import {createCalculatorRuntime} from '../../src/calculator/dependencies.ts';

test('P11 E7.3 LCM zero is order-independent without masking invalid arguments or nonzero overflow',()=>{
  const sources=['lcm(0,9007199254740991,2)','lcm(9007199254740991,2,0)',
    'lcm(9007199254740991,-0,2)','lcm(0,1.5)','lcm(1.5,0)',
    'lcm(9007199254740992,0)','lcm(0,1/0)','lcm(9007199254740991,2)',
    'lcm(9007199254740991,-9007199254740991)','gcd(0,0,0)',
    'lcm(-84,30,18)','lcm(4503599627370495,2)','lcm(4503599627370497,2,3)','gcd(-84,0,30)'];
  const result=createCalculatorRuntime().evaluate(sources.map((source,i)=>({id:`r${i}`,source})));
  assert.ok(result.ok);
  const expected=[0,0,0,'domain-error','domain-error','domain-error','domain-error','nonfinite-result',9007199254740991,0,
    1260,9007199254740990,'nonfinite-result',6];
  for(const [i,row] of result.value.rows.entries()){
    const value=expected[i];
    if(typeof value==='number')assert.deepEqual(row.result,{ok:true,value:{kind:'scalar',value}},sources[i]);
    else {
      assert.equal(row.result.ok,false,sources[i]);
      assert.equal(row.result.diagnostic.code,value,sources[i]);
    }
  }
});
