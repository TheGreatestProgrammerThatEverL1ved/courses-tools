import test from 'node:test';
import assert from 'node:assert/strict';
import {createDistribution as create,distributionPdf as pdf,distributionCdf as cdf,distributionSf as sf,
  distributionQuantile as inverse,distributionInterval as interval,isDistribution,type DistributionName,
} from '../../src/math/analysis/distributions/index.ts';
import {MathFailure} from '../../src/math/contract.ts';

const relative=(actual:number,expected:number,tolerance=2e-13)=>
  assert.ok(Math.abs(actual/expected-1)<=tolerance,`${actual} ≠ ${expected} (relative tolerance ${tolerance})`);
const diagnostic=(code:string,reason:string)=>(e:unknown)=>
  e instanceof MathFailure&&e.diagnostic.code===code&&e.diagnostic.reason===reason;
const badParameters=diagnostic('domain-error','distribution-parameters');

test('distribution defaults and finite canonical cloneable data',()=>{
  assert.deepEqual(create('normaldist',[]),{kind:'distribution',name:'normaldist',mean:0,sd:1});
  assert.deepEqual(create('normaldist',[-0]),create('normaldist',[]));
  assert.deepEqual(create('uniformdist',[]),{kind:'distribution',name:'uniformdist',min:0,max:1});
  assert.deepEqual(create('uniformdist',[-2]),create('uniformdist',[-2,1]));
  assert.deepEqual(create('tdist',[7]),create('tdist',[7,0,1]));
  assert.deepEqual(create('tdist',[7,6]),create('tdist',[7,6,1]));
  for(const d of [create('normaldist',[]),create('uniformdist',[]),create('tdist',[0.5]),create('chisqdist',[2]),
    create('binomialdist',[0,0.5]),create('poissondist',[1]),create('geodist',[0]),create('discretedist',[[2,1,2]])]){
    assert.ok(isDistribution(d));
    assert.ok(isDistribution(structuredClone(d)));
    assert.ok(isDistribution(JSON.parse(JSON.stringify(d))));
    assert.ok(!isDistribution({...d,extra:undefined}));
    assert.ok(!isDistribution({...d,[Symbol('extra')]:1}));
    assert.ok(!isDistribution(Object.create(d)));
  }
  const normal={...create('normaldist',[])};
  Object.defineProperty(normal,'mean',{get:()=>assert.fail('must not call getter')});
  assert.ok(!isDistribution(normal));
  assert.ok(!isDistribution({...create('normaldist',[]),mean:-0}));
  assert.ok(!isDistribution({...create('normaldist',[]),sd:0}));
  assert.ok(!isDistribution({...create('poissondist',[1]),name:'unknown'}));
});

test('arity, domain, probabilities and exact nested data shape',()=>{
  const invalid:readonly (readonly [DistributionName,readonly(number|readonly number[])[]])[]=[
    ['normaldist',[0,0]],['normaldist',[Infinity]],['normaldist',[[0]]],['uniformdist',[1]],['uniformdist',[1,1]],
    ['tdist',[0]],['tdist',[1,2,-1]],['tdist',[NaN]],['chisqdist',[-0.5]],['binomialdist',[1.5,0.5]],
    ['binomialdist',[2,-0.1]],['binomialdist',[2**53,0.5]],['poissondist',[0]],['geodist',[1.01]],
    ['discretedist',[[]]],['discretedist',[[1,2],[1]]],['discretedist',[[1],[-1]]],['discretedist',[[1],[0]]],
    ['discretedist',[[Infinity]]],['discretedist',[[2],[NaN]]],['discretedist',[Array(1)]],
  ];
  for(const [name,args] of invalid)assert.throws(()=>create(name,args),badParameters,`${name}(${args})`);
  assert.throws(()=>create('tdist',[]),diagnostic('invalid-arity','distribution-arity'));
  assert.throws(()=>create('normaldist',[0,1,2]),diagnostic('invalid-arity','distribution-arity'));
  const d=create('normaldist',[]);
  for(const p of [-1,1+Number.EPSILON,NaN,Infinity])assert.throws(()=>inverse(d,p),diagnostic('domain-error','distribution-probability'));
  for(const f of [pdf,cdf,sf])assert.throws(()=>f(d,NaN),diagnostic('domain-error','distribution-coordinate'));
  const forged=(atoms:unknown)=>({kind:'distribution',name:'discretedist',atoms});
  for(const a of [[],[[1,0]],[[1,0.9]],[[1,0.5],[1,0.5]],[[2,0.5],[1,0.5]],[[1,NaN]],[[1,1,0]],Array(1),
    [[-0,1]],[[0,0.7],[1,0.7]],Object.assign([[1,1]],{extra:1})])assert.ok(!isDistribution(forged(a)));
});

