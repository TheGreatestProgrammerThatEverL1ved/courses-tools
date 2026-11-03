import { createEngineAdapter, symbolsIn, validateRealAst } from '../math/engine-adapter.ts';
import { createRealRuntime } from '../math/runtime.ts';
import { checkTime, guarded, MathFailure, REAL_CONSTANTS, REAL_OPERATORS, resolveLimits } from '../math/contract.ts';
import type { Diagnostic, DiagnosticCode, Limits, NumericPoint, RealAst, RealExpression, RealNumberLiteral, RealOperator, Result } from '../math/contract.ts';
import { normalizeSymbol } from '../math/symbols.ts';
import { prepareRealSource } from './syntax/real-source.ts';
import { DOCUMENT_LIMITS } from './limits.ts';
import type { DocumentBudget } from './limits.ts';
import { ACTIVATIONS, isActivationName } from '../math/activations.ts';
import type { ActivationName } from '../math/activations.ts';
export { DOCUMENT_LIMITS } from './limits.ts';
export type { DocumentLimits, DocumentBudget } from './limits.ts';

export interface CalculatorRow { readonly id: string; readonly source: string }
export type CalculatorAst = number | string | RealNumberLiteral
  | readonly [RealOperator | ActivationName | 'Delimiter', ...CalculatorAst[]]
  | readonly ['Point', CalculatorAst, CalculatorAst]
  | readonly ['Call', string, ...CalculatorAst[]];
export type CalculatorDiagnosticCode = DiagnosticCode | 'duplicate-row-id' | 'invalid-definition'
  | 'duplicate-definition' | 'symbol-kind-conflict' | 'ambiguous-call-or-product'
  | 'function-requires-call' | 'cyclic-dependency' | 'dependency-error' | 'document-budget';
export interface CalculatorDiagnostic extends Omit<Diagnostic, 'code'> {
  readonly code: CalculatorDiagnosticCode;
  readonly rowIds?: readonly string[];
  readonly causes?: readonly { readonly rowId: string; readonly code: CalculatorDiagnosticCode }[];
}
export type CalculatorResult<T> = { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly diagnostic: CalculatorDiagnostic };
export type CalculatorValue = { readonly kind: 'scalar'; readonly value: number }
  | NumericPoint
  | { readonly kind: 'function'; readonly symbol: string; readonly parameters: readonly string[] };
export interface EvaluatedRow extends CalculatorRow {
  readonly kind: 'expression' | 'variable' | 'function' | 'curve' | 'point' | 'invalid';
  readonly symbol?: string;
  readonly parameters: readonly string[];
  readonly dependencies: readonly string[];
  readonly ast?: CalculatorAst;
  readonly result: CalculatorResult<CalculatorValue>;
}
export interface CalculatorDocument {
  readonly rows: readonly EvaluatedRow[];
  readonly symbols: readonly { readonly symbol: string; readonly kind: 'variable' | 'function' | 'conflict'; readonly rowIds: readonly string[] }[];
}
/** Derived snapshot for point evaluation; authoritative sources stay intact.
 * No engine objects, bindings, callbacks or mutable caches cross this boundary.
 */
