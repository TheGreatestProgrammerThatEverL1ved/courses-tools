import { COLLECTION_LIMITS } from '../collections-operators.ts';
import { fail } from '../contract.ts';

export type StatisticName = 'mean' | 'median' | 'min' | 'max' | 'var' | 'stdev' | 'total' | 'count'
  | 'stdevp' | 'varp' | 'quartile' | 'quantile' | 'cov' | 'covp' | 'mad' | 'corr' | 'spearman' | 'stats';

/** Five-number summary plus optional descriptive fields. `stats` fills count,
 * mean and population SD; sample SD is omitted for a singleton or overflow.
 * Its Q1/Q3 follow the E0 catalog fixture via type-7 quantiles, not the
 * Moore–McCabe boxplot; Desmos Help does not specify the `stats` quartile rule. */
export interface Statistics {
  readonly kind: 'statistics';
  readonly min: number;
  readonly q1: number;
  readonly median: number;
  readonly q3: number;
  readonly max: number;
  readonly count?: number;
  readonly mean?: number;
  readonly stdev?: number;
  readonly stdevp?: number;
}

export function isStatistics(value: unknown): value is Statistics {
  try {
    if (!value || typeof value !== 'object') return false;
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return false;
    const required = ['kind', 'min', 'q1', 'median', 'q3', 'max'];
    const optional = ['count', 'mean', 'stdev', 'stdevp'];
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== 'string' || !(required.includes(key) || optional.includes(key))) return false;
      const field = Object.getOwnPropertyDescriptor(value, key);
      if (!field?.enumerable || !('value' in field)) return false;
      if (key === 'kind' ? field.value !== 'statistics' : !Number.isFinite(field.value)) return false;
    }
    if (!required.every(key => Object.hasOwn(value, key))) return false;
    const { min, q1, median, q3, max, count, mean, stdev, stdevp } = value as Statistics;
    return min <= q1 && q1 <= median && median <= q3 && q3 <= max
      && (count === undefined || Number.isSafeInteger(count) && count >= 1 && count <= COLLECTION_LIMITS.maxElements)
      && (mean === undefined || min <= mean && mean <= max)
      && (stdev === undefined || count !== 1 && stdev >= 0)
      && (stdevp === undefined || stdevp >= 0 && (count !== 1 || stdevp === 0));
  } catch {
    return false;
  }
}

type Arg = number | readonly number[];
type Check = () => void;
const noop = () => {};
const checkpoint = (i: number, check: Check) => { if (i % 32 === 0) check(); };
const lessFirst = (a: number, b: number) => a < b ? -1 : a > b ? 1 : 0;
const finite = (x: number) => {
  if (!Number.isFinite(x)) fail('nonfinite-result', 'Статистичний результат не є скінченним.');
  return x;
};

function list(value: Arg, check: Check): readonly number[] {
  if (!Array.isArray(value)) fail('invalid-type', 'Потрібен список чисел.');
  if (value.length > COLLECTION_LIMITS.maxElements) fail('operation-budget', 'Статистичний список перевищує ліміт елементів.');
  for (let i = 0; i < value.length; i++) {
    checkpoint(i, check);
    if (!Object.hasOwn(value, i) || !Number.isFinite(value[i])) fail('invalid-type', 'Список має містити лише скінченні числа.');
  }
  return value;
}

function requireSize(size: number, minimum = 1): void {
  if (size < minimum) fail('domain-error', 'Недостатньо даних для цієї статистики.', {reason: 'statistics-size'});
}

function sorted<T>(data: T[], compare: (a: T, b: T) => number, check: Check): T[] {
  let comparisons = 0;
  return data.sort((a, b) => {
    // Keep sorting interruptible without charging one full evaluation per comparison.
    if (comparisons++ % 128 === 0) check();
    return compare(a, b);
  });
}

const float = new DataView(new ArrayBuffer(8));
const mask = (1n << 52n) - 1n;
const abs = (x: bigint) => x < 0n ? -x : x;
const bits = (x: bigint) => x.toString(2).length;

function dyadic(value: number) {
  float.setFloat64(0, value);
  const raw = float.getBigUint64(0);
  const exponent = Number((raw >> 52n) & 2047n);
  const magnitude = (raw & mask) + (exponent ? 1n << 52n : 0n);
  return { signed: raw >> 63n ? -magnitude : magnitude, power: exponent ? exponent - 1075 : -1074 };
}

/** Exact power-of-two scaling and shifting before accumulating moments.
 * The integers have a fixed Float64 exponent bound, plus at most log2(list cap)
 * sum bits. Small differences and cancellation survive even mixed extremes. */
function scaled(data: readonly number[], check: Check) {
  let power = 1024;
  const parts = data.map((x, i) => {
    checkpoint(i, check);
    const part = dyadic(x);
    if (part.signed !== 0n) power = Math.min(power, part.power);
    return part;
  });
  if (power === 1024) power = 0;
  const units = (part: ReturnType<typeof dyadic>) => part.signed === 0n ? 0n : part.signed << BigInt(part.power - power);
  const origin = parts.length ? units(parts[0]) : 0n;
  let sum = 0n;
  const differences = parts.map((part, i) => {
    checkpoint(i, check);
    const difference = units(part) - origin;
    sum += difference;
    return difference;
  });
  return { differences, sum, origin, power };
}

