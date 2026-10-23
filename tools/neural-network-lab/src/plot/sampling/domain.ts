import { REAL_CONSTANTS } from '../../math/contract.ts';
import type { Limits, RealAst } from '../../math/contract.ts';
import { createExponentProof } from '../../math/exact-exponent.ts';
import { createRealRuntime } from '../../math/runtime.ts';
import { symbolsIn } from '../../math/engine-adapter.ts';
import type { DomainAnalysis, DomainInterval, DomainPiece, NumericalCurve, PlotViewport, RawCurveEnclosure, SamplingRange } from './contract.ts';
import { ACTIVATIONS } from '../../math/activations.ts';

type Range = SamplingRange;
type Enclosure = RawCurveEnclosure;
// Лише тотожне x, без алгебраїчного спрощення чи пошуку коренів.
interface NodeEnclosure extends Enclosure { readonly parameter?: boolean }
const unknown: Range = [-Infinity, Infinity];
const containsZero = ([lo, hi]: Range) => lo <= 0 && hi >= 0;
// Widened Float64 estimates, not certified interval arithmetic or f(x).
// Widen finite arithmetic bounds to avoid treating a rounded zero as a proof.
const widen = (lo: number, hi: number): Range => Number.isFinite(lo) && Number.isFinite(hi)
  ? [lo - Math.max(Number.MIN_VALUE, Math.abs(lo) * Number.EPSILON * 8), hi + Math.max(Number.MIN_VALUE, Math.abs(hi) * Number.EPSILON * 8)] : unknown;
const product = (a: Range, b: Range): Range => {
  const values = [a[0] * b[0], a[0] * b[1], a[1] * b[0], a[1] * b[1]];
  return values.some(Number.isNaN) ? unknown : widen(Math.min(...values), Math.max(...values));
};
const add = (a: Range, b: Range): Range => widen(a[0] + b[0], a[1] + b[1]);
const negate = (a: Range): Range => [-a[1], -a[0]];
const reciprocal = (a: Range): Range => containsZero(a) ? unknown : widen(1 / a[1], 1 / a[0]);

// For a fixed real power on an already checked domain, derivative extrema
// occur at endpoints or zero. Singular derivatives retain unknown bounds.
function powerSlope(a: Range, n: number, power: (x: number) => number): Range {
  if (n === 0) return [0, 0];
  // Float64 n may round to 1 while the exact exponent still selects the
  // positive |x| branch on negative x; retain the proven power's sign.
  if (n === 1) {
    const negative = a[0] < 0 ? -power(-1) : 1;
    return a[1] <= 0 ? [negative, negative] : [Math.min(negative, 1), 1];
  }
  if (n < 1 && containsZero(a)) return unknown;
  const derivative = (x: number) => x === 0 ? 0 : n * power(x) / x;
  const ends = [derivative(a[0]), derivative(a[1])];
  if (containsZero(a)) ends.push(0);
  return widen(Math.min(...ends), Math.max(...ends));
}

/** Conservative raw-AST domain enclosure, not an alternate scalar evaluator.
 * Every authored child participates, including WithArguments and cancelled
 * factors. Unsupported bounds stay uncertain and cannot certify a bridge.
 */
