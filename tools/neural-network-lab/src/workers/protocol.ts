import type { CalculatorDocument, CalculatorResult, CalculatorRow, CalculatorDiagnostic } from '../calculator/dependencies.ts';
import { DOCUMENT_LIMITS } from '../calculator/limits.ts';
import type { DocumentBudget } from '../calculator/limits.ts';
import { REAL_LIMITS, REAL_OPERATORS } from '../math/contract.ts';
import { ACTIVATIONS, isActivationName } from '../math/activations.ts';

// У E2.5 усі чотири версії перевіряються консервативно; часткових кешів немає.
export type DocumentVersions = Readonly<{
  documentEpoch: number;
  mathRevision: number;
  inputRevision: number;
  viewportRevision: number;
}>;

export type ComputationMetadata = DocumentVersions & Readonly<{ requestId: string }>;

// Перевірка зв'язку E1.1 не є обчисленням документа.
export type ReadinessRequest = { type: 'ping'; token: string };
export type ReadinessResponse = { type: 'pong'; token: string };

export function isReadinessResponse(value: unknown, token: string): value is ReadinessResponse {
  return typeof value === 'object' && value !== null
    && 'type' in value && value.type === 'pong'
    && 'token' in value && value.token === token;
}

export const COMPUTE_PROTOCOL_VERSION = 1;
export const WIRE_LIMITS = Object.freeze({ maxNodes: 400_000, maxStringUnits: 2_000_000, maxDepth: 160 });
export interface ComputeSnapshot { readonly rows: readonly CalculatorRow[]; readonly budget?: DocumentBudget }
export type ComputeInit = Readonly<{ type: 'init'; protocol: 1; sessionId: string }>;
export type ComputeRequest = ComputationMetadata & Readonly<{
  type: 'evaluate'; sessionId: string; snapshot: ComputeSnapshot;
}>;
export type ComputeInput = ComputeInit | ComputeRequest;
export type ComputeResponse = Readonly<{ type: 'ready'; protocol: 1; sessionId: string }>
  | (ComputationMetadata & Readonly<{
    type: 'result'; sessionId: string; result: CalculatorResult<CalculatorDocument>;
  }>)
  | Readonly<{ type: 'fault'; sessionId: string; code: 'protocol-error' }>
  | (ComputationMetadata & Readonly<{ type: 'fault'; sessionId: string; code: 'runtime-error' }>);

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const token = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 128;
const text = (value: unknown): value is string => typeof value === 'string';
const counter = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(text);
const keys = (value: Record<string, unknown>, required: string[], optional: string[] = []) =>
  required.every(key => Object.hasOwn(value, key)) && Object.keys(value).every(key => required.includes(key) || optional.includes(key));

/** Bounded plain cloneable data, without cycles, accessors, sparse arrays or prototypes.
 * Run before structural guards, also for public API calls (not only browser clones).
 */
export function isWireData(value: unknown): boolean {
  try { return checkWireData(value); }
  catch { return false; } // Public callers can supply revoked/throwing proxies; browser clones cannot.
}
function checkWireData(value: unknown): boolean {
  const stack: { value: unknown; depth: number; exit?: boolean }[] = [{ value, depth: 0 }];
  const seen = new Set<object>();
  let nodes = 0, units = 0;
  while (stack.length) {
    const item = stack.pop()!;
    if (item.exit) { seen.delete(item.value as object); continue; }
    if (++nodes > WIRE_LIMITS.maxNodes || item.depth > WIRE_LIMITS.maxDepth) return false;
    if (typeof item.value === 'string') {
      units += item.value.length;
      if (units > WIRE_LIMITS.maxStringUnits) return false;
    } else if (typeof item.value === 'number') {
      if (!Number.isFinite(item.value)) return false;
    } else if (typeof item.value === 'object' && item.value !== null) {
      if (seen.has(item.value)) return false;
      seen.add(item.value);
      stack.push({ ...item, exit: true });
      const array = Array.isArray(item.value);
      const prototype: unknown = Object.getPrototypeOf(item.value);
      if (prototype !== (array ? Array.prototype : Object.prototype) && !(prototype === null && !array)) return false;
      const names = Reflect.ownKeys(item.value);
      if (names.length > WIRE_LIMITS.maxNodes) return false;
      if (array && names.length !== (item.value as unknown[]).length + 1) return false;
      for (const name of names) {
        if (typeof name !== 'string') return false;
        if (array && name === 'length') continue;
        if (array && !/^(0|[1-9]\d*)$/.test(name)) return false;
        const descriptor = Object.getOwnPropertyDescriptor(item.value, name)!;
        if (!('value' in descriptor) || !descriptor.enumerable) return false;
        units += name.length;
        if (units > WIRE_LIMITS.maxStringUnits) return false;
        stack.push({ value: descriptor.value, depth: item.depth + 1 });
      }
    } else if (item.value !== null && item.value !== undefined && typeof item.value !== 'boolean') return false;
  }
  return true;
}

