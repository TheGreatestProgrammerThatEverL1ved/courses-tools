import {COLOR_OPERATORS} from './color-operators.ts';
import { COLLECTION_OPERATORS } from './collections-operators.ts';
import { GEOMETRY_OPERATORS } from './geometry-operators.ts';
import { CONDITION_OPERATORS } from './condition-operators.ts';
import { SCALAR_FUNCTIONS } from './catalog/registry.ts';
import {STATISTICAL_OPERATORS} from './analysis/statistical-operators.ts';
export { GREEK_NAMES } from './symbols.ts';
import type { ActivationName } from './activations.ts';
import type { AnalysisValue, Complex } from './analysis/values.ts';

export type DiagnosticCode =
  | 'invalid-input' | 'invalid-budget' | 'syntax-error' | 'unsupported-command'
  | 'unsupported-node' | 'invalid-type' | 'invalid-arity' | 'invalid-symbol'
  | 'unknown-symbol' | 'symbol-alias-conflict' | 'domain-error' | 'nonfinite-number' | 'nonfinite-result'
  | 'source-budget' | 'syntax-budget' | 'node-budget' | 'depth-budget'
  | 'operation-budget' | 'time-budget' | 'engine-error' | 'function-requires-call';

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
   ...COLOR_OPERATORS, ...SCALAR_FUNCTIONS, ...GEOMETRY_OPERATORS, ...COLLECTION_OPERATORS, ...CONDITION_OPERATORS, ...STATISTICAL_OPERATORS, ConditionValue:[1,1], Restrict:[2,2], Which:[2,1000],
  Add: [2, 10_000], Subtract: [2, 2], Multiply: [2, 10_000], Divide: [2, 2],
  Negate: [1, 1], Power: [2, 2], Sqrt: [1, 1], Root: [2, 2],
  ScopedWith:[3,3], Differentiate:[2,3], Integral:[4,4], SumOver:[4,4], ProductOver:[4,4],
  Recursive:[3,3], Recur:[1,1], FitModel:[5,8], FitParameter:[2,2],
  MeasurementValue:[1,1], MeasurementError:[1,1], MeasurementLiteral:[2,2],
  AnalysisFault:[2,2],
  Conjugate:[1,1], Re:[1,1], Im:[1,1], Argument:[1,1],
} as const);
export type RealOperator = keyof typeof REAL_OPERATORS;
export interface RealNumberLiteral { readonly num: string }
/** Atomic finite coordinates, independent of the visible viewport. */
export interface NumericPoint { readonly kind: 'point'; readonly coordinates: readonly [number, number] }
export interface NumericColor {readonly kind:'color';readonly rgb:readonly [number,number,number]}
export type ListElement=number|NumericPoint|NumericColor;
export type ListElementType='empty'|'scalar'|'point'|'color';
export interface ColumnSlots {readonly length:number;readonly positions:readonly number[];readonly errors?:readonly {readonly position:number;readonly diagnostic:Diagnostic}[]}
export interface NumericList {readonly slots?:ColumnSlots; readonly kind:'list'; readonly elementType:ListElementType; readonly values:readonly ListElement[]; readonly keys:readonly string[] }
export type RuntimeValue=number|NumericPoint|NumericPolygon|NumericList|NumericColor|AnalysisValue|Complex;
export interface NumericPolygon { readonly kind:'polygon'; readonly vertices:readonly (readonly [number,number])[]; readonly degenerate:boolean }
// WithArguments is an internal composition node: check every argument, then
// return the body. It has no source syntax and is never sent to CE.
export type RealAst = number | RealNumberLiteral | string | readonly [RealOperator | ActivationName | 'Delimiter' | 'WithArguments', ...RealAst[]];

/** Plain immutable data: can cross a Worker boundary with structuredClone. */
export interface RealExpression {
  readonly complexMode?: true;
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
  readonly maxRationalBits: number;
  readonly maxRationalSteps: number;
}
/** Callers may only lower these safeguards; these are not performance guarantees. */
export const REAL_LIMITS: Limits = Object.freeze({
  maxSourceLength: 20_000, maxSyntaxTokens: 10_000, maxNodes: 10_000,
  maxDepth: 128, maxOperations: 10_000, maxAbsExponent: 1024, maxTimeMs: 1000,
  maxRationalBits: 4096, maxRationalSteps: 10_000,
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

export const REAL_CONSTANTS: Readonly<Record<string, number>> = Object.freeze({
  Pi: Math.PI, ExponentialE: Math.E, e: Math.E,
});