function integerSqrt(x: bigint): bigint {
  if (x < 2n) return x;
  let q = 1n << BigInt(Math.ceil(bits(x) / 2));
  for (;;) {
    const next = (q + x / q) / 2n;
    if (next >= q) return q;
    q = next;
  }
}

/** Round a dyadic-scaled rational (or its square root) once to binary64,
 * including subnormals and ties to even. No conversion of huge sums/products
 * to Number before the final ≤53-bit significand. */
function rounded(n: bigint, d: bigint, power: number, root = false): number {
  if (n === 0n) return 0;
  const magnitude = abs(n);
  let exponent = bits(magnitude) - bits(d);
  if (exponent >= 0 ? magnitude < (d << BigInt(exponent)) : (magnitude << BigInt(-exponent)) < d) exponent--;
  exponent += power;
  const unit = Math.max(-1074, (root ? Math.floor(exponent / 2) : exponent) - 52);
  if (unit > 971) return n < 0n ? -Infinity : Infinity;
  const shift = power - (root ? 2 * unit : unit);
  const numerator = shift >= 0 ? magnitude << BigInt(shift) : magnitude;
  const denominator = shift < 0 ? d << BigInt(-shift) : d;
  let q = numerator / denominator;
  let half: bigint;
  if (root) {
    q = integerSqrt(q);
    half = 4n * numerator - denominator * (2n * q + 1n) ** 2n;
  } else {
    half = 2n * (numerator % denominator) - denominator;
  }
  if (half > 0n || (half === 0n && q % 2n !== 0n)) q++;
  return (n < 0n ? -Number(q) : Number(q)) * 2 ** unit;
}

function inner(a: readonly bigint[], b: readonly bigint[], check: Check): bigint {
  let sum = 0n;
  for (let i = 0; i < a.length; i++) {
    checkpoint(i, check);
    sum += a[i] * b[i];
  }
  return sum;
}

function moment(data: ReturnType<typeof scaled>, n: bigint, check: Check): bigint {
  return n * inner(data.differences, data.differences, check) - data.sum ** 2n;
}

function ranks(data: readonly number[], check: Check): number[] {
  const order = sorted(data.map((_, i) => i), (a, b) => lessFirst(data[a], data[b]), check);
  const result = new Array<number>(data.length);
  for (let first = 0; first < order.length;) {
    let end = first + 1;
    while (end < order.length && data[order[end]] === data[order[first]]) {
      checkpoint(end, check);
      end++;
    }
    // All tied observations get the mean of their one-based positions.
    const rank = (first + 1 + end) / 2;
    for (let i = first; i < end; i++) {
      checkpoint(i, check);
      result[order[i]] = rank;
    }
    first = end;
  }
  return result;
}

function interpolate(a: number, b: number, numerator: bigint, shift: bigint): number {
  if (numerator === 0n || a === b) return a;
  const x = dyadic(a), y = dyadic(b);
  const power = Math.min(x.power, y.power);
  const left = x.signed << BigInt(x.power - power), right = y.signed << BigInt(y.power - power);
  return rounded((left << shift) + (right - left) * numerator, 1n, power - Number(shift));
}

// Type-7 ranks (n−1)p, computed before rounding so a near-integer rank
// does not lose its fractional contribution at a large jump in the data.
function quantile(data: readonly number[], p: number): number {
  const t = dyadic(p), shift = BigInt(-t.power);
  const rank = BigInt(data.length - 1) * t.signed, floor = rank >> shift;
  const i = Number(floor);
  return interpolate(data[i], data[Math.min(i + 1, data.length - 1)], rank - (floor << shift), shift);
}

type MedianPair = readonly [number, number];

function medianPair(values: readonly number[], start: number, end: number): MedianPair {
  const left = start + Math.floor((end - start - 1) / 2);
  return [values[left], values[left + ((end - start) % 2 ? 0 : 1)]];
}

function mooreMcCabe(values: readonly number[], quartile: number): MedianPair {
  const middle = Math.floor(values.length / 2);
  switch (quartile) {
    case 0: return [values[0], values[0]];
    case 1: return medianPair(values, 0, middle || 1);
    case 2: return medianPair(values, 0, values.length);
    case 3: return medianPair(values, values.length - (middle || 1), values.length);
    default: return [values[values.length - 1], values[values.length - 1]];
  }
}

/** Desmos Data Visualizations (help article 360022405991) specifies
 * Moore–McCabe for boxplots: omit the middle observation from both halves
 * for odd n. Return the two exact operands of each midpoint so downstream
 * fence classification need not use rounded quartiles. */
