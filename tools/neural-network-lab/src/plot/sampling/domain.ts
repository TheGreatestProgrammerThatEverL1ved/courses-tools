import { REAL_CONSTANTS } from '../../math/contract.ts';
import type { Limits, RealAst } from '../../math/contract.ts';
import { createExponentProof } from '../../math/exact-exponent.ts';
import { symbolsIn } from '../../math/engine-adapter.ts';
import type { NumericalCurve, PlotViewport } from './contract.ts';
import { ACTIVATIONS } from '../../math/activations.ts';

type Range = readonly [number, number];
interface Enclosure { range: Range; domain: 'valid' | 'invalid' | 'uncertain' }
const unknown: Range = [-Infinity, Infinity];
const containsZero = ([lo, hi]: Range) => lo <= 0 && hi >= 0;
// Bounds are used only to exclude unsafe intervals, never to calculate f(x).
// Widen finite arithmetic bounds to avoid treating a rounded zero as a proof.
const widen = (lo: number, hi: number): Range => Number.isFinite(lo) && Number.isFinite(hi)
  ? [lo - Math.max(Number.MIN_VALUE, Math.abs(lo) * Number.EPSILON * 8), hi + Math.max(Number.MIN_VALUE, Math.abs(hi) * Number.EPSILON * 8)] : unknown;
const product = (a: Range, b: Range): Range => {
  const values = [a[0] * b[0], a[0] * b[1], a[1] * b[0], a[1] * b[1]];
  return values.some(Number.isNaN) ? unknown : widen(Math.min(...values), Math.max(...values));
};

/** Conservative raw-AST domain enclosure, not an alternate scalar evaluator.
 * Every authored child participates, including WithArguments and cancelled
 * factors. Unsupported bounds stay uncertain and cannot certify a bridge.
 */
export function createDomainCheck(ast: RealAst, check: () => void, viewport: PlotViewport, limits: Limits): NumericalCurve['domain'] {
  const exponents = new Map<RealAst, { value: number; oddDenominator: boolean; oddNumerator: boolean } | undefined>();
  const constantExponent = (node: RealAst) => {
    if (exponents.has(node)) return exponents.get(node);
    let exponent;
    if (symbolsIn(node).length === 0) {
      try {
        const proof = createExponentProof(limits, performance.now() + limits.maxTimeMs);
        const rational = proof.get(node, new Map());
        if (rational) exponent = { value: proof.toFloat64(rational), oddDenominator: rational.denominator % 2n !== 0n,
          oddNumerator: rational.numerator % 2n !== 0n };
      } catch { /* Unproved/budget-limited bounds stay uncertain; actual points retain typed diagnostics. */ }
    }
    exponents.set(node, exponent); return exponent;
  };
  return (xMin, xMax) => {
    function walk(node: RealAst): Enclosure {
      check();
      if (typeof node === 'number') return { range: [node, node], domain: 'valid' };
      if (typeof node === 'string') return node === 'x' ? { range: [xMin, xMax], domain: 'valid' }
        : Object.hasOwn(REAL_CONSTANTS, node) ? { range: [REAL_CONSTANTS[node], REAL_CONSTANTS[node]], domain: 'valid' }
        : { range: unknown, domain: 'uncertain' };
      if (!Array.isArray(node)) { const n = Number((node as { num: string }).num); return { range: [n, n], domain: 'valid' }; }
      const [op, ...args] = node;
      const children = args.map(walk);
      let domain: Enclosure['domain'] = children.some(c => c.domain === 'invalid') ? 'invalid'
        : children.some(c => c.domain === 'uncertain') ? 'uncertain' : 'valid';
      const ranges = children.map(c => c.range), [a, b] = ranges;
      let range: Range = unknown;
      if (op === 'Delimiter' || op === 'identity') range = a;
      else if (op === 'WithArguments') range = ranges.at(-1)!;
      else if (op === 'relu') range = [Math.max(0, a[0]), Math.max(0, a[1])];
      else if (op === 'sigmoid') range = widen(ACTIVATIONS.sigmoid.evaluate(a[0]), ACTIVATIONS.sigmoid.evaluate(a[1]));
      else if (op === 'Negate') range = [-a[1], -a[0]];
      else if (op === 'Add' || op === 'Subtract') {
        range = ranges.slice(1).reduce<Range>((sum, r) => op === 'Add'
          ? widen(sum[0] + r[0], sum[1] + r[1]) : widen(sum[0] - r[1], sum[1] - r[0]), a);
      } else if (op === 'Multiply') range = ranges.reduce(product);
      else if (op === 'Divide') {
        if (containsZero(b)) domain = b[0] === 0 && b[1] === 0 ? 'invalid' : domain === 'invalid' ? domain : 'uncertain';
        else range = product(a, [1 / b[1], 1 / b[0]]);
      } else if (op === 'Sqrt') {
        if (a[1] < 0) domain = 'invalid';
        else if (a[0] < 0) domain = domain === 'invalid' ? domain : 'uncertain';
        else range = widen(Math.sqrt(a[0]), Math.sqrt(a[1]));
      } else if (op === 'Root' && b[0] === b[1] && Number.isInteger(b[0]) && b[0] !== 0) {
        const n = b[0];
        if ((n % 2 === 0 && a[1] < 0) || (n < 0 && a[0] === 0 && a[1] === 0)) domain = 'invalid';
        else if ((n % 2 === 0 && a[0] < 0) || (n < 0 && containsZero(a))) domain = domain === 'invalid' ? domain : 'uncertain';
        else {
          const root = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), 1 / n);
          range = widen(Math.min(root(a[0]), root(a[1])), Math.max(root(a[0]), root(a[1])));
        }
      } else if (op === 'Power') {
        const exact = constantExponent(args[1]);
        const n = exact?.value ?? b[0];
        if (exact && (exact.oddDenominator || a[0] >= 0)) {
          if (n <= 0 && containsZero(a)) domain = a[0] === 0 && a[1] === 0 ? 'invalid' : domain === 'invalid' ? domain : 'uncertain';
          else {
            const power = (x: number) => (x < 0 && exact.oddNumerator ? -1 : 1) * Math.pow(Math.abs(x), n);
            const ends = [power(a[0]), power(a[1])];
            if (n > 0 && containsZero(a)) ends.push(0);
            range = widen(Math.min(...ends), Math.max(...ends));
          }
        } else if (exact && !exact.oddDenominator && a[1] < 0) domain = 'invalid';
        else if (exact && !exact.oddDenominator && a[0] < 0) domain = domain === 'invalid' ? domain : 'uncertain';
        else if (a[0] > 0) {
          const ends = [Math.pow(a[0], b[0]), Math.pow(a[0], b[1]), Math.pow(a[1], b[0]), Math.pow(a[1], b[1])];
          range = widen(Math.min(...ends), Math.max(...ends));
        } else domain = domain === 'invalid' ? domain : 'uncertain';
      } else domain = domain === 'invalid' ? domain : 'uncertain';
      if (domain === 'valid' && !range.every(Number.isFinite)) domain = 'uncertain';
      return { range, domain };
    }
    const enclosed = walk(ast);
    return enclosed.domain === 'valid' && (enclosed.range[1] < viewport.yMin || enclosed.range[0] > viewport.yMax)
      ? 'outside' : enclosed.domain;
  };
}
