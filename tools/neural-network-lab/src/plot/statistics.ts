import { boxOrderStatistics } from '../math/analysis/statistics.ts';
import { COLLECTION_LIMITS } from '../math/collections-operators.ts';
import { fail } from '../math/contract.ts';
import { SAMPLING_LIMITS } from './sampling/contract.ts';
import { add, compare, exact, mul, rounded, sub } from './viewport-exact.ts';
import type { Rational } from './viewport-exact.ts';

export type StatisticPlotName = 'histogram' | 'dotplot' | 'boxplot';
export interface StatisticPlotOptions {
  readonly width?: number;
  readonly alignment?: 'center' | 'left' | 'right';
  readonly mode?: 'count' | 'relative' | 'density';
  readonly offset?: number;
  readonly height?: number;
  readonly binned?: boolean;
  readonly excludeOutliers?: boolean;
}
interface Point { readonly x: number; readonly y: number }
interface Path { readonly points: readonly Point[]; readonly closed: boolean }
export interface StatisticPlot {
  readonly kind: 'statistic-plot';
  readonly name: StatisticPlotName;
  readonly paths: readonly Path[];
  readonly points: readonly Point[];
}

const maxPaths = Math.min(SAMPLING_LIMITS.maxIntervals, Math.floor(SAMPLING_LIMITS.maxVertices / 4));
const maxData = Math.min(COLLECTION_LIMITS.maxElements, SAMPLING_LIMITS.maxEvaluations);
const noop = () => {};
const point = (x: number, y: number): Point => ({ x: x === 0 ? 0 : x, y: y === 0 ? 0 : y });
const path = (closed: boolean, ...points: Point[]): Path => ({ points, closed });
const isName = (name: unknown): name is StatisticPlotName => name === 'histogram' || name === 'dotplot' || name === 'boxplot';
const impossible = () => fail('nonfinite-result', 'Межі статистичного графіка не можна подати скінченними розрізнюваними координатами.', {reason: 'statistics-plot-resolution'});
const tooLarge = () => fail('operation-budget', 'Перевищено бюджет статистичної геометрії.');

function plainRecord(value: unknown, keys: readonly string[]): boolean {
  if (!value || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null || Reflect.ownKeys(value).length !== keys.length) return false;
  return keys.every(key => {
    const field = Object.getOwnPropertyDescriptor(value, key);
    return field?.enumerable && 'value' in field;
  });
}

function plainArray(value: unknown, cap: number): value is readonly unknown[] {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype || value.length > cap
      || Reflect.ownKeys(value).length !== value.length + 1) return false;
  for (let i = 0; i < value.length; i++) {
    const field = Object.getOwnPropertyDescriptor(value, i);
    if (!field?.enumerable || !('value' in field)) return false;
  }
  return true;
}

function isPoint(value: unknown): value is Point {
  if (!plainRecord(value, ['x', 'y'])) return false;
  const {x, y} = value as Point;
  return Number.isFinite(x) && Number.isFinite(y);
}

export function isStatisticPlot(value: unknown): value is StatisticPlot {
  try {
    if (!plainRecord(value, ['kind', 'name', 'paths', 'points'])) return false;
    const {kind, name, paths, points} = value as StatisticPlot;
    if (kind !== 'statistic-plot' || !isName(name) || !plainArray(points, maxData) || !points.every(isPoint)
        || !plainArray(paths, maxPaths)) return false;
    if ((name === 'dotplot' && paths.length) || (name === 'histogram' && points.length) || (name === 'boxplot' && !paths.length)) return false;
    let vertices = points.length;
    for (const entry of paths) {
      if (!plainRecord(entry, ['closed', 'points'])) return false;
      const p = entry as Path;
      if (typeof p.closed !== 'boolean' || !plainArray(p.points, SAMPLING_LIMITS.maxVertices - vertices)
          || p.points.length < (p.closed ? 3 : 2) || !p.points.every(isPoint)) return false;
      if (name === 'histogram' && (!p.closed || p.points.length !== 4)) return false;
      vertices += p.points.length;
    }
    return true;
  } catch {
    return false;
  }
}

interface Bin { readonly index: number; readonly lo: number; readonly hi: number; readonly values: number[] }

/** All occupied bins use the same rounded grid edges and [lo, hi) membership.
 * A left- vs right-aligned grid of integer multiples has the same edges;
 * only the name of the anchor changes. No tolerance swallows values below an edge. */
function binFor(x: number, width: number, centered: boolean): Omit<Bin, 'values'> {
  const gridEdge = (index: number) => {
    if (!Number.isSafeInteger(index)) return impossible();
    const multiple = centered ? index - 0.5 : index;
    if (centered && index - multiple !== 0.5) return impossible();
    return multiple * width;
  };
  let index = Math.floor(x / width + (centered ? 0.5 : 0));
  // Division can round to a neighbouring bin; verify against the edges we emit.
  // Only a bounded repair is allowed, never a clamped or truncated interval.
  for (let attempt = 0; attempt < 3; attempt++) {
    const lo = gridEdge(index), hi = gridEdge(index + 1);
    if (lo >= hi) return impossible();
    if (x >= lo && x < hi) {
      if (!Number.isFinite(lo) || !Number.isFinite(hi)) return impossible();
      return { index, lo, hi };
    }
    index += x < lo ? -1 : 1;
  }
  return impossible();
}

function outside(value: number, fence: Rational, approximation: number, side: -1 | 1): boolean {
  // For Float64 observations the approximation only leaves equality ambiguous.
  return value === approximation ? compare(exact(value), fence) === side
    : side === -1 ? value < approximation : value > approximation;
}