export function boxOrderStatistics(data: readonly number[], check: Check = noop) {
  check();
  const values = sorted([...list(data, check)], lessFirst, check);
  requireSize(values.length);
  return {
    min: values[0], max: values[values.length - 1],
    q1: mooreMcCabe(values, 1), median: mooreMcCabe(values, 2), q3: mooreMcCabe(values, 3),
  };
}

/** Inputs are already paired (e.g. same-row table values), never truncated.
 * `total` and `count` accept an empty list; other statistics require data. */
export function statistic(name: 'stats', args: readonly Arg[], check?: Check): Statistics;
export function statistic(name: Exclude<StatisticName, 'stats'>, args: readonly Arg[], check?: Check): number;
export function statistic(name: StatisticName, args: readonly Arg[], check?: Check): number | Statistics;
export function statistic(name: StatisticName, args: readonly Arg[], check: Check = noop): number | Statistics {
  check();
  const paired = name === 'cov' || name === 'covp' || name === 'corr' || name === 'spearman';
  const hasProbability = name === 'quartile' || name === 'quantile';
  if (args.length !== (paired || hasProbability ? 2 : 1)) fail('invalid-arity', 'Некоректна кількість аргументів статистичної функції.');
  const a = list(args[0], check), size = a.length, n = BigInt(size);
  if (name === 'count') return size;
  if (name === 'total' && size === 0) return 0;
  if (paired) {
    const b = list(args[1], check);
    if (size !== b.length) fail('domain-error', 'Парні статистики потребують списків однакової довжини.', {reason: 'statistics-length'});
    requireSize(size, name === 'covp' ? 1 : 2);
    const x = scaled(name === 'spearman' ? ranks(a, check) : a, check);
    const y = scaled(name === 'spearman' ? ranks(b, check) : b, check);
    const xy = n * inner(x.differences, y.differences, check) - x.sum * y.sum;
    if (name === 'cov' || name === 'covp') return finite(rounded(xy, n * (name === 'cov' ? n - 1n : n), x.power + y.power));
    const xx = moment(x, n, check), yy = moment(y, n, check);
    if (xx === 0n || yy === 0n) fail('domain-error', 'Кореляцію не визначено за нульової дисперсії.', {reason: 'statistics-zero-variance'});
    return (xy < 0n ? -1 : 1) * rounded(xy ** 2n, xx * yy, 0, true);
  }
  requireSize(size, name === 'var' || name === 'stdev' ? 2 : 1);
  switch (name) {
    case 'min':
    case 'max': {
      let result = a[0];
      for (let i = 1; i < size; i++) {
        checkpoint(i, check);
        result = name === 'min' ? Math.min(result, a[i]) : Math.max(result, a[i]);
      }
      return result;
    }
    case 'median':
    case 'quantile':
    case 'quartile':
    case 'stats': {
      let index = 0.5;
      if (hasProbability) {
        const q = args[1], upper = name === 'quartile' ? 4 : 1;
        if (typeof q !== 'number') fail('invalid-type', 'Індекс квантіля має бути числом.');
        if (!Number.isFinite(q) || q < 0 || q > upper) fail('domain-error', 'Індекс квантіля поза допустимим діапазоном.');
        index = q;
      }
      const values = sorted([...a], lessFirst, check);
      // The graphing calculator rounds a fractional quartile index, then
      // uses the median-of-halves definition, unlike `quantile`.
      if (name === 'quartile') {
        const [a, b] = mooreMcCabe(values, Math.round(index));
        return interpolate(a, b, 1n, 1n);
      }
      if (name !== 'stats') return quantile(values, index);
      // E0's mandatory five-number fixture uses quantile at 1/4 and 3/4.
      const x = scaled(a, check), xx = moment(x, n, check);
      const stdev = size === 1 ? undefined : rounded(xx, n * (n - 1n), 2 * x.power, true);
      return {
        kind: 'statistics', min: values[0], q1: quantile(values, 0.25),
        median: quantile(values, 0.5), q3: quantile(values, 0.75), max: values[size - 1], count: size,
        mean: rounded(x.sum + n * x.origin, n, x.power),
        stdevp: rounded(xx, n * n, 2 * x.power, true),
        ...(stdev !== undefined && Number.isFinite(stdev) ? { stdev } : {}),
      };
    }
    case 'total':
    case 'mean':
    case 'mad':
    case 'var':
    case 'varp':
    case 'stdev':
    case 'stdevp': {
      const x = scaled(a, check);
      if (name === 'total' || name === 'mean') return finite(rounded(x.sum + n * x.origin, name === 'mean' ? n : 1n, x.power));
      if (name === 'mad') {
        let sum = 0n;
        for (let i = 0; i < size; i++) {
          checkpoint(i, check);
          sum += abs(n * x.differences[i] - x.sum);
        }
        return finite(rounded(sum, n * n, x.power));
      }
      const xx = moment(x, n, check);
      const df = name === 'var' || name === 'stdev' ? n - 1n : n;
      return finite(rounded(xx, n * df, 2 * x.power, name === 'stdev' || name === 'stdevp'));
    }
    default:
      return fail('invalid-input', 'Невідома статистична функція.');
  }
}
