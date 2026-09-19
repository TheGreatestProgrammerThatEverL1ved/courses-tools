import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analysisProbe, distribution, discrete, inference, recurrence, linearFit, exponentialFit, jStat, derivativeAt, integrate, permutation } from './analysis.mjs';
const near = (a, b, eps = 1e-10) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b} ±${eps}`);
test('R3: локальний nPr закриває виявлену прогалину CE на цілих аргументах',()=>{
  assert.equal(permutation(5,2),20);assert.equal(permutation(0,0),1);assert.equal(permutation(5,5),120);
  assert.throws(()=>permutation(2,-1),/domain/);assert.throws(()=>permutation(2.5,1),/domain/);
  assert.throws(()=>permutation(10001,10001),/budget/);assert.throws(()=>permutation(1000,1000),/overflow/);
});
test('R3: CE calculus, QR та Levenberg–Marquardt з незалежними еталонами', () => {
  const r = analysisProbe();
  near(r.derivative, 4); near(r.integral[1], 1/3, 1e-8); assert.equal(r.integral[0], 'Measurement');
  near(r.sum, 15); near(r.product, 120); near(r.linear.slope, 2, 1e-8); near(r.linear.intercept, 1, 1e-8);
  assert.ok(r.linear.sse < 1e-20);
  near(r.nonlinear.parameterValues[0], 2, 1e-7); near(r.nonlinear.parameterValues[1], .5, 1e-7);
  assert.equal(r.nonlinear.status, 'converged'); assert.ok(r.nonlinear.sse < 1e-12);
  assert.throws(() => linearFit([1,1,1], [2,3,4]), /rank/);
  assert.equal(exponentialFit([0,1,2], [2,3,5], 1).status, 'not-converged');
  console.log('R3 numerical evidence', JSON.stringify(r));
});
test('R3: усі 8 сімейств, PDF/PMF, CDF, quantile, support, хвости та помилки', () => {
  const cases = [
    ['normal', [0,1], 0, 1 / Math.sqrt(2 * Math.PI), .5, 0],
    ['studentt', [1], 0, 1 / Math.PI, .5, 0], // df=1 — Cauchy.
    ['chisquare', [2], 2, Math.exp(-1)/2, 1-Math.exp(-1), 2*Math.log(2)],
    ['uniform', [0,2], 1, .5, .5, 1],
    ['binomial', [2,.5], 1, .5, .75, 1],
    ['poisson', [1], 0, Math.exp(-1), Math.exp(-1), 1],
    ['geometric', [.5], 1, .5, .5, 1]
  ];
  for (const [name, p, x, pdf, cdf, median] of cases) {
    const d = distribution(name, ...p); near(d.pdf(x), pdf, 1e-8); near(d.cdf(x), cdf, 1e-8); near(d.inv(.5), median, 1e-7);
    assert.throws(() => d.inv(-.1), /probability/);
  }
  const d = discrete([0,1], [1,3]); near(d.pdf(1), .75); near(d.cdf(0), .25); near(d.inv(.5), 1);
  near(d.pdf(2), 0); assert.throws(() => discrete([1],[0]), /parameters/);
  near(distribution('geometric', [.5][0]).pdf(0), 0);
  near(distribution('normal', 0,1).cdf(-6), 9.865876450376946e-10, 1e-15);
  near(distribution('normal', 0,1).inv(.975), 1.959963984540054, 1e-7);
  for (const [name,p] of [['normal',[0,0]],['studentt',[-1]],['chisquare',[0]],['uniform',[2,1]],['binomial',[2.5,.5]],['poisson',[-1]],['geometric',[0]]]) assert.throws(() => distribution(name,...p), /parameters/);
});
test('R3: статистика, z/t/proportion/χ² scores, p-values та інтервали', () => {
  near(jStat.mean([1,2,3]),2); near(jStat.variance([1,2,3],true),1); near(jStat.variance([1,2,3],false),2/3);
  near(jStat.corrcoeff([1,2,3],[2,4,6]),1);
  const z = inference({ mean: 1, n: 4, sigma: 1 });
  near(z.score,2); near(z.p,.0455002638963584,1e-8);
  near(z.ci[0],.020018007729973,1e-7); near(z.ci[1],1.979981992270027,1e-7);
  const t = inference({ mean: 1, n: 2, sigma: 1, student: true });
  near(t.score, Math.sqrt(2)); near(t.p,1 - 2/Math.PI * Math.atan(Math.sqrt(2)),1e-8); near(t.dof,1);
  const proportion = inference({ mean: .6, n: 100, sigma: .5, nullMean: .5 });
  near(proportion.score,2); near(proportion.p,z.p);
  // GOF: O=[10,20], E=[15,15]; незалежний ручний score=10/3, df=1.
  const score = (10-15)**2/15 + (20-15)**2/15;
  near(score,10/3); near(1-distribution('chisquare',1).cdf(score),.067889154861829,1e-8);
  assert.throws(() => inference({ mean: 1, n: 3, sigma: 0 }), /parameters/);
});
test('R3: memoized складна рекурсія, відсутня база й ліміти', () => {
  assert.equal(recurrence('factorial',5).value,120);
  assert.equal(recurrence('fibonacci',40).value,165580141);
  assert.ok(recurrence('fibonacci',40).steps < 100);
  assert.throws(() => recurrence('factorial',5,{base:false}), /budget/);
  assert.throws(() => recurrence('fibonacci',1000), /budget/);
  assert.throws(() => recurrence('factorial',171), /overflow/);
});
test('R3: чисельний резерв calculus діагностує кути, розриви та незбіжність', () => {
  near(derivativeAt(x=>x*x,2),4,1e-8);
  assert.throws(()=>derivativeAt(Math.abs,0),/unresolved/);
  near(integrate(x=>x*x,0,1).value,1/3,1e-8);
  near(integrate(Math.sin,0,Math.PI).value,2,1e-8);
  assert.throws(()=>integrate(x=>1/x,-1,1),/domain/);
  assert.throws(()=>integrate(Math.exp,0,10,1e-12,0),/not-converged/);
});