export function createDomainAnalysis(ast: RealAst, check: (work?: 'enclosure') => void, limits: Limits): DomainAnalysis {
  let runtime: ReturnType<typeof createRealRuntime> | undefined;
  const numericExponents = new Map<RealAst, Enclosure | undefined>();
  // A constant exponent must use the same operation order/rounding and raw
  // domain gates as point evaluation. Cache E2.3's result, never the exact p/q
  // or a second arithmetic implementation. WithArguments is evaluated too.
  const numericExponent = (node: RealAst): Enclosure | undefined => {
    if (numericExponents.has(node)) return numericExponents.get(node);
    let enclosed: Enclosure | undefined;
    if (symbolsIn(node).length === 0) {
      check();
      runtime ??= createRealRuntime();
      const result = runtime.evaluate({ source: '', rawAst: node, symbols: [] }, {}, limits);
      check();
      enclosed = result.ok ? { range: [result.value, result.value], slope: [0, 0], domain: 'valid' }
        : { range: unknown, slope: unknown, domain: result.diagnostic.code === 'domain-error' ? 'invalid' : 'uncertain' };
    }
    numericExponents.set(node, enclosed); return enclosed;
  };
  const exponents = new Map<RealAst, { value: number; oddDenominator: boolean; oddNumerator: boolean } | undefined>();
  const constantExponent = (node: RealAst) => {
    if (exponents.has(node)) return exponents.get(node);
    let exponent;
    if (symbolsIn(node).length === 0) {
      check();
      try {
        const proof = createExponentProof(limits, performance.now() + limits.maxTimeMs);
        const rational = proof.get(node, new Map());
        if (rational && (rational.numerator < 0n ? -rational.numerator : rational.numerator)
          <= rational.denominator * BigInt(limits.maxAbsExponent)) exponent = { value: proof.toFloat64(rational), oddDenominator: rational.denominator % 2n !== 0n,
          oddNumerator: rational.numerator % 2n !== 0n };
      } catch { /* Unproved/budget-limited bounds stay uncertain; actual points retain typed diagnostics. */ }
      check();
    }
    exponents.set(node, exponent); return exponent;
  };
  const inspect = (interval: DomainInterval) => {
    const { xMin, xMax, xMinClosed, xMaxClosed } = interval;
    if (![xMin, xMax].every(Number.isFinite) || xMin > xMax
      || typeof xMinClosed !== 'boolean' || typeof xMaxClosed !== 'boolean'
      || (xMin === xMax && (!xMinClosed || !xMaxClosed))) throw new RangeError('Некоректний domain-інтервал.');
    // Caller can meter every actual AST pass, including partition's parts.
    check('enclosure');
    let zeroBoundary = false;
    function walk(node: RealAst): NodeEnclosure {
      check();
      if (typeof node === 'number') return { range: [node, node], slope: [0, 0], domain: 'valid' };
      if (typeof node === 'string') return node === 'x' ? { range: [xMin, xMax], slope: [1, 1], domain: 'valid', parameter: true }
        : Object.hasOwn(REAL_CONSTANTS, node) ? { range: [REAL_CONSTANTS[node], REAL_CONSTANTS[node]], slope: [0, 0], domain: 'valid' }
        : { range: unknown, slope: unknown, domain: 'uncertain' };
      if (!Array.isArray(node)) { const n = Number((node as { num: string }).num); return { range: [n, n], slope: [0, 0], domain: 'valid' }; }
      const [op, ...args] = node;
      const children: NodeEnclosure[] = args.map((arg, i) => op === 'Power' && i === 1 ? numericExponent(arg) ?? walk(arg) : walk(arg));
      let domain: Enclosure['domain'] = children.some(c => c.domain === 'invalid') ? 'invalid'
        : children.some(c => c.domain === 'uncertain') ? 'uncertain' : 'valid';
      const ranges = children.map(c => c.range), [a, b] = ranges;
      const slopes = children.map(c => c.slope), [da, db] = slopes;
      let range: Range = unknown, slope: Range = unknown;
      if (op === 'Delimiter' || op === 'identity') { range = a; slope = da; }
      else if (op === 'WithArguments') { range = ranges.at(-1)!; slope = slopes.at(-1)!; }
      else if (op === 'relu') {
        range = [Math.max(0, a[0]), Math.max(0, a[1])];
        slope = a[1] <= 0 ? [0, 0] : a[0] >= 0 ? da : product([0, 1], da);
      } else if (op === 'sigmoid') {
        range = widen(ACTIVATIONS.sigmoid.evaluate(a[0]), ACTIVATIONS.sigmoid.evaluate(a[1]));
        // Use the stable tail even when sigmoid itself rounds to exactly 1.
        const derivative = (x: number) => { const e = Math.exp(-Math.abs(x)); return e / (1 + e) ** 2; };
        const ends = [derivative(a[0]), derivative(a[1])];
        slope = product(widen(Math.min(...ends), containsZero(a) ? 0.25 : Math.max(...ends)), da);
      } else if (op === 'Negate') { range = negate(a); slope = negate(da); }
      else if (op === 'Add' || op === 'Subtract') {
        range = ranges.slice(1).reduce<Range>((sum, r) => op === 'Add'
          ? widen(sum[0] + r[0], sum[1] + r[1]) : widen(sum[0] - r[1], sum[1] - r[0]), a);
        slope = slopes.slice(1).reduce<Range>((sum, r) => add(sum, op === 'Add' ? r : negate(r)), da);
      } else if (op === 'Multiply') {
        range = a; slope = da;
        for (let i = 1; i < ranges.length; i++) {
          slope = add(product(slope, ranges[i]), product(range, slopes[i]));
          range = product(range, ranges[i]);
        }
      }
      else if (op === 'Divide') {
        if (containsZero(b)) domain = b[0] === 0 && b[1] === 0 ? 'invalid' : domain === 'invalid' ? domain : 'uncertain';
        else {
          const inverse = reciprocal(b);
          range = product(a, inverse);
          slope = product(add(da, negate(product(range, db))), inverse);
        }
      } else if (op === 'Sqrt') {
        if (children[0].parameter) zeroBoundary = true;
        // Supremum 0 на відкритій правій межі не є допустимим x=0.
        if (a[1] < 0 || (children[0].parameter && xMax === 0 && !xMaxClosed)) domain = 'invalid';
        else if (a[0] < 0) domain = domain === 'invalid' ? domain : 'uncertain';
        else {
          range = widen(Math.sqrt(a[0]), Math.sqrt(a[1]));
          slope = product(powerSlope(a, 0.5, Math.sqrt), da);
        }
      } else if (op === 'Root' && b[0] === b[1] && Number.isInteger(b[0]) && b[0] !== 0) {
        const n = b[0];
        if ((n % 2 === 0 && a[1] < 0) || (n < 0 && a[0] === 0 && a[1] === 0)) domain = 'invalid';
        else if ((n % 2 === 0 && a[0] < 0) || (n < 0 && containsZero(a))) domain = domain === 'invalid' ? domain : 'uncertain';
        else {
          const root = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), 1 / n);
          range = widen(Math.min(root(a[0]), root(a[1])), Math.max(root(a[0]), root(a[1])));
          slope = product(powerSlope(a, 1 / n, root), da);
        }
      } else if (op === 'Power') {
        const uncertain = () => { if (domain !== 'invalid') domain = 'uncertain'; };
        const fixedPower = (n: number, power: (x: number) => number) => {
          const ends = [power(a[0]), power(a[1])];
          if (n > 0 && containsZero(a)) ends.push(0);
          range = widen(Math.min(...ends), Math.max(...ends));
          slope = product(powerSlope(a, n, power), da);
        };
        // The numeric exponent limit applies before selecting any Power branch.
        if (b[0] < -limits.maxAbsExponent || b[1] > limits.maxAbsExponent) uncertain();
        else if (a[0] === 0 && a[1] === 0) {
          if (b[1] <= 0) domain = 'invalid';
          else if (b[0] > 0) { range = [0, 0]; slope = [0, 0]; }
          else uncertain();
        } else if (a[0] >= 0 && b[0] === b[1] && db[0] === 0 && db[1] === 0) {
          const n = b[0];
          if (a[0] === 0 && n <= 0) uncertain();
          else fixedPower(n, x => Math.pow(x, n));
        } else if (a[0] > 0) {
          // Variable positive-base exponents retain their numeric enclosure.
          const ends = [Math.pow(a[0], b[0]), Math.pow(a[0], b[1]), Math.pow(a[1], b[0]), Math.pow(a[1], b[1])];
          range = widen(Math.min(...ends), Math.max(...ends));
          slope = product(range, add(product(db, widen(Math.log(a[0]), Math.log(a[1]))), product(b, product(da, reciprocal(a)))));
        } else if (a[0] < 0) {
          const exact = constantExponent(args[1]);
          if (exact && !exact.oddDenominator && a[1] < 0) domain = 'invalid';
          else if (!exact || !exact.oddDenominator) uncertain();
          // Across zero, a common magnitude exponent and a defined zero are
          // required. Otherwise subdivision separates the runtime branches.
          else if (a[1] >= 0 && (b[0] !== b[1] || b[0] !== exact.value || b[0] <= 0)) uncertain();
          else fixedPower(exact.value, x => (x < 0 && exact.oddNumerator ? -1 : 1) * Math.pow(Math.abs(x), exact.value));
        } else uncertain();
      } else domain = domain === 'invalid' ? domain : 'uncertain';
      if (domain === 'valid' && !range.every(Number.isFinite)) domain = 'uncertain';
      if (op === 'Divide' && children[1].parameter) zeroBoundary = true;
      const parameter = (op === 'Delimiter' || op === 'identity') ? children[0].parameter
        : op === 'WithArguments' ? children.at(-1)!.parameter : undefined;
      return { range, slope, domain, parameter };
    }
    const { range, slope, domain } = walk(ast);
    return { enclosure: { range, slope, domain }, zeroBoundary };
  };
  const closed = (xMin: number, xMax: number): DomainInterval => ({ xMin, xMax, xMinClosed: true, xMaxClosed: true });
  return {
    enclose: interval => inspect(interval).enclosure,
    partition(xMin, xMax) {
      const interval = closed(xMin, xMax), whole = inspect(interval);
      if (!whole.zeroBoundary || xMin > 0 || xMax < 0 || xMin === xMax) return [{ interval, enclosure: whole.enclosure }];
      const pieces: DomainPiece[] = [];
      const append = (part: DomainInterval) => { pieces.push({ interval: part, enclosure: inspect(part).enclosure }); };
      if (xMin < 0) append({ ...closed(xMin, 0), xMaxClosed: false });
      append(closed(0, 0));
      if (xMax > 0) append({ ...closed(0, xMax), xMinClosed: false });
      return pieces;
    },
  };
}

/** Чинний render gate: лише Y-класифікація поверх спільного raw-AST ядра.
 * Render не споживає partition і зберігає замкнені sampling-інтервали. */
export function createDomainCheck(ast: RealAst, check: () => void, viewport: PlotViewport, limits: Limits): NumericalCurve['enclose'] {
  const analysis = createDomainAnalysis(ast, check, limits);
  return (xMin, xMax) => {
    const enclosed = analysis.enclose({ xMin, xMax, xMinClosed: true, xMaxClosed: true });
    return { ...enclosed, domain: enclosed.domain === 'valid' && (enclosed.range[1] < viewport.yMin || enclosed.range[0] > viewport.yMax)
      ? 'outside' : enclosed.domain };
  };
}