function exactMidpoint([a, b]: readonly [number, number]): Rational {
  const x = exact(a);
  return a === b ? x : mul(add(x, exact(b)), {n: 1n, d: 2n});
}

function drawBox(data: readonly number[], offset: number, height: number, excludeOutliers: boolean,
  paths: Path[], points: Point[], check: () => void): void {
  const order = boxOrderStatistics(data, check);
  const a = exactMidpoint(order.q1), b = exactMidpoint(order.q3);
  const bottom = offset - height / 2, top = offset + height / 2;
  if (!Number.isFinite(bottom) || !Number.isFinite(top) || !(bottom < offset && offset < top)) impossible();
  let left = order.min, right = order.max;
  if (excludeOutliers) {
    const reach = mul(sub(b, a), {n: 3n, d: 2n});
    const lower = sub(a, reach), upper = add(b, reach);
    const lo = rounded(lower), hi = rounded(upper);
    left = Infinity;
    right = -Infinity;
    for (let i = 0; i < data.length; i++) {
      if (i % 32 === 0) check();
      const x = data[i];
      if (outside(x, lower, lo, -1) || outside(x, upper, hi, 1)) {
        points.push(point(x, offset));
      } else {
        left = Math.min(left, x);
        right = Math.max(right, x);
      }
    }
  }
  const q1 = rounded(a), median = rounded(exactMidpoint(order.median)), q3 = rounded(b);
  const vertical = (x: number) => path(false, point(x, bottom), point(x, top));
  const cap = (x: number) => {
    const low = offset - height / 10, high = offset + height / 10;
    if (!(low < offset && offset < high)) impossible();
    return path(false, point(x, low), point(x, high));
  };
  if (q1 < q3) paths.push(path(true, point(q1, bottom), point(q3, bottom), point(q3, top), point(q1, top)));
  if (q1 === q3 || median !== q1 && median !== q3) paths.push(vertical(median));
  if (left < q1) paths.push(path(false, point(left, offset), point(q1, offset)), cap(left));
  if (q3 < right) paths.push(path(false, point(q3, offset), point(right, offset)), cap(right));
}

/** Pure world-space geometry. Histograms emit only nonempty bars (with density
 * normalized to the drawn bin width); dotplots retain every observation. The box
 * defaults to 1.5 IQR fences, placing
 * whiskers at the extreme inliers and drawing outliers separately (as in the
 * Desmos calculator). `excludeOutliers: false` instead uses min/max whiskers.
 * Empty histogram/dotplot is empty geometry; an empty boxplot is undefined. */
export function statisticPlot(name: StatisticPlotName, data: readonly number[], options: StatisticPlotOptions,
  check: () => void = noop): StatisticPlot {
  check();
  if (!isName(name)) fail('invalid-input', 'Невідомий статистичний графік.');
  if (!Array.isArray(data)) fail('invalid-type', 'Для статистичного графіка потрібен список чисел.');
  if (data.length > maxData) tooLarge();
  if (!options || typeof options !== 'object' || Array.isArray(options)) fail('invalid-input', 'Некоректні налаштування статистичного графіка.');
  const { width = 1, alignment = 'center', mode = 'count', offset = 1, height = 1, binned = false, excludeOutliers = true } = options;
  if (!(Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0 && Number.isFinite(offset))) {
    fail('domain-error', 'Ширина й висота мають бути додатними скінченними числами, зміщення — скінченним числом.');
  }
  if (!['center', 'left', 'right'].includes(alignment) || !['count', 'relative', 'density'].includes(mode)
      || typeof binned !== 'boolean' || typeof excludeOutliers !== 'boolean') {
    fail('invalid-input', 'Некоректні налаштування статистичного графіка.');
  }
  const paths: Path[] = [], points: Point[] = [];
  const result = {kind: 'statistic-plot' as const, name, paths, points};
  if (name === 'boxplot') {
    drawBox(data, offset, height, excludeOutliers, paths, points, check);
    return result;
  }
  const bins = new Map<number, Bin>();
  for (let i = 0; i < data.length; i++) {
    if (i % 32 === 0) check();
    if (!Object.hasOwn(data, i) || !Number.isFinite(data[i])) fail('invalid-type', 'Список має містити лише скінченні числа.');
    const x = data[i];
    const grid = binFor(x, width, alignment === 'center');
    let bin = bins.get(grid.index);
    if (!bin) {
      if (name === 'histogram' && bins.size === maxPaths) tooLarge();
      bin = {...grid, values: []};
      bins.set(grid.index, bin);
    }
    bin.values.push(x);
  }
  let comparisons = 0;
  const ordered = [...bins.values()].sort((a, b) => {
    if (comparisons++ % 128 === 0) check();
    return a.index - b.index;
  });
  for (const bin of ordered) {
    check();
    const {lo, hi, values} = bin, count = values.length;
    if (name === 'histogram') {
      const relative = count / data.length;
      let y = mode === 'count' ? count : relative;
      if (mode === 'density') {
        const drawnWidth = hi - lo;
        if (!Number.isFinite(drawnWidth) || drawnWidth <= 0) impossible();
        y /= drawnWidth;
      }
      if (!Number.isFinite(y) || y <= 0) impossible();
      paths.push(path(true, point(lo, 0), point(hi, 0), point(hi, y), point(lo, y)));
    } else {
      const center = (bin.index + (alignment === 'center' ? 0 : 0.5)) * width;
      if (binned && !(lo < center && center < hi)) impossible();
      for (let j = 0; j < count; j++) {
        if (j % 32 === 0) check();
        points.push(point(binned ? center : values[j], j + 1));
      }
    }
  }
  return result;
}