test('normal: independent Gaussian density, extreme tails and inverse references',()=>{
  const d=create('normaldist',[]);
  assert.equal(cdf(d,0),0.5);assert.equal(sf(d,0),0.5);
  relative(pdf(d,1),Math.exp(-0.5)/Math.sqrt(2*Math.PI));
  // NIST-style standard quantile and independently computed Gaussian erfc/inverse values.
  relative(inverse(d,0.975),1.959963984540054);
  relative(cdf(d,-6),9.865876450376981e-10);
  assert.equal(cdf(d,10),1);
  relative(sf(d,10),7.619853024160526e-24);
  relative(cdf(d,-20),2.7536241186062337e-89);
  relative(inverse(d,1e-100),-21.273453560965322);
  assert.equal(inverse(d,0),-Infinity);assert.equal(inverse(d,1),Infinity);
  assert.equal(cdf(d,-Infinity),0);assert.equal(sf(d,Infinity),0);
  assert.equal(pdf(d,Infinity),0);
  const shifted=create('normaldist',[3,2]);
  relative(inverse(shifted,0.975),6.919927969080108);
  relative(pdf(shifted,3),1/(2*Math.sqrt(2*Math.PI)));
  const sharp=create('normaldist',[0,1e-300]);
  assert.equal(cdf(sharp,39e-300),1);
  relative(pdf(sharp,39e-300),Math.exp(-(39**2)/2-Math.log(1e-300))/Math.sqrt(2*Math.PI),3e-13);
  assert.equal(cdf(create('normaldist',[Number.MAX_VALUE,1e-300]),Infinity),1);
});

test('uniform support, finite extremes, and interval without subtracting rounded CDFs',()=>{
  const d=create('uniformdist',[-2,6]);
  assert.equal(pdf(d,-2),0.125);assert.equal(pdf(d,6),0.125);
  assert.equal(pdf(d,6.01),0);assert.equal(cdf(d,-2),0);assert.equal(sf(d,6),0);
  assert.equal(cdf(d,0),0.25);assert.equal(sf(d,0),0.75);
  assert.equal(inverse(d,0),-2);assert.equal(inverse(d,1),6);assert.equal(inverse(d,.75),4);
  assert.equal(interval(d,-Infinity,0),0.25);assert.equal(interval(d,4,0),0);
  const big=create('uniformdist',[-Number.MAX_VALUE,Number.MAX_VALUE]);
  assert.equal(cdf(big,0),0.5);assert.equal(inverse(big,0.5),0);
  assert.equal(pdf(big,0),0.5/Number.MAX_VALUE);
  assert.equal(interval(big,0,1),0.5/Number.MAX_VALUE);
  assert.equal(interval(big,-Infinity,Infinity),1);
});

