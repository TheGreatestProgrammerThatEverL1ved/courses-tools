import assert from 'node:assert/strict';
import test from 'node:test';
import { MathFailure } from '../../src/math/contract.ts';
import { isStatistics, statistic } from '../../src/math/analysis/statistics.ts';
import { isStatisticPlot, statisticPlot } from '../../src/plot/statistics.ts';
import type { StatisticPlot } from '../../src/plot/statistics.ts';

const near = (a: number, b: number, relative = 2e-15) => assert.ok(Math.abs(a - b) <= relative * Math.abs(b), `${a} ≠ ${b}`);
const fails = (action: () => unknown, code: string, reason?: string) =>
  assert.throws(action, (e: unknown) => e instanceof MathFailure && e.diagnostic.code === code && (reason === undefined || e.diagnostic.reason === reason));
const p = (x: number, y: number) => ({ x, y });
const line = (a: ReturnType<typeof p>, b: ReturnType<typeof p>) => ({ closed: false, points: [a, b] });
const bar = (lo: number, hi: number, y: number) => ({ closed: true, points: [p(lo, 0), p(hi, 0), p(hi, y), p(lo, y)] });

test('E7.11 sample/population and descriptive catalog fixtures', () => {
  const x = Object.freeze([3, 1, 2]);
  assert.equal(statistic('mean', [x]), 2);
  assert.equal(statistic('median', [x]), 2);
  assert.equal(statistic('min', [x]), 1);
  assert.equal(statistic('max', [x]), 3);
  assert.equal(statistic('var', [x]), 1);
  assert.equal(statistic('stdev', [x]), 1);
  assert.equal(statistic('varp', [x]), 2/3);
  assert.equal(statistic('stdevp', [x]), Math.sqrt(2/3));
  assert.equal(statistic('total', [x]), 6);
  assert.equal(statistic('count', [x]), 3);
  assert.equal(statistic('mad', [x]), 2/3);
  assert.equal(statistic('mad', [[0, 0, 6]]), 8/3); // Distinguishes mean from median absolute deviation.
  assert.equal(statistic('total', [[]]), 0);
  assert.equal(statistic('count', [[]]), 0);
  assert.equal(statistic('var', [[2, 2]]), 0);
  assert.equal(statistic('stdevp', [[4]]), 0);
  assert.equal(statistic('varp', [[4]]), 0);
  assert.deepEqual(x, [3, 1, 2]);
});

test('E7.11 type-7 quantiles, Moore–McCabe quartiles and the required stats summary', () => {
  const odd = [0, 1, 10, 100, 1000], even = [0, 1, 10, 100];
  assert.equal(statistic('quantile', [odd, 0.1]), 0.4);
  assert.equal(statistic('quantile', [odd, 0.25]), 1);
  assert.equal(statistic('quantile', [even, 0.25]), 0.75);
  assert.equal(statistic('quantile', [even, 0]), 0);
  assert.equal(statistic('quantile', [even, 1]), 100);
  // Binary64 p=1/3 is below the exact value by 1/(3·2⁵⁴); the rank is 1−2⁻⁵⁴.
  const jump = 2 ** 54;
  assert.equal(statistic('quantile', [[-jump, jump, jump, jump], 1/3]), jump - 2);
  assert.equal(statistic('median', [even]), 5.5);
  assert.equal(statistic('quartile', [odd, 0]), 0);
  assert.equal(statistic('quartile', [odd, 1]), 0.5);
  assert.equal(statistic('quartile', [even, 1]), 0.5);
  assert.equal(statistic('quartile', [odd, 1.49]), 0.5);
  assert.equal(statistic('quartile', [odd, 1.5]), 10);
  assert.equal(statistic('quartile', [odd, 3]), 550);
  assert.equal(statistic('quartile', [odd, 4]), 1000);
  assert.equal(statistic('quartile', [[2], 3]), 2);
  const summary = statistic('stats', [[5, 4, 1, 3, 2]]);
  assert.deepEqual(summary, {
    kind: 'statistics', min: 1, q1: 2, median: 3, q3: 4, max: 5, count: 5, mean: 3,
    stdev: Math.sqrt(2.5), stdevp: Math.SQRT2,
  });
  const singleton = statistic('stats', [[2]]);
  assert.deepEqual(singleton, {kind: 'statistics', min: 2, q1: 2, median: 2, q3: 2, max: 2, count: 1, mean: 2, stdevp: 0});
  assert.ok(isStatistics(structuredClone(summary)));
  assert.ok(isStatistics(structuredClone(singleton)));
});

