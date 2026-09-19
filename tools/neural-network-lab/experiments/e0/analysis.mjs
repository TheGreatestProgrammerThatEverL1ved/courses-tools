import jstat from 'jstat';
import { Matrix, QrDecomposition } from 'ml-matrix';
import { levenbergMarquardt } from 'ml-levenberg-marquardt';
import { engine } from './math.mjs';
export const { jStat } = jstat;

export function derivativeAt(f, x, h = 1e-5) {
  const left = (f(x)-f(x-h))/h, right = (f(x+h)-f(x))/h;
  if (![left,right].every(Number.isFinite) || Math.abs(left-right) > 1e-3) throw Error('derivative-unresolved');
  return (left+right)/2;
}
export function integrate(f, a, b, tolerance = 1e-9, maxDepth = 20) {
  let evaluations = 0;
  const value = x => { if (++evaluations > 100000) throw Error('integral-budget'); const y=f(x); if (!Number.isFinite(y)) throw Error('integral-domain'); return y; };
  const simpson = (a,b,fa,fm,fb) => (b-a)*(fa+4*fm+fb)/6;
  const recurse = (a,b,fa,fm,fb,s,tol,depth) => {
    const m=(a+b)/2, fl=value((a+m)/2), fr=value((m+b)/2);
    const l=simpson(a,m,fa,fl,fm), r=simpson(m,b,fm,fr,fb), error=l+r-s;
    if (Math.abs(error) <= 15*tol) return l+r+error/15;
    if (depth<=0) throw Error('integral-not-converged');
    return recurse(a,m,fa,fl,fm,l,tol/2,depth-1)+recurse(m,b,fm,fr,fb,r,tol/2,depth-1);
  };
  const fa=value(a), fm=value((a+b)/2), fb=value(b);
  return { value:recurse(a,b,fa,fm,fb,simpson(a,b,fa,fm,fb),tolerance,maxDepth), evaluations, tolerance };
}

export function linearFit(x, y) {
  if (x.length < 2 || x.length !== y.length || ![...x, ...y].every(Number.isFinite)) throw Error('regression-data');
  const qr = new QrDecomposition(new Matrix(x.map(v => [v, 1])));
  if (!qr.isFullRank()) throw Error('rank-deficient');
  const [slope, intercept] = qr.solve(Matrix.columnVector(y)).to1DArray();
  const residuals = x.map((v, i) => y[i] - slope * v - intercept);
  return { slope, intercept, residuals, sse: residuals.reduce((s, r) => s + r * r, 0) };
}
export function exponentialFit(x, y, maxIterations = 100) {
  const fit = levenbergMarquardt({ x, y }, ([a, b]) => t => a * Math.exp(b * t), {
    initialValues: [1, .1], centralDifference: true, gradientDifference: 1e-4,
    maxIterations, errorTolerance: 1e-16, timeout: 2
  });
  const residuals = x.map((t, i) => y[i] - fit.parameterValues[0] * Math.exp(fit.parameterValues[1] * t));
  const sse = residuals.reduce((sum, v) => sum + v * v, 0);
  return { ...fit, residuals, sse, status: Number.isFinite(sse) && sse < 1e-12 ? 'converged' : 'not-converged' };
}
export function distribution(name, ...params) {
  if (!params.every(Number.isFinite)) throw Error('distribution-parameters');
  const [a, b] = params;
  if ((name === 'normal' && !(b > 0)) || (['studentt', 'chisquare', 'poisson'].includes(name) && !(a > 0)) ||
      (name === 'uniform' && !(b > a)) || (name === 'binomial' && !(Number.isInteger(a) && a >= 0 && b >= 0 && b <= 1)) ||
      (name === 'geometric' && !(a > 0 && a <= 1))) throw Error('distribution-parameters');
  // Desmos geodist: кількість випробувань до першого успіху, support 1,2,...
  if (name === 'geometric') return {
    pdf: k => Number.isInteger(k) && k >= 1 ? a * (1 - a) ** (k - 1) : 0,
    cdf: k => k < 1 ? 0 : -Math.expm1(Math.floor(k) * Math.log1p(-a)),
    inv: p => { if (!(p >= 0 && p <= 1)) throw Error('probability'); return p === 0 ? 1 : a === 1 ? 1 : Math.ceil(Math.log1p(-p) / Math.log1p(-a)); }
  };
  const d = jStat[name];
  if (!d) throw Error('unsupported-distribution');
  const pdf = x => d.pdf(x, ...params);
  // jStat 1.9.6 дає t(df=1).cdf(0)=0.5000000180073508;
  // точний центр симетричного розподілу не потребує special functions.
  const cdf = x => name === 'studentt' && x === 0 ? .5 : d.cdf(x, ...params);
  return { pdf, cdf, inv: p => {
    if (!(p >= 0 && p <= 1)) throw Error('probability');
    if (d.inv) return d.inv(p, ...params);
    if (p === 0) return 0;
    if (p === 1) return name === 'binomial' ? a : Infinity;
    let lo = 0, hi = name === 'binomial' ? a : Math.max(1, Math.ceil(a));
    while (cdf(hi) < p) { hi *= 2; if (hi > 1e7) throw Error('quantile-budget'); }
    while (lo < hi) { const mid = Math.floor((lo + hi) / 2); if (cdf(mid) >= p) hi = mid; else lo = mid + 1; }
    return lo;
  } };
}
export function discrete(values, weights) {
  if (!values.length || values.length !== weights.length || !values.every(Number.isFinite) || !weights.every(w => Number.isFinite(w) && w >= 0) || !(jStat.sum(weights) > 0)) throw Error('discrete-parameters');
  const total = jStat.sum(weights), rows = values.map((v, i) => [v, weights[i] / total]).sort((a, b) => a[0] - b[0]);
  return {
    pdf: x => rows.reduce((s, [v, w]) => s + (v === x ? w : 0), 0),
    cdf: x => rows.reduce((s, [v, w]) => s + (v <= x ? w : 0), 0),
    inv: p => { if (!(p >= 0 && p <= 1)) throw Error('probability'); let sum = 0; for (const [v, w] of rows) { sum += w; if (sum >= p) return v; } return rows.at(-1)[0]; }
  };
}
export function inference({ mean, n, sigma, nullMean = 0, student = false }) {
  if (!(n >= 2 && Number.isInteger(n) && sigma > 0) || ![mean, sigma, nullMean].every(Number.isFinite)) throw Error('inference-parameters');
  const stderr = sigma / Math.sqrt(n), score = (mean - nullMean) / stderr;
  const d = student ? distribution('studentt', n - 1) : distribution('normal', 0, 1);
  const left = d.cdf(score), right = d.cdf(-score), critical = d.inv(.975);
  return { score, stderr, dof: student ? n - 1 : null, left, right, p: 2 * Math.min(left, right), ci: [mean - critical * stderr, mean + critical * stderr] };
}

