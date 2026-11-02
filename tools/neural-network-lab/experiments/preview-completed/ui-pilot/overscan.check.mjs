import assert from 'node:assert/strict';
import {samplingPlan} from './overscan.ts';
const v={xMin:2,xMax:14,yMin:-12,yMax:4,width:1000,height:500};
for(const factor of [2,3]) {
  const p=samplingPlan(v,factor),s=p.samplingViewport;
  assert.equal(p.factor,factor);assert.equal(p.requestedFactor,factor);
  for(const [min,max,pixels] of [['xMin','xMax','width'],['yMin','yMax','height']]) {
    assert.equal((s[max]-s[min])/(v[max]-v[min]),factor);
    assert.equal(s[pixels]/(s[max]-s[min]),v[pixels]/(v[max]-v[min]));
    assert.equal(s[min]+s[max],v[min]+v[max]);
  }
  for(const bad of [{...v,width:8193},{...v,xMin:1e308,xMax:1.7e308},{...v,xMin:-1e308,xMax:1e308}]) {
    const fallback=samplingPlan(bad,factor);
    assert.equal(fallback.fallback,'numeric-or-dimension-limit');
    assert.equal(fallback.samplingViewport,bad);assert.equal(fallback.factor,1);
  }
}
// Valid Float64 expansion whose scale rounds downward: explicit fallback,
// rather than weakening the unchanged extra-scale gate.
let roundoff;
for(let i=1;i<500&&!roundoff;i++) {
  const input={...v,xMin:i/13,xMax:i/13+.7};
  const plan=samplingPlan(input,3);if(plan.fallback==='scale-roundoff')roundoff=plan;
}
assert.ok(roundoff);assert.equal(roundoff.samplingViewport,roundoff.displayTarget);
assert.equal(samplingPlan(v,1).samplingViewport,v);
console.log(JSON.stringify({centered:true,pxWorld:true,dimensionFallback:true,numericFallback:true,roundoffFallback:true}));