export function isDocumentVersions(value: unknown): value is DocumentVersions {
  return record(value) && ['documentEpoch', 'mathRevision', 'inputRevision', 'viewportRevision'].every(key => counter(value[key]));
}
export function isComputationMetadata(value: unknown): value is ComputationMetadata {
  return isDocumentVersions(value) && 'requestId' in value && token(value.requestId);
}
export function sameComputation(left: ComputationMetadata, right: ComputationMetadata): boolean {
  return left.requestId === right.requestId && left.documentEpoch === right.documentEpoch
    && left.mathRevision === right.mathRevision && left.inputRevision === right.inputRevision
    && left.viewportRevision === right.viewportRevision;
}
const metadataKeys = ['documentEpoch', 'mathRevision', 'inputRevision', 'viewportRevision', 'requestId'];

export function isComputeSnapshot(value: unknown): value is ComputeSnapshot {
  if (!isWireData(value) || !record(value) || !keys(value, ['rows'], ['budget'])
    || !Array.isArray(value.rows) || value.rows.length > DOCUMENT_LIMITS.maxRows) return false;
  let length = 0;
  for (const row of value.rows) {
    if (!record(row) || !keys(row, ['id', 'source']) || !token(row.id) || !text(row.source)) return false;
    length += row.source.length;
  }
  if (length > DOCUMENT_LIMITS.maxTotalSourceLength) return false;
  if (value.budget !== undefined) {
    if (!record(value.budget)) return false;
    const limits: Record<string, number> = { ...REAL_LIMITS, ...DOCUMENT_LIMITS };
    if (!Object.entries(value.budget).every(([key, limit]) => Object.hasOwn(limits, key)
      && counter(limit) && limit > 0 && limit <= limits[key])) return false;
  }
  return true;
}

export function isComputeInput(value: unknown): value is ComputeInput {
  if (!isWireData(value) || !record(value) || !token(value.sessionId)) return false;
  if (value.type === 'init') return keys(value, ['type', 'protocol', 'sessionId']) && value.protocol === COMPUTE_PROTOCOL_VERSION;
  return value.type === 'evaluate' && keys(value, ['type', 'sessionId', 'snapshot', ...metadataKeys])
    && isComputeSnapshot(value.snapshot) && isComputationMetadata(value);
}