export interface PreparedExplicitCurve extends CalculatorRow, RealExpression {
  readonly kind: 'explicit-curve';
  readonly parameter: 'x';
  readonly dependencies: readonly string[];
  readonly definitions: readonly CalculatorRow[];
  readonly limits: Limits;
}
export type PreparedPlot = PreparedExplicitCurve | (CalculatorRow & NumericPoint & { readonly dependencies: readonly string[] });
class CalculatorFailure extends Error {
  readonly diagnostic: CalculatorDiagnostic;
  constructor(diagnostic: CalculatorDiagnostic) { super(diagnostic.message); this.diagnostic = diagnostic; }
}
function reject(code: CalculatorDiagnosticCode, message: string, detail: Omit<CalculatorDiagnostic, 'code' | 'message'> = {}): never {
  throw new CalculatorFailure({ code, message, ...detail });
}
function attempt<T>(action: () => T): CalculatorResult<T> {
  try { return { ok: true, value: action() }; }
  catch (error) {
    if (error instanceof CalculatorFailure || error instanceof MathFailure) return { ok: false, diagnostic: error.diagnostic };
    return guarded(() => { throw error; });
  }
}
function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new CalculatorFailure(result.diagnostic);
  return result.value;
}
const sorted = (values: Iterable<string>) => [...new Set(values)].sort();
const constants = new Set([...Object.keys(REAL_CONSTANTS), 'ImaginaryUnit']);
const reserved = new Set([...constants, 'x', 'y']);
function definitionSymbol(raw: unknown): string {
  if (isActivationName(raw)) reject('invalid-definition', 'Вбудовану функцію не можна перевизначати.', { symbol: raw });
  const symbol = typeof raw === 'string' ? normalizeSymbol(raw) : undefined;
  if (!symbol || reserved.has(symbol)) reject('invalid-definition', 'Недопустимий символ визначення.', { symbol: typeof raw === 'string' ? raw : undefined });
  return symbol;
}
function freeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}
interface WorkingRow {
  input: CalculatorRow;
  explicit: boolean;
  kind: EvaluatedRow['kind'];
  symbol?: string;
  parameters: string[];
  body: string;
  ast?: CalculatorAst;
  dependencies: Set<string>;
  diagnostic?: CalculatorDiagnostic;
  headerError?: CalculatorDiagnostic;
  remainingTimeMs: number;
  result?: CalculatorResult<CalculatorValue>;
}
interface Definition { symbol: string; kind: 'variable' | 'function' | 'conflict'; rows: WorkingRow[] }

/** evaluate/prepareExplicitCurve rebuild from authoritative sources. Point
 * evaluation consumes that immutable snapshot. No retained document, numeric
 * bindings, CE definitions, executable closures, or stale-value cache.
 */
