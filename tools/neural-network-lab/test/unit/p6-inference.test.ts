import assert from 'node:assert/strict';
import test from 'node:test';
import {inference,confidence,changeNull,isTestResult,isConfidence} from '../../src/math/analysis/inference.ts';
import type {LocationTest,TestResult} from '../../src/math/analysis/inference.ts';

const noop=()=>{};
const near=(v:number|undefined,expected:number,tol=3e-10)=>assert.ok(v!==undefined&&Math.abs(v-expected)<=tol,`${v} ≠ ${expected} ± ${tol}`);
const location=(t:TestResult):LocationTest=>{assert.equal(t.mode,'location');return t as LocationTest;};

test('P6 one/two z, directed tails and confidence field applicability',()=>{
  const result=location(inference('ztest',[1,4,1],noop));
  assert.equal(result.score,2);assert.equal(result.stderr,.5);assert.equal(result.estimate,1);
  near(result.p,.0455002638963584);near(result.pleft,.9772498680518208);near(result.pright,.0227501319481792);
  near(result.conf.lower,.020018007729973);near(result.conf.upper,1.979981992270027);
  assert.equal(result.null,0);assert.equal(Object.hasOwn(result,'dof'),false);
  assert.equal(changeNull(result,1,noop).p,1);
  const left=location(inference('ztest',[[1,1],Math.SQRT2,0,-1,.95],noop));
  assert.equal(left.p,left.pleft);assert.equal(left.conf.lower,undefined);near(left.conf.upper,2.644853626951472,2e-9);
  const right=location(inference('ztest',[[1,1],Math.SQRT2,0,1,.95],noop));assert.equal(right.p,right.pright);assert.equal(right.conf.upper,undefined);
  const two=location(inference('ztest',[[1,3,5,7],2,[1,2,4,5],4,1,0,.90],noop));
  assert.equal(two.estimate,1);assert.equal(two.score,0);assert.equal(two.p,1);near(two.stderr,Math.sqrt(5));
  const tiny=location(inference('ztest',[12,4,2],noop));
  near(tiny.pright,1.776482112077653e-33,2e-45);assert.equal(tiny.pleft,1);
  assert.throws(()=>confidence(result,1,noop),/рівень/);
});

test('P6 t tests agree with independent SciPy ttest_1samp/ttest_ind/ttest_rel reference values',()=>{
  const one=location(inference('ttest',[[1,2,3]],noop));
  near(one.score,Math.sqrt(12));assert.equal(one.dof,2);near(one.p,.07417990022744853);
  near(one.conf.lower,-.4841377118437524);near(one.conf.upper,4.484137711843752);
  const welch=location(inference('ttest',[[2,4,6,8,10],[1,2,5,7,8,11]],noop));
  near(welch.score,.1593132469692914);near(welch.dof,8.994391397052008);near(welch.p,.8769421315437713);
  near(welch.conf.lower,-4.400259657133136);near(welch.conf.upper,5.066926323799802);
  const paired=location(inference('ttestpaired',[[5,9,12,17],[3,8,9,12]],noop));
  near(paired.estimate,2.75);near(paired.score,3.2204702407301595);assert.equal(paired.dof,3);near(paired.p,.04856685655980101);
  near(paired.conf.lower,.03246911620351067);near(paired.conf.upper,5.467530883796489);
  assert.equal(inference('ttesttwo',[[2,2],[1,3]],noop).dof,1);
  for(const [op,args] of [['ttest',[[8]]],['ttest',[[2,2]]],['ttesttwo',[[3,3],[7,7]]],['ttestpaired',[[1,3],[2,4]]],['ztest',[1,1,2]],['ztest',[1,3,0]],['ztest',[1,4,1,0,2]],['ttestpaired',[[1,3],[2]]]] as const)
    assert.throws(()=>inference(op,args,noop),op);
});

test('P6 z for proportions uses a null/pooled SE for the test and a separate unpooled CI',()=>{
  const one=location(inference('zproptest',[60,100],noop));
  near(one.score,2);near(one.p,.0455002638963584);near(one.stderr,.05);
  const margin=1.959963984540054*Math.sqrt(.24/100);
  near(one.conf.lower,.6-margin);near(one.conf.upper,.6+margin);
  const two=location(inference('zproptesttwo',[65,100,45,100],noop));
  const se=Math.sqrt(.55*.45*.02);
  near(two.score,.2/se);near(two.stderr,se);
  const half=1.959963984540054*Math.sqrt((.65*.35+.45*.55)/100);
  near(two.conf.lower,.2-half);near(two.conf.upper,.2+half);
  const boundary=location(inference('zproptest',[0,10],noop));
  assert.equal(boundary.estimate,0);assert.equal(boundary.conf.lower,0);assert.equal(boundary.conf.upper,0);
  const mixed=location(inference('zproptesttwo',[0,10,10,10],noop));assert.equal(mixed.estimate,-1);assert.ok(mixed.p>0&&mixed.p<.001);
  for(const [op,args] of [['zproptest',[5,0]],['zproptest',[13,10]],['zproptest',[1.2,10]],['zproptest',[0,10,0]],['zproptest',[10,10,1]],['zproptesttwo',[0,10,0,10]],['zproptesttwo',[10,10,10,10]],['zproptesttwo',[2,10,3,10,.2]]] as const)
    assert.throws(()=>inference(op,args,noop),op);
});