// Memoized рекурсія як proof критичних припущень; довільна граматика — E7.
export function recurrence(kind, n, { maxDepth = 256, maxSteps = 10000, base = true } = {}) {
  let steps = 0;
  const memo = new Map();
  const visit = (k, depth) => {
    if (++steps > maxSteps || depth > maxDepth) throw Error('recursion-budget');
    if (memo.has(k)) return memo.get(k);
    if (base && k <= 1) return 1;
    const value = kind === 'factorial' ? k * visit(k - 1, depth + 1) : visit(k - 1, depth + 1) + visit(k - 2, depth + 1);
    if (!Number.isFinite(value)) throw Error('recursion-overflow');
    memo.set(k, value); return value;
  };
  if (!Number.isInteger(n) || n < 0) throw Error('recursion-domain');
  return { value: visit(n, 0), steps };
}
export function permutation(n,r) {
  if(!Number.isSafeInteger(n)||!Number.isSafeInteger(r)||n<0||r<0||r>n)throw Error('permutation-domain');
  if(r>10000)throw Error('permutation-budget');
  let result=1;for(let i=0;i<r;i++){result*=n-i;if(!Number.isFinite(result))throw Error('permutation-overflow');}return result;
}
export function analysisProbe() {
  const ce = engine();
  const derivative = ce.parse(String.raw`\frac{d}{dx}x^2`).evaluate().subs({ x: 2 }).N().re;
  const integral = ce.parse(String.raw`\int_0^1 x^2\,dx`).N().json;
  const x = [0, .5, 1, 1.5, 2];
  return { derivative, integral, sum: ce.parse(String.raw`\sum_{n=1}^5 n`).N().re,
    product: ce.parse(String.raw`\prod_{n=1}^5 n`).N().re,
    linear: linearFit([0, 1, 2, 3], [1, 3, 5, 7]),
    nonlinear: exponentialFit(x, x.map(t => 2 * Math.exp(.5 * t))),
    normal: distribution('normal', 0, 1).cdf(0), recursion: recurrence('fibonacci', 40) };
}