test('E7.11 exact shifts, cancellation and representable extreme-scale moments', () => {
  const max = Number.MAX_VALUE, min = Number.MIN_VALUE, base = 1e16;
  assert.equal(statistic('total', [[max, 1, -max]]), 1);
  assert.equal(statistic('total', [[max, max, -max]]), max);
  assert.equal(statistic('total', [[-max, min, max]]), min);
  assert.equal(statistic('mean', [[max, max, max]]), max);
  assert.equal(statistic('mean', [[max, -max, 3]]), 1);
  assert.equal(statistic('median', [[-max, max]]), 0);
  assert.equal(statistic('median', [[min, 2 * min]]), 2 * min);
  assert.equal(statistic('mad', [[-max, max]]), max);
  assert.equal(statistic('var', [[base, base + 2, base + 4]]), 4);
  assert.equal(statistic('stdevp', [[-max, max]]), max);
  assert.equal(statistic('stdevp', [[0, min]]), 0);
  assert.equal(statistic('stdevp', [[0, 3 * min]]), 2 * min);
  assert.equal(statistic('stdev', [[-1e200, 1e200]]), Math.SQRT2 * 1e200);
  assert.equal(statistic('stdev', [[-1e-200, 1e-200]]), Math.SQRT2 * 1e-200);
  const summary = statistic('stats', [[-max, max]]);
  assert.equal(summary.stdevp, max);
  assert.equal(Object.hasOwn(summary, 'stdev'), false);
  assert.ok(isStatistics(summary));
  fails(() => statistic('varp', [[-max, max]]), 'nonfinite-result');
  fails(() => statistic('stdev', [[-max, max]]), 'nonfinite-result');
  fails(() => statistic('total', [[max, max]]), 'nonfinite-result');
});

test('E7.11 covariances, Pearson and Spearman with ties and in original pair order', () => {
  assert.equal(statistic('cov', [[1, 2, 3], [2, 4, 6]]), 2);
  assert.equal(statistic('covp', [[1, 2, 3], [2, 4, 6]]), 4/3);
  assert.equal(statistic('covp', [[1], [2]]), 0);
  assert.equal(statistic('cov', [[0, 1, 2], [3, 3, 3]]), 0);
  assert.equal(statistic('corr', [[3, 1, 2], [6, 2, 4]]), 1);
  assert.equal(statistic('corr', [[3, 1, 2], [2, 6, 4]]), -1);
  assert.equal(statistic('corr', [[-1, 0, 1], [1, -2, 1]]), 0);
  assert.equal(statistic('corr', [[1e-300, 2e-300], [1e300, 2e300]]), 1);
  near(statistic('cov', [[-1e300, 0, 1e300], [1e-300, 0, -1e-300]]), -1);
  assert.equal(statistic('corr', [[-Number.MAX_VALUE, 1, Number.MAX_VALUE], [0, 1, 2]]), 1);
  assert.equal(statistic('spearman', [[1, 2, 3], [3, 2, 1]]), -1);
  // Midrank covariance numerator is 0.5; sums of squared deviations are 4.5 and 5.
  near(statistic('spearman', [[1, 1, 2, 3], [4, 1, 2, 3]]), 1 / Math.sqrt(90));
  assert.equal(statistic('spearman', [[3, 1, 1], [1, 3, 3]]), -1);
});