const diagnosticCodes = new Set([
  'invalid-input', 'invalid-budget', 'syntax-error', 'unsupported-command', 'unsupported-node', 'invalid-type',
  'invalid-arity', 'invalid-symbol', 'unknown-symbol', 'symbol-alias-conflict', 'domain-error', 'nonfinite-number',
  'nonfinite-result', 'source-budget', 'syntax-budget', 'node-budget', 'depth-budget', 'operation-budget',
  'time-budget', 'engine-error', 'duplicate-row-id', 'invalid-definition', 'duplicate-definition',
  'symbol-kind-conflict', 'ambiguous-call-or-product', 'function-requires-call', 'cyclic-dependency',
  'dependency-error', 'document-budget',
]);
function diagnostic(value: unknown): value is CalculatorDiagnostic {
  return record(value) && keys(value, ['code', 'message'], ['path', 'symbol', 'operator', 'reason', 'rowIds', 'causes'])
    && text(value.code) && diagnosticCodes.has(value.code) && text(value.message)
    && ['symbol', 'operator', 'reason'].every(key => value[key] === undefined || text(value[key]))
    && (value.rowIds === undefined || strings(value.rowIds))
    && (value.path === undefined || (Array.isArray(value.path) && value.path.every(counter)))
    && (value.causes === undefined || (Array.isArray(value.causes) && value.causes.every(cause =>
      record(cause) && keys(cause, ['rowId', 'code']) && token(cause.rowId) && text(cause.code) && diagnosticCodes.has(cause.code))));
}
function ast(value: unknown): boolean {
  if (text(value) || typeof value === 'number') return true;
  if (record(value)) return keys(value, ['num']) && text(value.num);
  if (!Array.isArray(value) || !value.length) return false;
  if (value[0] === 'Call') return value.length >= 2 && token(value[1]) && value.slice(2).every(ast);
  if (isActivationName(value[0])) return value.length === ACTIVATIONS[value[0]].arity + 1 && value.slice(1).every(ast);
  return text(value[0]) && (value[0] === 'Delimiter' || Object.hasOwn(REAL_OPERATORS, value[0])) && value.slice(1).every(ast);
}
function calculatorValue(value: unknown): boolean {
  return record(value) && (value.kind === 'scalar'
    ? keys(value, ['kind', 'value']) && typeof value.value === 'number' && Number.isFinite(value.value)
    : value.kind === 'function' && keys(value, ['kind', 'symbol', 'parameters']) && token(value.symbol) && strings(value.parameters));
}
function result(value: unknown, valid: (value: unknown) => boolean): boolean {
  return record(value) && (value.ok === true ? keys(value, ['ok', 'value']) && valid(value.value)
    : value.ok === false && keys(value, ['ok', 'diagnostic']) && diagnostic(value.diagnostic));
}
function calculatorDocument(value: unknown): boolean {
  return record(value) && keys(value, ['rows', 'symbols']) && Array.isArray(value.rows)
    && value.rows.length <= DOCUMENT_LIMITS.maxRows && value.rows.every(row =>
      record(row) && keys(row, ['id', 'source', 'kind', 'parameters', 'dependencies', 'result'], ['symbol', 'ast'])
      && token(row.id) && text(row.source) && ['expression', 'variable', 'function', 'invalid'].includes(row.kind as string)
      && strings(row.parameters) && strings(row.dependencies) && result(row.result, calculatorValue)
      && (row.symbol === undefined || token(row.symbol)) && (row.ast === undefined || ast(row.ast)))
    && Array.isArray(value.symbols) && value.symbols.length <= DOCUMENT_LIMITS.maxRows && value.symbols.every(symbol =>
      record(symbol) && keys(symbol, ['symbol', 'kind', 'rowIds']) && token(symbol.symbol)
      && ['variable', 'function', 'conflict'].includes(symbol.kind as string) && strings(symbol.rowIds));
}

export function isComputeResponse(value: unknown): value is ComputeResponse {
  if (!isWireData(value) || !record(value) || !token(value.sessionId)) return false;
  if (value.type === 'ready') return keys(value, ['type', 'protocol', 'sessionId']) && value.protocol === COMPUTE_PROTOCOL_VERSION;
  if (value.type === 'fault') return value.code === 'protocol-error'
    ? keys(value, ['type', 'sessionId', 'code'])
    : value.code === 'runtime-error' && keys(value, ['type', 'sessionId', 'code', ...metadataKeys]) && isComputationMetadata(value);
  return value.type === 'result' && keys(value, ['type', 'sessionId', 'result', ...metadataKeys])
    && result(value.result, calculatorDocument) && isComputationMetadata(value);
}

/** structuredClone removes freeze; restore immutable atomic publications on the main thread. */
export function freezeWire<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freezeWire(child);
    Object.freeze(value);
  }
  return value;
}