test('Student t: exact center, shifted/scaled Cauchy, and far tails',()=>{
  const d=create('tdist',[1,6,2]);
  assert.equal(cdf(d,6),0.5);assert.equal(sf(d,6),0.5);assert.equal(inverse(d,0.5),6);
  relative(pdf(d,8),1/(4*Math.PI));
  relative(cdf(d,4),0.25);relative(sf(d,8),0.25);
  relative(inverse(d,0.75),8);
  relative(inverse(d,0.025),6-2/Math.tan(0.025*Math.PI));
  relative(sf(d,1e200),2/(Math.PI*1e200));
  relative(cdf(d,-1e200),2/(Math.PI*1e200));
  relative(inverse(d,1e-250),-2/Math.PI*1e250);
  assert.equal(inverse(d,0),-Infinity);assert.equal(inverse(d,1),Infinity);
  const scaled=create('tdist',[1,0,1e-20]);
  relative(inverse(scaled,Number.MIN_VALUE),-(1e-20/Number.MIN_VALUE)/Math.PI,3e-13);
  // 100-digit mpmath beta ratios and root solutions, not self-round-trips.
  const student=create('tdist',[7]);
  relative(sf(student,50),1.6756262977750201e-10);
  relative(inverse(student,1e-60),-748845410.1432353);
  relative(sf(create('tdist',[0.25]),50),0.13588328849249009);
  const largeDof=create('tdist',[1e11]);
  relative(sf(largeDof,8),6.220960639951309e-16,5e-13);
  relative(inverse(largeDof,1e-15),-7.941345327442902,5e-13);
  const smallDof=create('tdist',[1e-16]);
  assert.equal(sf(smallDof,8),0.49999999999999895);
  relative(inverse(smallDof,0.5000000000000001),4.5514390151886606e-8,1e-12);
});

test('chi-square: exponential df=2, support and independent noninteger gamma references',()=>{
  const d=create('chisqdist',[2]);
  relative(pdf(d,4),0.5*Math.exp(-2));
  relative(cdf(d,4),1-Math.exp(-2));relative(sf(d,150),Math.exp(-75));
  assert.equal(pdf(d,0),0.5);assert.equal(pdf(d,-1),0);assert.equal(pdf(d,Infinity),0);
  assert.equal(cdf(d,0),0);assert.equal(sf(d,-1),1);assert.equal(cdf(d,Infinity),1);
  assert.equal(inverse(d,0),0);assert.equal(inverse(d,1),Infinity);
  relative(inverse(d,0.9),2*Math.log(10));relative(inverse(d,1e-290),2e-290);
  assert.equal(pdf(create('chisqdist',[1]),0),Infinity);
  assert.equal(pdf(create('chisqdist',[3]),0),0);
  // Independent SciPy 1.11.4 gamma ratio and quantile values.
  const t=create('chisqdist',[3.5]);
  relative(sf(t,100),4.004912831574799e-21);
  relative(cdf(t,1e-100),1.8484784848878122e-176);
  relative(inverse(t,1e-100),1.8884524633822632e-57);
  relative(inverse(create('chisqdist',[0.25]),1e-20),1.237337269662887e-160);
  relative(inverse(create('chisqdist',[100_000]),.999),101387.69553252945);
});

test('intervals use smaller tails and resolve very narrow continuous windows',()=>{
  const normal=create('normaldist',[]),chi=create('chisqdist',[2]),cauchy=create('tdist',[1]);
  assert.equal(interval(normal,-Infinity,Infinity),1);
  assert.equal(interval(normal,2,2),0);
  relative(interval(normal,0,1e-18),1e-18/Math.sqrt(2*Math.PI));
  relative(interval(normal,10,10.01),7.322259727383068e-25);
  relative(interval(chi,150,152),Math.exp(-75)*-Math.expm1(-1));
  relative(interval(cauchy,1e130,1e140),(1e-130-1e-140)/Math.PI);
});