test('E7.11 rejects bad shapes, ranges, empty/sample inputs and undefined correlations', () => {
  fails(() => statistic('mean', []), 'invalid-arity');
  fails(() => statistic('count', [1]), 'invalid-type');
  fails(() => statistic('total', [[NaN]]), 'invalid-type');
  fails(() => statistic('count', [new Array<number>(1)]), 'invalid-type');
  fails(() => statistic('mean', [[]]), 'domain-error', 'statistics-size');
  fails(() => statistic('stats', [[]]), 'domain-error', 'statistics-size');
  fails(() => statistic('stdev', [[1]]), 'domain-error', 'statistics-size');
  fails(() => statistic('covp', [[], []]), 'domain-error', 'statistics-size');
  fails(() => statistic('cov', [[1], [2, 3]]), 'domain-error', 'statistics-length');
  fails(() => statistic('spearman', [[1, 2, 3], [4, 2]]), 'domain-error', 'statistics-length');
  fails(() => statistic('corr', [[1, 1], [1, 2]]), 'domain-error', 'statistics-zero-variance');
  fails(() => statistic('spearman', [[1, 1], [1, 2]]), 'domain-error', 'statistics-zero-variance');
  fails(() => statistic('quantile', [[1, 2], -0.1]), 'domain-error');
  fails(() => statistic('quantile', [[1, 2], [0.5]]), 'invalid-type');
  fails(() => statistic('quartile', [[1, 2], 5]), 'domain-error');
  fails(() => statistic('total', [Array<number>(4097).fill(0)]), 'operation-budget');
});

test('E7.11 strict statistics guard rejects extras, getters and incoherent numeric fields', () => {
  const s = {kind: 'statistics', min: 1, q1: 2, median: 3, q3: 4, max: 5};
  assert.ok(isStatistics(s));
  let reads = 0;
  const getter = {...s, get mean() { reads++; return 3; }};
  for (const malformed of [
    null, [], {...s, q1: 4}, {...s, min: NaN}, {...s, count: 1.5}, {...s, mean: 9},
    {...s, count: 1, stdev: 1}, {...s, stdevp: -1}, {...s, mean: undefined},
    {...s, unknown: 1}, {...s, [Symbol()]: 1}, Object.create(s), getter,
  ]) assert.equal(isStatistics(malformed), false);
  assert.equal(reads, 0);
});

test('E7.12 histogram count fixture, half-open edges, negative and sparse bins', () => {
  assert.deepEqual(statisticPlot('histogram', [0, 1, 1], {}).paths, [bar(-0.5, 0.5, 1), bar(0.5, 1.5, 2)]);
  const beforeHalf = 0.5 - Number.EPSILON / 4; // Adjacent Float64 strictly below 0.5.
  assert.deepEqual(statisticPlot('histogram', [0.5, -.5, beforeHalf, 1.5, -1.5], {}).paths,
    [bar(-1.5, -0.5, 1), bar(-0.5, 0.5, 2), bar(0.5, 1.5, 1), bar(1.5, 2.5, 1)]);
  for (const alignment of ['left', 'right'] as const) {
    assert.deepEqual(statisticPlot('histogram', [-2, -0.25, 0, 2, 200], {width: 2, alignment}).paths,
      [bar(-2, 0, 2), bar(0, 2, 1), bar(2, 4, 1), bar(200, 202, 1)]);
  }
  assert.deepEqual(statisticPlot('histogram', [-10, -10], {}).paths, [bar(-10.5, -9.5, 2)]);
  assert.deepEqual(statisticPlot('histogram', [], {}).paths, []);
});

test('E7.12 histogram relative/density modes normalize heights and areas respectively', () => {
  const data = [0, 0, 0, 2], geometry = (mode: 'relative' | 'density') =>
    statisticPlot('histogram', data, {width: 2, mode, alignment: 'left'});
  assert.deepEqual(geometry('relative').paths, [bar(0, 2, .75), bar(2, 4, .25)]);
  assert.deepEqual(geometry('density').paths, [bar(0, 2, .375), bar(2, 4, .125)]);
  assert.equal(geometry('density').paths.reduce((sum, {points}) => sum + (points[1].x - points[0].x) * points[2].y, 0), 1);
});

test('E7.12 density uses the two drawn edges, not the nominal width', () => {
  const a = 2 ** 52;
  // The nominal left edge is A+0.5, which rounds down to A; the right edge is A+2.
  const options = {width: 1.5, alignment: 'left', mode: 'density'} as const;
  const {paths} = statisticPlot('histogram', [a], options);
  assert.deepEqual(paths, [bar(a, a + 2, .5)]);
  const {points} = paths[0];
  assert.equal((points[1].x - points[0].x) * points[2].y, 1);
  const twoBins = statisticPlot('histogram', [0, a], options).paths;
  assert.deepEqual(twoBins, [bar(0, 1.5, 1/3), bar(a, a + 2, 1/4)]);
  assert.deepEqual(twoBins.map(({points}) => (points[1].x - points[0].x) * points[2].y), [.5, .5]);
});