test('P6 chi-square expected cells, dof, upper tail only and strict result variants',()=>{
  const c=inference('chisqtest',[[2,8],[4,6]],noop);
  assert.equal(c.mode,'contingency');near(c.score,20/21);near(c.p,.32911398597860525);assert.equal(c.dof,1);
  assert.deepEqual(c.expected,[[3,7],[3,7]]);
  const g=inference('chisqgof',[[10,20],[15,15]],noop);
  near(g.score,10/3);near(g.p,.06788915486182893);assert.equal(g.dof,1);
  near(inference('chisqgof',[[10,20]],noop).score,10/3);
  for(const k of ['conf','estimate','stderr','null','pleft','pright'])assert.equal(Object.hasOwn(c,k),false,k);
  for(const bad of [{...c,pleft:0},{...c,dof:2},{...c,expected:[[3,0],[3,7]]},{...c,p:1.01},{...g,score:NaN}])assert.equal(isTestResult(bad),false);
  assert.ok(isTestResult(c)&&isTestResult(g));
  const t=location(inference('ttest',[[1,2,3]],noop));
  assert.ok(isTestResult(t)&&isConfidence(t.conf));
  assert.equal(isTestResult({...t,conf:{...t.conf,upper:undefined}}),false);
  assert.equal(isTestResult({...t,dof:3}),false);
  assert.throws(()=>inference('chisqtest',[[0,8],[0,6]],noop),/Очікувана/);
  assert.throws(()=>inference('chisqtest',[[2,8],[4]],noop),/довжини/);
  assert.throws(()=>inference('chisqgof',[[10,20],[0,30]],noop),/Очікувана/);
  assert.throws(()=>inference('chisqgof',[[10,20],[10,10]],noop),/Суми/);
});

test('P6 exact location contrasts retain sub-ULP mean differences and paired cancellation',()=>{
  const a=1e16;
  const one=location(inference('ttest',[[a,a,a+2],a],noop));
  const two=location(inference('ttest',[[a,a,a+2],[a,a,a],0],noop));
  for(const t of [one,two]){
    near(t.score,1);assert.equal(t.dof,2);near(t.p,1-1/Math.sqrt(3));
  }
  near(location(changeNull(one,a,noop)).score,1);
  const paired=location(inference('ttestpaired',[[a,a],[0,1],a],noop));
  assert.equal(paired.stderr,.5);assert.equal(paired.score,-1);assert.equal(paired.dof,1);near(paired.p,.5);
});

test('P6 proportion contrasts, tiny SE and central/two-sided probability before rounding',()=>{
  const n=2**52,m=7*2**49;
  const p=location(inference('zproptesttwo',[n-1,n,m-1,m],noop));
  near(p.score,1/(4*Math.sqrt(7)),1e-14);
  const small=location(inference('zproptest',[1,4,Number.MIN_VALUE],noop));
  assert.equal(small.stderr,Math.sqrt(Number.MIN_VALUE)/2);
  const c=location(inference('ztest',[0,4,2e30,0,0,1e-30],noop));
  near(c.conf.lower,-Math.sqrt(Math.PI/2),1e-13);near(c.conf.upper,Math.sqrt(Math.PI/2),1e-13);
  const tail=location(inference('ztest',[38.5,4,2],noop));
  assert.equal(tail.pright,0);assert.equal(tail.p,Number.MIN_VALUE);
});

test('P6 chi-square exact expected values and shape boundary; validators do not call getters',()=>{
  const k=2**45,chi=inference('chisqtest',[[k,48*k],[k,48*k]],noop);
  assert.equal(chi.score,0);assert.equal(chi.p,1);
  assert.throws(()=>inference('chisqtest',Array.from({length:129},()=>[1,1]),noop),/аргументів/);
  assert.throws(()=>inference('chisqgof',[[10,20],[15,15],0,0],noop),/аргументів/);
  assert.equal(isTestResult({...chi,expected:Array.from({length:2},()=>[1])}),false);
  assert.equal(isTestResult({...chi,get score(){assert.fail('getter ran');return 0;}}),false);
  const t=location(inference('ttest',[[1,2,3]],noop));
  assert.equal(isTestResult({...t,model:{...t.model,kind:['t']}}),false);
});

test('P6 subnormal score and scaled central interval do not round intermediate factors',()=>{
  const m=Number.MIN_VALUE,t=location(inference('ttest',[[0,3*m]],noop));
  assert.equal(t.stderr,2*m);assert.equal(t.score,1);near(t.p,.5,1e-15);
  assert.equal(location(changeNull(t,0,noop)).score,1);
  const z=location(inference('ztest',[0,4,2**1023,0,0,m],noop)),edge=Math.sqrt(Math.PI/2)*2**-52;
  near(z.conf.lower,-edge,1e-30);near(z.conf.upper,edge,1e-30);
  const p=location(inference('zproptest',[6,10],noop));
  assert.ok(isTestResult(p));assert.equal(isTestResult({...p,null:2}),false);
  const pooled=location(inference('zproptesttwo',[6,10,5,10],noop));
  assert.ok(isTestResult(pooled));assert.equal(isTestResult({...pooled,null:.1}),false);
});
