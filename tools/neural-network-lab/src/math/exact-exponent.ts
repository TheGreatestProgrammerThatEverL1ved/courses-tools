import { checkTime, fail, REAL_CONSTANTS } from './contract.ts';
import type { Limits, RealAst } from './contract.ts';

export interface Rational { readonly numerator: bigint; readonly denominator: bigint }
const abs = (n: bigint) => n < 0n ? -n : n;
const bits = (n: bigint) => abs(n).toString(2).length;

/** A bounded proof of a rational exponent, not a second numeric runtime.
 * All numeric/domain checks run on the original tree first. Unsupported exact
 * identities stay unproven; CE's approximate fraction guesses are never used.
 */
export function createExponentProof(limits: Limits, deadline: number) {
  let steps = 0;
  function step(): void {
    checkTime(deadline);
    if (++steps > limits.maxRationalSteps) fail('operation-budget', 'Перевищено кроки точної перевірки показника.');
  }
  function bounded(n: bigint): bigint {
    if (bits(n) > limits.maxRationalBits) fail('operation-budget', 'Перевищено розмір точного показника.');
    return n;
  }
  function gcd(a: bigint, b: bigint): bigint {
    a = abs(a); b = abs(b);
    while (b) { step(); [a, b] = [b, a % b]; }
    return a;
  }
  function fraction(n: bigint, d: bigint): Rational {
    step();
    if (d === 0n) fail('domain-error', 'Ділення на нуль у точному показнику.', { reason: 'divide-by-zero' });
    if (d < 0n) { n = -n; d = -d; }
    const divisor = gcd(n, d);
    return { numerator: bounded(n / divisor), denominator: bounded(d / divisor) };
  }
  function decimal(token: string): Rational {
    step();
    const match = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(token)!;
    let digits = ((match[2] || '') + (match[3] || '')).replace(/^0+/, '');
    if (!digits) return { numerator: 0n, denominator: 1n };
    let scale = (match[3]?.length ?? 0) - Number(match[4] ?? 0);
    // Cancel powers of ten before allocating a BigInt or exponentiating.
    let zeros = 0;
    while (digits[digits.length - zeros - 1] === '0') zeros++;
    digits = digits.slice(0, digits.length - zeros); scale -= zeros;
    if (digits.length > Math.ceil(limits.maxRationalBits * Math.log10(2))
      || !Number.isSafeInteger(scale) || Math.abs(scale) * Math.log2(10) > limits.maxRationalBits) {
      fail('operation-budget', 'Числовий токен перевищує бюджет точного показника.');
    }
    let n = bounded(BigInt(digits));
    if (match[1] === '-') n = -n;
    const power = bounded(10n ** BigInt(Math.abs(scale)));
    return scale < 0 ? fraction(n * power, 1n) : fraction(n, power);
  }
  function multiply(a: Rational, b: Rational): Rational {
    const g1 = gcd(a.numerator, b.denominator), g2 = gcd(b.numerator, a.denominator);
    return fraction((a.numerator / g1) * (b.numerator / g2), (a.denominator / g2) * (b.denominator / g1));
  }
  function add(a: Rational, b: Rational): Rational {
    const g = gcd(a.denominator, b.denominator);
    return fraction(a.numerator * (b.denominator / g) + b.numerator * (a.denominator / g),
      a.denominator * (b.denominator / g));
  }
  function integerPower(a: Rational, exponent: bigint): Rational {
    step();
    const count = abs(exponent);
    if (count > BigInt(limits.maxAbsExponent)
      || count * BigInt(Math.max(bits(a.numerator), bits(a.denominator))) > BigInt(limits.maxRationalBits)) {
      fail('operation-budget', 'Степінь перевищує бюджет точного показника.');
    }
    const n = a.numerator ** count, d = a.denominator ** count;
    return exponent < 0n ? fraction(d, n) : fraction(n, d);
  }
  function integerRoot(value: bigint, degree: number): bigint | undefined {
    step();
    if (value < 0n) {
      if (degree % 2 === 0) return undefined;
      const root = integerRoot(-value, degree);
      return root === undefined ? undefined : -root;
    }
    if (value < 2n || degree === 1) return value;
    if (degree > bits(value)) return undefined;
    let low = 0n, high = 1n << BigInt(Math.ceil(bits(value) / degree));
    while (low + 1n < high) {
      step();
      const middle = (low + high) / 2n;
      // Candidate powers are bounded by value's bits plus at most degree bits.
      if (middle ** BigInt(degree) <= value) low = middle;
      else high = middle;
    }
    return low ** BigInt(degree) === value ? low : undefined;
  }
  function root(value: Rational, degree: bigint): Rational | undefined {
    if (degree === 0n) return undefined;
    if (abs(degree) > BigInt(limits.maxAbsExponent)) return undefined;
    const n = integerRoot(value.numerator, Number(abs(degree)));
    const d = integerRoot(value.denominator, Number(abs(degree)));
    if (n === undefined || d === undefined) return undefined;
    return degree < 0n ? fraction(d, n) : fraction(n, d);
  }
  function unfenced(node: RealAst): RealAst {
    while (Array.isArray(node) && node[0] === 'Delimiter') { step(); node = node[1]; }
    return node;
  }
  function same(a: RealAst, b: RealAst): boolean {
    step(); a = unfenced(a); b = unfenced(b);
    if (typeof a !== 'object' || typeof b !== 'object') return a === b;
    if (!Array.isArray(a) || !Array.isArray(b)) {
      return !Array.isArray(a) && !Array.isArray(b) && (a as { num: string }).num === (b as { num: string }).num;
    }
    return a.length === b.length && a.every((node, index) => index === 0 ? node === b[0] : same(node, b[index]));
  }
  function walk(node: RealAst, scope: ReadonlyMap<string, number>): Rational | undefined {
    step();
    if (typeof node === 'number') return decimal(String(node));
    if (typeof node === 'string') return Object.hasOwn(REAL_CONSTANTS, node) ? undefined : decimal(String(scope.get(node)!));
    if (!Array.isArray(node)) return decimal((node as { num: string }).num);
    const [operator, ...args] = node;
    // Numeric traversal already checked all arguments; provenance is the body.
    if (operator === 'WithArguments') return walk(args[args.length - 1], scope);
    // Preserve authored exact provenance; never infer a rational from a rounded
    // sigmoid (e.g. sigmoid(1000) numerically equals 1). ReLU is exact max.
    if (operator === 'sigmoid') return undefined;
    if (operator === 'identity') return walk(args[0], scope);
    if (operator === 'relu') {
      const value = walk(args[0], scope);
      return value && (value.numerator < 0n ? fraction(0n, 1n) : value);
    }
    // The numeric walk already checked both original operands and divisors.
    if ((operator === 'Subtract' || operator === 'Divide') && same(args[0], args[1])) {
      return fraction(operator === 'Subtract' ? 0n : 1n, 1n);
    }
    const values = args.map(arg => walk(arg, scope));
    if (operator === 'Multiply' && values.some(value => value?.numerator === 0n)) return fraction(0n, 1n);
    if (operator === 'Power') {
      const [a, b] = values;
      if (b?.numerator === 0n || (a?.numerator === 1n && a.denominator === 1n)) return fraction(1n, 1n);
      if (a?.numerator === -1n && a.denominator === 1n && b && b.denominator % 2n !== 0n) {
        return fraction(b.numerator % 2n === 0n ? 1n : -1n, 1n);
      }
      const base = unfenced(args[0]);
      if (!a && b?.denominator === 1n && Array.isArray(base) && ['Sqrt', 'Root'].includes(base[0])) {
        const degree = base[0] === 'Sqrt' ? fraction(2n, 1n) : walk(base[2], scope);
        if (degree?.denominator === 1n && degree.numerator !== 0n && b.numerator % degree.numerator === 0n) {
          const radicand = walk(base[1], scope);
          if (radicand) return integerPower(radicand, b.numerator / degree.numerator);
        }
      }
    }
    if (values.some(value => value === undefined)) return undefined;
    const exact = values as Rational[];
    const [a, b] = exact;
    switch (operator) {
      case 'Delimiter': return a;
      case 'Negate': return fraction(-a.numerator, a.denominator);
      case 'Add': return exact.reduce(add);
      case 'ProgressionTerm':return add(a,multiply(b,exact[2]));
      case 'Subtract': return add(a, { numerator: -b.numerator, denominator: b.denominator });
      case 'Multiply': return exact.reduce(multiply);
      case 'Divide': return multiply(a, fraction(b.denominator, b.numerator));
      case 'Sqrt': return root(a, 2n);
      case 'Root': return b.denominator === 1n ? root(a, b.numerator) : undefined;
      case 'Power': {
        if (b.denominator === 1n) return integerPower(a, b.numerator);
        const r = root(a, b.denominator);
        return r === undefined ? undefined : integerPower(r, b.numerator);
      }
    }
  }
  /** Round a proved, bounded p/q once to binary64, including subnormals.
   * Converting each BigInt separately can produce Infinity/Infinity. Instead
   * divide in units of one Float64 ulp, then use the exact remainder for ties.
   * The runtime checks the exact exponent limit before calling this method.
   */
  function toFloat64(value: Rational): number {
    step();
    const n = abs(value.numerator), d = value.denominator;
    if (n === 0n) return 0;
    let exponent = bits(n) - bits(d);
    if (exponent >= 0 ? n < (d << BigInt(exponent)) : (n << BigInt(-exponent)) < d) exponent--;
    const unit = Math.max(exponent - 52, -1074);
    const dividend = unit < 0 ? n << BigInt(-unit) : n;
    const divisor = unit > 0 ? d << BigInt(unit) : d;
    let significand = dividend / divisor;
    const remainder = dividend % divisor;
    if (2n * remainder > divisor || (2n * remainder === divisor && significand % 2n !== 0n)) significand++;
    checkTime(deadline);
    return (value.numerator < 0n ? -Number(significand) : Number(significand)) * 2 ** unit;
  }
  return { get: walk, toFloat64 };
}