test('E7.12 exact/binned dot stacks preserve observations, original in-bin order and bin edges', () => {
  assert.deepEqual(statisticPlot('dotplot', [1, 1, 2], {}).points, [p(1, 1), p(1, 2), p(2, 1)]);
  const data = Object.freeze([0.375, 0.25, 0.25, 0.5, -0.5, -1]);
  assert.deepEqual(statisticPlot('dotplot', data, {}).points,
    [p(-1, 1), p(0.375, 1), p(0.25, 2), p(0.25, 3), p(-0.5, 4), p(0.5, 1)]);
  assert.deepEqual(statisticPlot('dotplot', data, {binned: true}).points,
    [p(-1, 1), p(0, 1), p(0, 2), p(0, 3), p(0, 4), p(1, 1)]);
  assert.deepEqual(statisticPlot('dotplot', [2], {width: 2, alignment: 'left', binned: true}).points, [p(3, 1)]);
  assert.deepEqual(statisticPlot('dotplot', [], {}).points, []);
});

test('E7.12 box median-exclusion, raw offsets/height and nonempty degenerate cases', () => {
  const box = statisticPlot('boxplot', [1, 2, 3, 4, 5], {offset: -3, height: 4});
  assert.deepEqual(box.paths[0], {closed: true, points: [p(1.5, -5), p(4.5, -5), p(4.5, -1), p(1.5, -1)]});
  assert.deepEqual(box.paths[1], line(p(3, -5), p(3, -1)));
  assert.deepEqual(box.paths.slice(2), [
    line(p(1, -3), p(1.5, -3)), line(p(1, -3.4), p(1, -2.6)),
    line(p(4.5, -3), p(5, -3)), line(p(5, -3.4), p(5, -2.6)),
  ]);
  assert.deepEqual(statisticPlot('boxplot', [8, 8, 8], {}).paths, [line(p(8, .5), p(8, 1.5))]);
  assert.deepEqual(statisticPlot('boxplot', [-2], {}).paths, [line(p(-2, .5), p(-2, 1.5))]);
  fails(() => statisticPlot('boxplot', [], {}), 'domain-error', 'statistics-size');
});

test('E7.12 boxplot fences include equality and mark each outlying observation', () => {
  // Odd n=11: Q1=0, Q3=4; the exact fences are -6 and 10.
  const fenceData = [-7, -6, 0, 0, 0, 2, 4, 4, 4, 10, 11];
  const withOutliers = statisticPlot('boxplot', fenceData, {excludeOutliers: true});
  assert.deepEqual(withOutliers.points, [p(-7, 1), p(11, 1)]);
  assert.deepEqual(statisticPlot('boxplot', [1, 2, 3, 4, 5, 100], {}).points, [p(100, 1)]);
  assert.ok(withOutliers.paths.some(x => x.points.some(q => q.x === -6)));
  assert.ok(withOutliers.paths.some(x => x.points.some(q => q.x === 10)));
  const complete = statisticPlot('boxplot', fenceData, {excludeOutliers: false});
  assert.deepEqual(complete.points, []);
  assert.ok(complete.paths.some(x => x.points.some(q => q.x === 11)));
  assert.deepEqual(statisticPlot('boxplot', [0, 0, 0, 0, 1, 10, 10], {excludeOutliers: true}).points, []);
  assert.deepEqual(statisticPlot('boxplot', [0, 0, 0, 0, 0, 0, 0, 0, 0, 10, 10], {excludeOutliers: true}).points,
    [p(10, 1), p(10, 1)]);
  const max = Number.MAX_VALUE;
  assert.deepEqual(statisticPlot('boxplot', [-max, -max, 0, max, max], {excludeOutliers: true}).points, []);
});