test('binomial mass, generalized inverse at exact jumps, and extreme counts',()=>{
  const d=create('binomialdist',[2,0.5]);
  assert.deepEqual([-1,0,1,1.1,2,3].map(k=>pdf(d,k)),[0,0.25,0.5,0,0.25,0]);
  assert.equal(cdf(d,1.99),0.75);assert.equal(sf(d,1),0.25);assert.equal(sf(d,-0.5),1);
  assert.equal(cdf(d,Infinity),1);
  assert.deepEqual([0,.25,.25+2**-54,.75,.75+2**-53,1].map(p=>inverse(d,p)),[0,0,1,1,2,2]);
  assert.equal(interval(d,0.01,2),0.75);
  assert.equal(interval(d,1,1),0.5);assert.equal(interval(d,1.1,1.9),0);
  for(const [args,k] of [[[0,0.5],0],[[10,0],0],[[10,1],10]] as const){
    const v=create('binomialdist',args);
    assert.deepEqual([inverse(v,0),inverse(v,0.5),inverse(v,1)],[k,k,k]);
    assert.equal(pdf(v,k),1);assert.equal(sf(v,k),0);assert.equal(cdf(v,k),1);
  }
  // SciPy independent incomplete beta values + exact symmetric jump at max safe n.
  const large=create('binomialdist',[10_000,0.03]);
  relative(sf(large,500),2.7796721641516762e-27,8e-13);
  relative(cdf(large,100),5.461203021848485e-42,8e-13);
  assert.equal(inverse(large,0.99999999),400);assert.equal(inverse(large,1e-20),156);
  assert.equal(cdf(create('binomialdist',[Number.MAX_SAFE_INTEGER,.5]),4503599627370495),.5);
  assert.equal(inverse(create('binomialdist',[Number.MAX_SAFE_INTEGER,.5]),.5),4503599627370495);
  relative(sf(create('binomialdist',[1000,1e-20]),3),4.141712475000031e-70);
});

test('Poisson mass recurrence, integer support, and direct large/small tails',()=>{
  const d=create('poissondist',[1.25]);
  let term=Math.exp(-1.25),sum=0;
  for(let k=0;k<9;k++){
    sum+=term;
    relative(pdf(d,k),term);
    relative(cdf(d,k+0.25),sum);
    term*=1.25/(k+1);
  }
  assert.equal(pdf(d,1.25),0);assert.equal(pdf(d,-1),0);assert.equal(pdf(d,Infinity),0);
  assert.equal(cdf(d,-0.01),0);assert.equal(sf(d,-0.01),1);assert.equal(sf(d,Infinity),0);
  assert.equal(inverse(d,0),0);assert.equal(inverse(d,1),Infinity);
  assert.equal(inverse(d,0.25),0);assert.equal(inverse(d,0.3),1);assert.equal(inverse(d,0.8),2);
  assert.equal(inverse(d,cdf(d,3)),3);
  const large=create('poissondist',[300]);
  assert.equal(cdf(large,500),1);
  relative(sf(large,500),2.2732507044827215e-26);
  relative(cdf(large,50),1.457070355588755e-71);
  assert.equal(inverse(large,.99999999),402);assert.equal(inverse(large,1e-20),154);
  relative(interval(large,500,501),1.5341727118056076e-26*(1+300/501));
  relative(sf(create('poissondist',[1e-20]),3),1e-80/24);
  assert.equal(inverse(create('poissondist',[100_000]),.9999),101178);
});

test('geometric trials to first success, jumps, and both probability endpoints',()=>{
  const d=create('geodist',[0.5]);
  assert.equal(pdf(d,0),0);assert.equal(pdf(d,1),0.5);assert.equal(pdf(d,1.5),0);relative(pdf(d,3),0.125);
  assert.equal(cdf(d,2.9),0.75);assert.equal(sf(d,2.9),0.25);
  assert.deepEqual([0,.5,.5+2**-53,.75,.75+2**-53,.875,.875+2**-53,1].map(p=>inverse(d,p)),[1,1,2,2,3,3,4,Infinity]);
  relative(sf(d,1000),2**-1000,1e-12);
  relative(interval(d,1000,1002),7*2**-1002,1e-12);
  assert.equal(inverse(create('geodist',[.3]),.51),2);
  // Ceil(log1p(-p)/log1p(-success)), evaluated at 70 digits. Around this
  // count the rounded CDF is constant for many adjacent integers.
  assert.equal(inverse(create('geodist',[1e-12]),1-2**-53),36_736_800_569_659);
  const certain=create('geodist',[1]),impossible=create('geodist',[0]);
  for(const p of [0,0.25,1]){
    assert.equal(inverse(certain,p),1);assert.equal(inverse(impossible,p),Infinity);
  }
  assert.equal(pdf(certain,1),1);assert.equal(sf(certain,1),0);
  assert.equal(pdf(impossible,1),0);assert.equal(cdf(impossible,1e300),0);assert.equal(sf(impossible,1e300),1);
  assert.equal(pdf(impossible,Infinity),1);assert.equal(cdf(impossible,Infinity),1);assert.equal(sf(impossible,Infinity),0);
  assert.equal(interval(impossible,0,1e100),0);assert.equal(interval(impossible,0,Infinity),1);
});

