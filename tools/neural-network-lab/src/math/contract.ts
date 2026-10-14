export type DiagnosticCode =
  | 'invalid-input' | 'invalid-budget' | 'syntax-error' | 'unsupported-command'
  | 'unsupported-node' | 'invalid-type' | 'invalid-arity' | 'invalid-symbol'
  | 'unknown-symbol' | 'domain-error' | 'nonfinite-number' | 'nonfinite-result'
  | 'source-budget' | 'syntax-budget' | 'node-budget' | 'depth-budget'
  | 'operation-budget' | 'time-budget' | 'engine-error';

export interface Diagnostic {
  readonly code: DiagnosticCode;
  readonly message: string;
  readonly path?: readonly number[];
  readonly symbol?: string;
  readonly operator?: string;
  readonly reason?: string;
}
export type Result<T> = { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly diagnostic: Diagnostic };

export const REAL_OPERATORS = Object.freeze({
  Add: [2, 10_000], Subtract: [2, 2], Multiply: [2, 10_000], Divide: [2, 2],
  Negate: [1, 1], Power: [2, 2], Sqrt: [1, 1], Root: [2, 2],
} as const);
export type RealOperator = keyof typeof REAL_OPERATORS;
export type RealAst = number | string | readonly [RealOperator | 'Delimiter', ...RealAst[]];

/** Plain immutable data: can cross a Worker boundary with structuredClone. */
export interface RealExpression {
  readonly source: string;
  readonly rawAst: RealAst;
  readonly symbols: readonly string[];
}
export interface Limits {
  readonly maxSourceLength: number;
  readonly maxSyntaxTokens: number;
  readonly maxNodes: number;
  readonly maxDepth: number;
  readonly maxOperations: number;
  readonly maxAbsExponent: number;
  readonly maxTimeMs: number;
}
/** Callers may only lower these safeguards; these are not performance guarantees. */
export const REAL_LIMITS: Limits = Object.freeze({
  maxSourceLength: 20_000, maxSyntaxTokens: 10_000, maxNodes: 10_000,
  maxDepth: 128, maxOperations: 10_000, maxAbsExponent: 1024, maxTimeMs: 1000,
});

export class MathFailure extends Error {
  readonly diagnostic: Diagnostic;
  constructor(code: DiagnosticCode, message: string, detail: Omit<Diagnostic, 'code' | 'message'> = {}) {
    super(message);
    this.diagnostic = { code, message, ...detail };
  }
}
export function fail(code: DiagnosticCode, message: string, detail?: Omit<Diagnostic, 'code' | 'message'>): never {
  throw new MathFailure(code, message, detail);
}
export function guarded<T>(action: () => T): Result<T> {
  try { return { ok: true, value: action() }; }
  catch (error) {
    if (error instanceof MathFailure) return { ok: false, diagnostic: error.diagnostic };
    // The pinned CE exposes cancellation causes. Do not expose its objects/stacks to callers.
    const cause = error instanceof Error ? error.cause : undefined;
    if (cause === 'timeout') return { ok: false, diagnostic: { code: 'time-budget', message: 'Перевищено час обчислення.' } };
    if (cause === 'iteration-limit-exceeded' || cause === 'recursion-depth-exceeded') {
      return { ok: false, diagnostic: { code: 'operation-budget', message: 'Перевищено бюджет рушія.' } };
    }
    if (error instanceof RangeError) return { ok: false, diagnostic: { code: 'depth-budget', message: 'Перевищено глибину розбору.' } };
    return { ok: false, diagnostic: { code: 'engine-error', message: 'Рушій не зміг обробити вираз.' } };
  }
}
export function resolveLimits(overrides: Partial<Limits> = {}): Limits {
  if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides)) fail('invalid-budget', 'Потрібний об’єкт лімітів.');
  const limits = { ...REAL_LIMITS };
  for (const key of Object.keys(overrides)) {
    if (!Object.hasOwn(REAL_LIMITS, key)) fail('invalid-budget', 'Невідомий ліміт.');
    const name = key as keyof Limits;
    const value = overrides[name];
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1 || value > REAL_LIMITS[name]) {
      fail('invalid-budget', 'Ліміт має бути додатним цілим числом у межах запобіжника.');
    }
    limits[name] = value;
  }
  return limits;
}
export function checkTime(deadline: number): void {
  if (performance.now() >= deadline) fail('time-budget', 'Перевищено час обчислення.');
}

export const GREEK_NAMES = Object.freeze([
  'alpha', 'beta', 'gamma', 'delta', 'epsilon', 'varepsilon', 'zeta', 'eta', 'theta',
  'vartheta', 'iota', 'kappa', 'lambda', 'mu', 'nu', 'xi', 'omicron', 'rho', 'varrho',
  'sigma', 'varsigma', 'tau', 'upsilon', 'phi', 'varphi', 'chi', 'psi', 'omega',
  'Gamma', 'Delta', 'Theta', 'Lambda', 'Xi', 'Sigma', 'Upsilon', 'Phi', 'Psi', 'Omega',
]);
const letters = /^(?:[A-Za-z\u0370-\u03ff]|[A-Za-z]+)(?:_[A-Za-z0-9\u0370-\u03ff]+)?$/u;
export function isScalarSymbol(symbol: string): boolean {
  if (symbol.length > 64 || !letters.test(symbol)) return false;
  const base = symbol.split('_')[0];
  return /^[A-Za-z\u0370-\u03ff]$/u.test(base) || GREEK_NAMES.includes(base);
}
export const REAL_CONSTANTS: Readonly<Record<string, number>> = Object.freeze({
  Pi: Math.PI, ExponentialE: Math.E, e: Math.E,
});