test('E7.12 boxplot classifies against exact half-ULP quartiles before drawing', () => {
  const a = 2 ** 52;
  // Q1=A+0.5, Q3=A+3.5, IQR=3 and the exact upper fence is A+8.
  // Rounding the quartiles to A and A+4 before classification would move it to A+10.
  const data = (last: number) => [0, 0, 1, 1, 3, 3, 4, last].map(x => a + x);
  const outlier = statisticPlot('boxplot', data(9), {});
  assert.deepEqual(outlier.points, [p(a + 9, 1)]);
  assert.ok(outlier.paths.every(path => path.points.every(({x}) => x <= a + 4)));
  const onFence = statisticPlot('boxplot', data(8), {});
  assert.deepEqual(onFence.points, []);
  assert.ok(onFence.paths.some(path => path.points.some(({x}) => x === a + 8)));
  const reflected = statisticPlot('boxplot', data(9).map(x => -x), {});
  assert.deepEqual(reflected.points, [p(-a - 9, 1)]);
});

test('E7.12 geometry is strict, cloneable, bounded and rejects impossible coordinates', () => {
  const histogram = statisticPlot('histogram', [1, 2], {});
  const dotplot = statisticPlot('dotplot', [1], {});
  const boxplot = statisticPlot('boxplot', [1, 2], {});
  let reads = 0;
  for (const value of [histogram, dotplot, boxplot]) assert.ok(isStatisticPlot(structuredClone(value)));
  for (const value of [
    {...histogram, x: 1}, {...histogram, name: 'Histogram'},
    {...histogram, paths: new Array(1)}, {...histogram, points: [p(1, 1)]},
    {...histogram, paths: [{closed: false, points: [p(0, 0), p(1, 1)]}]},
    {...dotplot, points: [{x: 1, y: Infinity}]}, {...dotplot, points: [{...p(1, 2), [Symbol()]: true}]},
    {...dotplot, points: [{x: 1, get y() { reads++; return 2; }}]},
    {...dotplot, points: Object.assign([p(0, 0)], {extra: 1})},
    {...boxplot, paths: []}, {...boxplot, paths: [{closed: 'yes', points: [p(0, 0), p(1, 1)]}]},
  ]) assert.equal(isStatisticPlot(value), false);
  assert.equal(reads, 0);
  const atCap = Array.from({length: 2048}, (_, i) => i);
  assert.ok(isStatisticPlot(statisticPlot('histogram', atCap, {})));
  assert.equal(statisticPlot('histogram', atCap, {}).paths.length, 2048);
  fails(() => statisticPlot('histogram', [...atCap, 2048], {}), 'operation-budget');
  const pointCap = Array<number>(4096).fill(1);
  const dots: StatisticPlot = statisticPlot('dotplot', pointCap, {});
  assert.ok(isStatisticPlot(dots));
  assert.deepEqual(dots.points.at(-1), p(1, 4096));
  fails(() => statisticPlot('dotplot', [...pointCap, 1], {}), 'operation-budget');
  fails(() => statisticPlot('histogram', [0], {width: 0}), 'domain-error');
  fails(() => statisticPlot('dotplot', [0], {width: -1}), 'domain-error');
  fails(() => statisticPlot('histogram', [0, NaN], {}), 'invalid-type');
  fails(() => statisticPlot('histogram', [2 ** 52], {}), 'nonfinite-result', 'statistics-plot-resolution');
  fails(() => statisticPlot('histogram', [Number.MAX_VALUE], {width: Number.MAX_VALUE}), 'nonfinite-result', 'statistics-plot-resolution');
  fails(() => statisticPlot('histogram', [0], {width: Number.MIN_VALUE, alignment: 'left', mode: 'density'}),
    'nonfinite-result', 'statistics-plot-resolution');
  fails(() => statisticPlot('boxplot', [0, 1], {offset: Number.MAX_VALUE}), 'nonfinite-result', 'statistics-plot-resolution');
});

test('E7.11/E7.12 cooperative work check aborts during large inputs and leaves them unchanged', () => {
  const data = Object.freeze(Array<number>(512).fill(3));
  const stop = new Error('stop');
  for (const run of [
    (check: () => void) => statistic('spearman', [data, data], check),
    (check: () => void) => statisticPlot('dotplot', data, {}, check),
    (check: () => void) => statisticPlot('boxplot', data, {}, check),
  ]) {
    let checks = 0;
    assert.throws(() => run(() => { if (++checks === 5) throw stop; }), e => e === stop);
  }
  assert.ok(data.every(n => n === 3));
});