test('finite discrete: merge duplicates, omit zero mass and retain exact fractional support and tiny tails',()=>{
  const d=create('discretedist',[[3.25,-1.5,3.25,0,8],[1,2,3,2,0]]);
  assert.deepEqual(d,{kind:'distribution',name:'discretedist',atoms:[[-1.5,0.25],[0,0.25],[3.25,0.5]]});
  assert.equal(pdf(d,3.25),0.5);assert.equal(pdf(d,3),0);assert.equal(pdf(d,8),0);
  assert.equal(cdf(d,3),0.5);assert.equal(sf(d,-1.5),0.75);assert.equal(sf(d,3.25),0);
  assert.deepEqual([0,.25,.25+2**-54,.5,.5+2**-53,1].map(p=>inverse(d,p)),[-1.5,-1.5,0,0,3.25,3.25]);
  assert.equal(interval(d,-1.5,0),0.5);assert.equal(interval(d,0,0),0.25);assert.equal(interval(d,0.1,3),0);
  assert.equal(interval(d,-Infinity,Infinity),1);
  assert.equal(pdf(create('discretedist',[[0.1,0.1,3]]),0.1),2/3);
  const uneven=create('discretedist',[[1,2],[2,1]]);
  assert.equal(cdf(uneven,1),2/3);
  assert.equal(inverse(uneven,2/3),1);
  assert.equal(inverse(uneven,2/3+2**-53),2);
  const rounded=create('discretedist',[[1,2,3,4],[1,5,2,1]]);
  assert.equal(inverse(rounded,cdf(rounded,2)),2);
  const heavy=create('discretedist',[[1,1,2],[Number.MAX_VALUE,Number.MAX_VALUE,Number.MAX_VALUE]]);
  assert.equal(pdf(heavy,1),2/3);
  const tiny=create('discretedist',[[0,1,2,3],[1e-20,1e-20,1e-20,1]]);
  relative(cdf(tiny,2),3e-20);
  const upper=create('discretedist',[[0,1,2,3],[1,1e-20,2e-20,3e-20]]);
  assert.equal(cdf(upper,3),1);
  relative(sf(upper,0),6e-20);relative(interval(upper,1,2),3e-20);
});

test('expensive operations are cancellable and unsupported iteration/counts fail with a budget diagnostic',()=>{
  const stop=new Error('check stopped'),cancel=()=>{let steps=0;return ()=>{if(++steps===5)throw stop;};};
  const isStop=(e:unknown)=>e===stop;
  assert.throws(()=>create('discretedist',[[1,2,3,4,5,6]],cancel()),isStop);
  assert.throws(()=>cdf(create('chisqdist',[80]),60,cancel()),isStop);
  assert.throws(()=>inverse(create('tdist',[5]),0.01,cancel()),isStop);
  assert.throws(()=>inverse(create('poissondist',[50]),0.9,cancel()),isStop);
  const budget=diagnostic('operation-budget','distribution-budget');
  assert.throws(()=>create('discretedist',[Array(10_001).fill(0)]),budget);
  assert.throws(()=>cdf(create('chisqdist',[1e100]),1e100),budget);
  assert.throws(()=>inverse(create('geodist',[1e-18]),0.5),budget);
});
