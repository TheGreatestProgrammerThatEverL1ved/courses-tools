/** Internal exact arithmetic for the fixed-size viewport formula. Each finite
 * binary64 input is a rational; no intermediate Number overflow/underflow.
 * This is not a source evaluator or an arbitrary-precision public API. */
export type Rational = Readonly<{ n: bigint; d: bigint }>;
const absInt = (n: bigint) => n < 0n ? -n : n;
function rational(n: bigint, d = 1n): Rational {
  if (d === 0n) throw new RangeError('Нульовий знаменник viewport.');
  if (d < 0n) { n = -n; d = -d; }
  let a = absInt(n), b = d;
  while (b) { const r = a % b; a = b; b = r; }
  return { n: n / a, d: d / a };
}
export function exact(value: number): Rational {
  if (!Number.isFinite(value)) throw new RangeError('Нескінченне число viewport.');
  const data = new DataView(new ArrayBuffer(8));
  data.setFloat64(0, value);
  const bits = data.getBigUint64(0), exponent = Number((bits >> 52n) & 2047n);
  const mantissa = (bits & ((1n << 52n) - 1n)) + (exponent ? 1n << 52n : 0n);
  const power = exponent ? exponent - 1075 : -1074;
  const signed = bits >> 63n ? -mantissa : mantissa;
  return power >= 0 ? rational(signed << BigInt(power)) : rational(signed, 1n << BigInt(-power));
}
export const add = (a: Rational, b: Rational) => rational(a.n * b.d + b.n * a.d, a.d * b.d);
export const sub = (a: Rational, b: Rational) => rational(a.n * b.d - b.n * a.d, a.d * b.d);
export const mul = (a: Rational, b: Rational) => rational(a.n * b.n, a.d * b.d);
export const div = (a: Rational, b: Rational) => rational(a.n * b.d, a.d * b.n);
export const abs = (a: Rational): Rational => ({ n: absInt(a.n), d: a.d });
export const compare = (a: Rational, b: Rational) => {
  const difference = a.n * b.d - b.n * a.d;
  return difference < 0n ? -1 : difference > 0n ? 1 : 0;
};

/** One binary64 rounding, nearest/ties-to-even, including gradual underflow.
 * Quotient/remainder decide the rounding before conversion to Number. */
export function rounded(value: Rational): number {
  const n = absInt(value.n), d = value.d;
  if (n === 0n) return 0;
  let exponent = n.toString(2).length - d.toString(2).length;
  if (exponent >= 0 ? n < (d << BigInt(exponent)) : (n << BigInt(-exponent)) < d) exponent--;
  const unitExponent = Math.max(-1074, exponent - 52);
  const numerator = unitExponent < 0 ? n << BigInt(-unitExponent) : n;
  const denominator = unitExponent > 0 ? d << BigInt(unitExponent) : d;
  let quotient = numerator / denominator;
  const twiceRemainder = 2n * (numerator % denominator);
  if (twiceRemainder > denominator || (twiceRemainder === denominator && quotient % 2n)) quotient++;
  const result = Number(quotient) * 2 ** unitExponent;
  return value.n < 0n ? -result : result;
}
