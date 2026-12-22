/** A label, never a replacement for the original Float64 or its exact text. */
export function compactNumber(value: number, digits = 8, keepSafeIntegers = true): string {
  const exact = String(value);
  if (!Number.isFinite(value) || (keepSafeIntegers && Number.isSafeInteger(value)) || exact.length <= digits) return exact;
  const rounded = Number(value.toPrecision(digits));
  return Number.isFinite(rounded) && rounded !== 0 ? String(rounded) : exact;
}
