import test from 'node:test';
import assert from 'node:assert/strict';
import {createCalculatorRuntime} from '../../src/calculator/dependencies.ts';
import {createSamplingMeter} from '../../src/plot/sampling/explicit.ts';
import {locateZeroes,locateExtrema} from '../../src/math/analysis/features.ts';
const runtime=createCalculatorRuntime();
const curve=(source:string,id='g')=>{const r=runtime.prepareExplicitCurve({id,source});assert.ok(r.ok,JSON.stringify(r));return r.value;};
test('P4 feature kernel locates independent zeros and intersections on original scalar curves',async()=>{
 const roots=await locateZeroes(curve('y=x^2-1'),[-2,2],createSamplingMeter());assert.deepEqual(roots.features.map(f=>f.coordinates),[[-1,0],[1,0]]);assert.ok(roots.features.every(f=>f.residual===0));
 const crossing=await locateZeroes(curve('y=x','a'),[-1,2],createSamplingMeter(),{},curve('y=x^2','b'));assert.equal(crossing.features.length,2);for(const p of crossing.features){const [x,y]=p.coordinates;assert.ok(Math.abs(x-y)<1e-12&&Math.abs(x*x-y)<1e-8);assert.ok(Math.abs(x)<1e-8||Math.abs(x-1)<1e-8);}
 const irrational=await locateZeroes(curve('y=x^2-2'),[1,2],createSamplingMeter());assert.equal(irrational.status,'complete');assert.equal(irrational.features.length,1);assert.ok(Math.abs(irrational.features[0].coordinates[0]-Math.SQRT2)<1e-10);assert.ok(irrational.features[0].residual<=1e-8);
});
test('P4 feature kernel never promotes a pole, a small positive value or removed raw domain to a root',async()=>{
 for(const source of ['y=1/x','y=x^2+1e-20','y=x/x','y=1e16+x-1e16','y=(x^2-1)/(x-1)']){
  const result=await locateZeroes(curve(source),source==='y=(x^2-1)/(x-1)'?[0,2]:[-1,1],createSamplingMeter());assert.equal(result.features.length,0,source+JSON.stringify(result));
 }
 const constant=await locateZeroes(curve('y=0'),[-1,1],createSamplingMeter());assert.equal(constant.features.length,0);assert.equal(constant.status,'partial');assert.ok(constant.diagnostics.some(d=>d.reason==='nonisolated-feature'));
});
test('P4 feature kernel shares limits and yields for cancellation without publishing old candidates',async()=>{
 let cancelled=false;const pending=locateZeroes(curve('y=sin(100*x)'),[-10,10],createSamplingMeter(),{cancelled:()=>cancelled});cancelled=true;const result=await pending;assert.equal(result.status,'cancelled');assert.deepEqual(result.features,[]);
 const limited=await locateZeroes(curve('y=x^2-1'),[-2,2],createSamplingMeter({maxEvaluations:2}));assert.equal(limited.status,'partial');assert.equal(limited.reason,'evaluations');assert.ok(limited.evaluations<=2);
});

test('P4 extrema kernel certifies minima/maxima from original domains and two-sided secant signs',async()=>{
 for(const [source,kind,expected] of [['y=x^2','minimum',[0,0]],['y=abs(x)','minimum',[0,0]],['y=cos(x)','maximum',[0,1]],['y=-(x-0.3)^2+2','maximum',[.3,2]]] as const){
  const result=await locateExtrema(curve(source),[-1,1],createSamplingMeter());assert.equal(result.features.length,1,source+JSON.stringify(result));const feature=result.features[0];assert.equal(feature.kind,kind);for(let i=0;i<2;i++)assert.ok(Math.abs(feature.coordinates[i]-expected[i])<1e-8);assert.ok(feature.bracket[0]<=expected[0]&&feature.bracket[1]>=expected[0]);assert.ok(feature.errorY<=1e-8);
 }
 for(const source of ['y=x','y=1/x','y=2']){const result=await locateExtrema(curve(source),[-1,1],createSamplingMeter());assert.equal(result.features.length,0,source);}
});