export function createCalculatorRuntime() {
  const parser = createEngineAdapter();
  const runtime = createRealRuntime();

  function resolve(input: readonly CalculatorRow[], budget: DocumentBudget, preparing?: 'curve' | 'plot'): CalculatorResult<{
    document: CalculatorDocument; curve?: CalculatorResult<PreparedPlot>;
  }> {
    return attempt(() => {
      if (!budget || typeof budget !== 'object' || Array.isArray(budget)) reject('invalid-budget', 'Потрібний об’єкт лімітів.');
      const documentLimits = { ...DOCUMENT_LIMITS };
      const realOverrides: Partial<Record<keyof Limits, number>> = Object.create(null);
      for (const key of Object.keys(budget)) {
        const descriptor = Object.getOwnPropertyDescriptor(budget, key)!;
        if (!('value' in descriptor)) reject('invalid-budget', 'Accessors у лімітах не підтримуються.');
        const value: unknown = descriptor.value;
        if (Object.hasOwn(documentLimits, key)) {
          const name = key as keyof typeof DOCUMENT_LIMITS;
          if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1 || value > DOCUMENT_LIMITS[name]) {
            reject('invalid-budget', 'Ліміт документа поза межами запобіжника.');
          }
          documentLimits[name] = value;
        } else realOverrides[key as keyof Limits] = value as number;
      }
      const limits = resolveLimits(realOverrides);
      const documentDeadline = performance.now() + documentLimits.maxDocumentTimeMs;
      const checkDocument = () => {
        if (performance.now() >= documentDeadline) reject('document-budget', 'Перевищено час обробки документа.');
      };
      if (!Array.isArray(input)) reject('invalid-input', 'Потрібний набір рядків.');
      if (input.length > documentLimits.maxRows) reject('document-budget', 'Перевищено кількість рядків.');
      const rows: WorkingRow[] = [];
      const byId = new Map<string, WorkingRow>();
      let totalSource = 0;
      for (let index = 0; index < input.length; index++) {
        checkDocument();
        const element = Object.getOwnPropertyDescriptor(input, String(index));
        const item: unknown = element && 'value' in element ? element.value : undefined;
        if (!item || typeof item !== 'object' || Array.isArray(item)) reject('invalid-input', 'Некоректний рядок документа.');
        const id = Object.getOwnPropertyDescriptor(item, 'id');
        const source = Object.getOwnPropertyDescriptor(item, 'source');
        if (!id || !source || !('value' in id) || !('value' in source)
          || typeof id.value !== 'string' || !id.value || id.value.length > 128 || typeof source.value !== 'string') {
          reject('invalid-input', 'Рядок потребує власних id і source без accessors.');
        }
        if (byId.has(id.value)) reject('duplicate-row-id', 'ID рядка має бути унікальним.', { rowIds: [id.value] });
        totalSource += source.value.length;
        if (totalSource > documentLimits.maxTotalSourceLength) reject('document-budget', 'Перевищено сумарну довжину source.');
        const row: WorkingRow = { input: { id: id.value, source: source.value }, explicit: !!preparing && index === 0,
          kind: 'expression', parameters: [],
          body: source.value, dependencies: new Set(), remainingTimeMs: limits.maxTimeMs };
        rows.push(row); byId.set(id.value, row);
      }
      function rowWork<T>(row: WorkingRow, action: (deadline: number) => T): CalculatorResult<T> {
        const start = performance.now();
        const deadline = start + row.remainingTimeMs;
        const result = attempt(() => {
          checkTime(deadline);
          const value = action(deadline);
          checkTime(deadline);
          return value;
        });
        // Charge only work on this row, not time waiting for the other rows in
        // the two passes. Parsing, expansion and evaluation share its budget.
        row.remainingTimeMs -= performance.now() - start;
        return result;
      }
      function remainingBudget(deadline: number): Limits {
        const remaining = Math.floor(deadline - performance.now());
        if (remaining < 1) reject('time-budget', 'Перевищено час обробки рядка.');
        return { ...limits, maxTimeMs: Math.min(limits.maxTimeMs, remaining) };
      }

      // Pass 1: collect definition heads even when their body is incomplete.
      // Parsing a head does not require a declaration of its symbol.
      const definitions = new Map<string, Definition>();
      for (const row of rows) {
        checkDocument();
        const header = rowWork(row, deadline => {
          if (row.input.source.length > limits.maxSourceLength) reject('source-budget', 'Рядок перевищує ліміт source.');
          const equal = row.input.source.indexOf('=');
          if (equal < 0) return;
          const head = unwrap(parser.parseRow(row.input.source.slice(0, equal), new Set(), remainingBudget(deadline))).rawAst;
          if (row.explicit) {
            if (head !== 'y') reject('unsupported-node', 'Потрібна явна крива y=E(x) або E(x).');
          } else if(head==='y'){row.kind='curve';
          } else if (typeof head === 'string') {
            row.symbol = definitionSymbol(head); row.kind = 'variable';
          } else if (Array.isArray(head)) {
            row.symbol = definitionSymbol(head[0]); row.kind = 'function';
          } else reject('invalid-definition', 'Ліва частина має бути символом або заголовком функції.');
          row.body = row.input.source.slice(equal + 1);
          if (!row.explicit&&row.kind!=='curve') {
            const previous = definitions.get(row.symbol!);
            if (previous) {
              previous.rows.push(row);
              if (previous.kind !== row.kind) previous.kind = 'conflict';
            } else definitions.set(row.symbol!, { symbol: row.symbol!, kind: row.kind as 'variable' | 'function', rows: [row] });
          }
          if (row.kind === 'function') {
            const parameters = (head as unknown[]).slice(1);
            if (parameters.length > documentLimits.maxParameters) reject('operation-budget', 'Забагато параметрів функції.');
            row.parameters = parameters.map(parameter => {
              const name = typeof parameter === 'string' ? normalizeSymbol(parameter) : undefined;
              if (!name || constants.has(name) || isActivationName(parameter)) reject('invalid-definition', 'Параметр має бути дозволеним локальним символом.');
              return name;
            });
            if (new Set(row.parameters).size !== row.parameters.length) reject('invalid-definition', 'Локальні параметри мають бути різними.');
          }
          if (row.body.includes('=')) reject('unsupported-node', 'Підтримується лише одне визначення на рядок.');
        });
        if (!header.ok) { row.diagnostic = row.headerError = header.diagnostic; if (!row.symbol) row.kind = 'invalid'; }
        else {
          // Keep the original whole-row lexical budget despite splitting the
          // definition head and body. A bad body still leaves its kind known.
          const lexical = rowWork(row, deadline => prepareRealSource(row.input.source, limits, deadline));
          if (!lexical.ok) row.diagnostic = lexical.diagnostic;
        }
      }
      for (const definition of definitions.values()) {
        if (definition.rows.length < 2) continue;
        const code = definition.kind === 'conflict' ? 'symbol-kind-conflict' : 'duplicate-definition';
        for (const row of definition.rows) row.diagnostic = { code,
          message: code === 'symbol-kind-conflict' ? 'Символ визначено як scalar і функцію.' : 'Символ визначено кілька разів.',
          symbol: definition.symbol, rowIds: sorted(definition.rows.map(item => item.input.id)) };
      }

      // Pass 2: reparse under the complete kind table and lexical parameters.
      // Scalar application retains CE's multiplication precedence; unknown
      // heads retain call syntax and get the profile's ambiguity diagnostic.
      let totalNodes = 0;
      let totalDependencies = 0;
      for (const row of rows) {
        checkDocument();
        if (row.diagnostic) continue;
        const parsed = rowWork(row, deadline => {
          const locals = new Set(row.parameters);
          if (row.explicit||row.kind==='curve') locals.add('x');
          const scalars = new Set([...constants, ...locals]);
          for (const definition of definitions.values()) if (definition.kind === 'variable') scalars.add(definition.symbol);
          const raw = unwrap(parser.parseRow(row.body, scalars, remainingBudget(deadline))).rawAst;
          // Only a top-level round tuple is a point. Ordinary Delimiter nodes
          // remain scalar grouping; tuples inside calls/arithmetic stay invalid.
          const point = Array.isArray(raw) && raw[0] === 'Delimiter' && Array.isArray(raw[1]) && raw[1][0] === 'Sequence';
          if (point && row.kind === 'expression' && row.body === row.input.source && preparing !== 'curve') {
            if (raw[1].length !== 3) reject('invalid-arity', 'Точка потребує рівно двох координат.');
            row.kind = 'point'; locals.delete('x');
          }
          let nodes = row.kind === 'function' ? row.parameters.length + 2 : row.kind === 'variable' ? 2 : 0;
          totalNodes += nodes;
          if (totalNodes > documentLimits.maxTotalNodes) reject('document-budget', 'Перевищено сумарний розмір AST.');
          function reference(symbol: string, application: boolean): Definition | undefined {
            if (locals.has(symbol) || constants.has(symbol)) return undefined;
            const definition = definitions.get(symbol);
            if (!definition) reject(application ? 'ambiguous-call-or-product' : 'unknown-symbol', application
              ? 'Визначте вид символу або запишіть явне множення s*E.' : 'Символ не визначено.', { symbol });
            for (const dependency of definition.rows) row.dependencies.add(dependency.input.id);
            return definition;
          }
          function walk(node: unknown, depth: number): CalculatorAst {
            checkTime(deadline); checkDocument();
            if (++nodes > limits.maxNodes) reject('node-budget', 'Перевищено розмір дерева рядка.');
            if (++totalNodes > documentLimits.maxTotalNodes) reject('document-budget', 'Перевищено сумарний розмір AST.');
            if (depth > limits.maxDepth) reject('depth-budget', 'Перевищено глибину AST рядка.');
            if (!Array.isArray(node)) {
              const leaf = validateRealAst(node, limits, deadline);
              if (typeof leaf === 'string') {
                if(!row.explicit&&leaf==='x'&&(row.kind==='expression'||row.kind==='curve')){row.kind='curve';locals.add('x');}
                const definition = reference(leaf, false);
                if (definition?.kind === 'function') reject('function-requires-call', 'Функцію потрібно викликати з аргументами.', { symbol: leaf });
              }
              return leaf as CalculatorAst;
            }
            const [original, ...args] = node;
            const operator = original === 'InvisibleOperator' ? 'Multiply' : original;
            if (depth === 0 && row.kind === 'point') {
              return ['Point', walk(args[0][1], depth + 1), walk(args[0][2], depth + 1)];
            }
            // A parenthesized tuple is a value-type error, not the scalar
            // Delimiter arity. Match the real runtime's argument type gate.
            if (operator === 'Delimiter' && Array.isArray(args[0]) && args[0][0] === 'Sequence') {
              reject('invalid-type', 'Потрібний дійсний scalar-аргумент.', { operator });
            }
            const arity = isActivationName(operator) ? [ACTIVATIONS[operator].arity, ACTIVATIONS[operator].arity]
              : operator === 'Delimiter' ? [1, 1] : Object.hasOwn(REAL_OPERATORS, operator)
              ? REAL_OPERATORS[operator as RealOperator] : undefined;
            if (arity) {
              if (args.length < arity[0] || args.length > arity[1]) reject('invalid-arity', 'Неправильна кількість аргументів.', { operator });
              return [operator, ...args.map(arg => walk(arg, depth + 1))] as CalculatorAst;
            }
            const symbol = typeof operator === 'string' ? normalizeSymbol(operator) : undefined;
            if (!symbol) reject('unsupported-node', 'Ця конструкція не підтримується E2.4.', { operator });
            const definition = reference(symbol, true);
            if (!definition || definition.kind === 'variable') {
              if (args.length !== 1) reject('invalid-arity', 'Scalar-множення потребує одного виразу в дужках.', { symbol });
              return ['Multiply', symbol, walk(args[0], depth + 1)];
            }
            if (definition.kind === 'function' && definition.rows.length === 1 && !definition.rows[0].headerError
              && args.length !== definition.rows[0].parameters.length) {
              reject('invalid-arity', 'Кількість аргументів не відповідає параметрам функції.', { symbol });
            }
            return ['Call', symbol, ...args.map(arg => walk(arg, depth + 1))];
          }
          const ast = walk(raw, 0);
          return ast;
        });
        totalDependencies += row.dependencies.size;
        if (totalDependencies > documentLimits.maxDependencies) reject('document-budget', 'Перевищено кількість залежностей.');
        if (parsed.ok) row.ast = parsed.value;
        else if (parsed.diagnostic.code === 'document-budget') throw new CalculatorFailure(parsed.diagnostic);
        else row.diagnostic = parsed.diagnostic;
      }

      // Iterative SCC analysis: distinguish actual cycle members from rows
      // which only depend on a cycle. Graph traversal never recurses in JS.
      const visited = new Set<string>();
      const order: string[] = [];
      for (const row of rows) {
        if (visited.has(row.input.id)) continue;
        const pending: [string, boolean][] = [[row.input.id, false]];
        while (pending.length) {
          checkDocument();
          const [id, finished] = pending.pop()!;
          if (finished) { order.push(id); continue; }
          if (visited.has(id)) continue;
          visited.add(id); pending.push([id, true]);
          for (const dependency of byId.get(id)!.dependencies) if (!visited.has(dependency)) pending.push([dependency, false]);
        }
      }
      const reverse = new Map(rows.map(row => [row.input.id, [] as string[]]));
      for (const row of rows) for (const dependency of row.dependencies) reverse.get(dependency)!.push(row.input.id);
      visited.clear();
      for (const id of [...order].reverse()) {
        if (visited.has(id)) continue;
        const component: string[] = [];
        const pending = [id];
        while (pending.length) {
          checkDocument();
          const current = pending.pop()!;
          if (visited.has(current)) continue;
          visited.add(current); component.push(current); pending.push(...reverse.get(current)!);
        }
        if (component.length > 1 || byId.get(id)!.dependencies.has(id)) {
          for (const member of component) {
            const row = byId.get(member)!;
            row.diagnostic ??= { code: 'cyclic-dependency', message: 'Циклічна залежність; рекурсія в E2.4 не підтримується.', rowIds: sorted(component) };
          }
        }
      }
      for (const row of rows) if (row.diagnostic) row.result = { ok: false, diagnostic: row.diagnostic };

      function expanded(row: WorkingRow, deadline: number): RealAst {
        let nodes = 0, calls = 0;
        function count(depth: number): void {
          checkTime(deadline); checkDocument();
          if (++nodes > Math.min(limits.maxNodes, documentLimits.maxExpansionNodes)) reject('node-budget', 'Розгортання перевищує ліміт AST.');
          if (depth > limits.maxDepth) reject('depth-budget', 'Перевищено глибину розгортання.');
        }
        function copy(node: RealAst, depth: number): RealAst {
          count(depth);
          if (!Array.isArray(node)) return node;
          const branch = node as readonly RealAst[];
          return [branch[0], ...branch.slice(1).map(arg => copy(arg, depth + 1))] as RealAst;
        }
        function expand(node: CalculatorAst, locals: ReadonlyMap<string, RealAst>, depth: number): RealAst {
          count(depth);
          if (typeof node === 'string') {
            if (locals.has(node)) return copy(locals.get(node)!, depth + 1);
            if (constants.has(node)) return node;
            return expand(definitions.get(node)!.rows[0].ast!, new Map(), depth + 1);
          }
          if (!Array.isArray(node)) return node as number | RealNumberLiteral;
          if (node[0] !== 'Call') return [node[0], ...node.slice(1).map(arg => expand(arg as CalculatorAst, locals, depth + 1))] as RealAst;
          if (++calls > documentLimits.maxFunctionCalls) reject('operation-budget', 'Перевищено кількість викликів функцій.');
          const definition = definitions.get(node[1] as string)!.rows[0];
          const args = node.slice(2).map(arg => expand(arg as CalculatorAst, locals, depth + 1));
          const scope = new Map(definition.parameters.map((parameter, index) => [parameter, args[index]]));
          const body = expand(definition.ast!, scope, depth + 1);
          // All authored call arguments are checked, even if the body omits a
          // parameter. The same raw arguments supply exact exponent provenance.
          return ['WithArguments', ...args, body];
        }
        const locals = row.explicit && row.kind !== 'point' ? new Map([['x', 'x']]) : new Map<string, RealAst>();
        // An internal real wrapper validates/charges the complete pair without
        // admitting Point as a scalar runtime operator.
        let rawAst: RealAst;
        if (row.kind === 'point') {
          count(0);
          const [, x, y] = row.ast as readonly ['Point', CalculatorAst, CalculatorAst];
          rawAst = ['WithArguments', expand(x, locals, 1), expand(y, locals, 1)];
        } else rawAst = expand(row.ast!, locals, 0);
        checkTime(deadline);
        return rawAst;
      }
      let curve: CalculatorResult<PreparedPlot> | undefined;
      // The finishing order evaluates dependencies before their users. Cycles
      // already have results, so only their dependents receive dependency-error.
      for (const id of order) {
        checkDocument();
        const row = byId.get(id)!;
        if (row.result) continue;
        const failures = sorted(row.dependencies).filter(dependency => !byId.get(dependency)!.result?.ok);
        if (failures.length) {
          row.result = { ok: false, diagnostic: { code: 'dependency-error', message: 'Результат недоступний через помилку залежності.',
            rowIds: failures, causes: failures.map(rowId => {
              const result = byId.get(rowId)!.result!;
              return { rowId, code: result.ok ? 'dependency-error' : result.diagnostic.code };
            }) } };
        } else if (!row.explicit&&row.kind==='curve') {
          row.result={ok:true,value:{kind:'function',symbol:'y',parameters:['x']}};
        } else if (row.kind === 'function') {
          row.result = { ok: true, value: { kind: 'function', symbol: row.symbol!, parameters: row.parameters } };
        } else if (row.kind === 'point') {
          const point = rowWork(row, deadline => {
            const ast = expanded(row, deadline) as readonly ['WithArguments', RealAst, RealAst];
            const coordinates = unwrap(runtime.evaluateCoordinates(row.input.source, [ast[1], ast[2]], remainingBudget(deadline)));
            return { kind: 'point' as const, coordinates };
          });
          if (!point.ok && point.diagnostic.code === 'document-budget') throw new CalculatorFailure(point.diagnostic);
          if (row.explicit) {
            curve = point.ok ? { ok: true, value: { ...row.input, ...point.value, dependencies: sorted(row.dependencies) } } : point;
            continue;
          }
          row.result = point;
        } else if (row.explicit) {
          curve = rowWork(row, deadline => {
            const rawAst = validateRealAst(expanded(row, deadline), limits, deadline);
            return { ...row.input, kind: 'explicit-curve' as const, parameter: 'x' as const,
              rawAst, symbols: symbolsIn(rawAst), dependencies: sorted(row.dependencies),
              definitions: rows.slice(1).map(item => item.input), limits };
          });
          if (!curve.ok && curve.diagnostic.code === 'document-budget') throw new CalculatorFailure(curve.diagnostic);
          // A prepared curve is not a scalar value in the document API.
          continue;
        } else {
          const value = rowWork(row, deadline => unwrap(runtime.evaluate(
            { source: row.input.source, rawAst: expanded(row, deadline), symbols: [] }, {}, remainingBudget(deadline))));
          if (!value.ok && value.diagnostic.code === 'document-budget') throw new CalculatorFailure(value.diagnostic);
          row.result = value.ok ? { ok: true, value: { kind: 'scalar', value: value.value } } : value;
        }
      }
      if (preparing && !curve) {
        const result = rows[0].result!;
        if (result.ok) reject('invalid-input', 'Криву не підготовлено.');
        curve = result;
      }
      return freeze({ curve, document: { rows: rows.filter(row => !row.explicit).map(row => ({ ...row.input, kind: row.kind, symbol: row.symbol,
        parameters: row.parameters, dependencies: sorted(row.dependencies), ast: row.ast, result: row.result! })),
      symbols: [...definitions.values()].sort((a, b) => a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0)
        .map(definition => ({ symbol: definition.symbol, kind: definition.kind, rowIds: sorted(definition.rows.map(row => row.input.id)) })) } });
    });
  }

  function evaluate(input: readonly CalculatorRow[], budget: DocumentBudget = {}): CalculatorResult<CalculatorDocument> {
    const result = resolve(input, budget);
    return result.ok ? { ok: true, value: result.value.document } : result;
  }

  function prepare(input: CalculatorRow, definitions: readonly CalculatorRow[], budget: DocumentBudget, mode: 'curve' | 'plot'): CalculatorResult<PreparedPlot> {
    return attempt(() => {
      if (!Array.isArray(definitions)) reject('invalid-input', 'Потрібний набір визначень.');
      if (definitions.length >= DOCUMENT_LIMITS.maxRows) reject('document-budget', 'Перевищено кількість рядків разом із кривою.');
      const rows = [input];
      for (let i = 0; i < definitions.length; i++) {
        const item = Object.getOwnPropertyDescriptor(definitions, String(i));
        if (!item || !('value' in item)) reject('invalid-input', 'Рядки визначень не можуть містити accessors або пропуски.');
        rows.push(item.value as CalculatorRow);
      }
      const result = resolve(rows, budget, mode);
      if (!result.ok) throw new CalculatorFailure(result.diagnostic);
      const curve = result.value.curve!;
      if (!curve.ok) throw new CalculatorFailure(curve.diagnostic);
      return curve.value;
    });
  }

  function prepareDocumentPlot(input:CalculatorRow,definitions:readonly CalculatorRow[],budget:DocumentBudget,mode:'curve'|'plot'):CalculatorResult<PreparedPlot>{
    const checked = attempt(() => {
      if (!Array.isArray(definitions)) reject('invalid-input', 'Потрібний набір визначень.');
      if (definitions.length > DOCUMENT_LIMITS.maxRows) reject('document-budget', 'Перевищено кількість рядків.');
      const read = (value: unknown): CalculatorRow => {
        if (!value || typeof value !== 'object' || Array.isArray(value)) reject('invalid-input', 'Некоректний рядок.');
        const id = Object.getOwnPropertyDescriptor(value, 'id'), source = Object.getOwnPropertyDescriptor(value, 'source');
        if (!id || !source || !('value' in id) || !('value' in source)
          || typeof id.value !== 'string' || !id.value || id.value.length > 128 || typeof source.value !== 'string')
          reject('invalid-input', 'Рядок потребує власних id і source без accessors.');
        return { id: id.value, source: source.value };
      };
      const row = read(input), rows: CalculatorRow[] = [];
      for (let i = 0; i < definitions.length; i++) {
        const element = Object.getOwnPropertyDescriptor(definitions, String(i));
        if (!element || !('value' in element)) reject('invalid-input', 'Рядки не можуть містити accessors або пропуски.');
        rows.push(read(element.value));
      }
      return { row, rows };
    });
    if (!checked.ok) return checked;
    input = checked.value.row; definitions = checked.value.rows;
    const own = definitions.find(row => row.id === input.id && row.source === input.source);
    if(own){
      const evaluated=evaluate(definitions,budget);
      if(!evaluated.ok)return evaluated;
      const row=evaluated.value.rows.find(row=>row.id===input.id);
      if(row&&!row.result.ok)return row.result;
      if(row?.kind==='function'){
        if(row.parameters.length!==1)return {ok:false,diagnostic:{code:'invalid-arity',message:'Площина будує функцію лише одного аргументу.'}};
        let sequence=0;while(definitions.some(r=>r.id==='@plot#'+sequence))sequence++;
        const prepared=prepare({id:'@plot#'+sequence,source:row.symbol+'(x)'},definitions,budget,mode);
        return prepared.ok?{ok:true,value:{...prepared.value,id:input.id,source:input.source}}:prepared;
      }
    }
    return prepare(input,own?definitions.filter(row=>row.id!==input.id):definitions,budget,mode);
  }

  function preparePlot(input: CalculatorRow, definitions: readonly CalculatorRow[] = [], budget: DocumentBudget = {}): CalculatorResult<PreparedPlot> {
    return prepareDocumentPlot(input,definitions,budget,'plot');
  }

  function prepareExplicitCurve(input: CalculatorRow, definitions: readonly CalculatorRow[] = [], budget: DocumentBudget = {}): CalculatorResult<PreparedExplicitCurve> {
    const result = prepareDocumentPlot(input,definitions,budget,'curve');
    if (!result.ok) return result;
    return result.value.kind === 'explicit-curve' ? { ok: true, value: result.value }
      : { ok: false, diagnostic: { code: 'invalid-type', message: 'Потрібна явна крива.' } };
  }

  function evaluateExplicitCurve(curve: PreparedExplicitCurve, x: number, budget: Partial<Limits> = {}): Result<number> {
    const result = guarded(() => {
      if (!curve || curve.kind !== 'explicit-curve' || curve.parameter !== 'x'
        || typeof curve.id !== 'string' || !curve.id || curve.id.length > 128) {
        throw new MathFailure('invalid-input', 'Потрібна підготовлена явна крива.');
      }
      // A clone is revalidated by the real runtime. Overrides cannot raise
      // the limits captured at preparation, even after a Worker transfer.
      const captured = resolveLimits(curve.limits);
      const requested = resolveLimits(budget);
      const limits = { ...captured };
      for (const key of Object.keys(limits) as (keyof Limits)[]) limits[key] = Math.min(captured[key], requested[key]);
      return runtime.evaluate(curve, { x }, limits);
    });
    return result.ok ? result.value : result;
  }
  return Object.freeze({ evaluate, preparePlot, prepareExplicitCurve, evaluateExplicitCurve });
}
