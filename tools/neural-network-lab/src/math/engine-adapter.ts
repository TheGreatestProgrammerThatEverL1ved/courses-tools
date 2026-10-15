import { ComputeEngine, isFunction, isSymbol } from '@cortex-js/compute-engine';
import type { Expression } from '@cortex-js/compute-engine';
import {
  checkTime, fail, guarded, REAL_CONSTANTS, REAL_LIMITS, REAL_OPERATORS, resolveLimits,
} from './contract.ts';
import type { Limits, RealAst, RealExpression, RealOperator, Result } from './contract.ts';
import { prepareRealSource } from '../calculator/syntax/real-source.ts';
import { normalizeSymbol } from './symbols.ts';
import { ACTIVATIONS, isActivationName } from './activations.ts';

export const COMPUTE_ENGINE_VERSION = '0.131.3';
const numericLiteral = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const typeSymbols = new Set(['True', 'False', 'Nothing', 'Undefined']);
const nonfiniteSymbols = new Set(['NaN', 'PositiveInfinity', 'NegativeInfinity', 'ComplexInfinity']);

/** Read the original raw operator/operand tree. Numeric-leaf metadata retains
 * exact lexical numbers, not machine-rounded `num`, before AST validation.
 */
function fromEngineRaw(raw: Expression, limits: Limits, deadline: number): unknown {
  let nodes = 0;
  function walk(node: Expression, depth: number): unknown {
    checkTime(deadline);
    if (++nodes > limits.maxNodes) fail('node-budget', 'Перевищено розмір дерева.');
    if (depth > limits.maxDepth) fail('depth-budget', 'Перевищено глибину дерева.');
    if (node.operator === 'Error') fail('syntax-error', 'Незавершений або некоректний вираз.');
    if (isFunction(node)) {
      if (node.ops.length > limits.maxNodes - nodes) fail('node-budget', 'Перевищено розмір дерева.');
      return [node.operator, ...node.ops.map(arg => walk(arg, depth + 1))];
    }
    if (isSymbol(node)) return node.symbol;
    // Serialize ONLY a numeric leaf. Serializing an entire tree may rewrite
    // nodes (e.g. Power -> Square or numeric Negate), changing raw budgets.
    const object = node.toMathJson({ metadata: ['latex'], shorthands: [], exclude: [] }) as Record<string, unknown>;
    if (typeof object.num === 'string') {
      let literal = typeof object.latex === 'string' ? object.latex.replace(/\\[,;! ]|\s/g, '') : object.num;
      const scientific = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\\(?:cdot|times)10\^(?:\{([+-]?\d+)\}|([+-]?\d+))$/.exec(literal);
      if (scientific) literal = `${scientific[1]}e${scientific[2] ?? scientific[3]}`;
      if (!numericLiteral.test(literal)) {
        if (['NaN', '+Infinity', '-Infinity'].includes(object.num)) return Number(object.num);
        fail('invalid-type', 'Непідтримуваний запис числового токена.');
      }
      // Safe integer tokens need no extra metadata; all others retain their
      // exact decimal spelling across structuredClone and later evaluations.
      if (/^[+-]?\d+$/.test(literal) && Number.isSafeInteger(Number(literal))) return Number(literal);
      return { num: literal };
    }
    return object;
  }
  return walk(raw, 0);
}

/** Validate and copy the ENTIRE raw tree before any box/canonical/N call.
 * Unknown MathJSON objects never reach CE. A fresh immutable tree also prevents
 * caller mutation and handles cyclic/oversized input with bounded recursion.
 */
export function validateRealAst(raw: unknown, limits: Limits, deadline: number): RealAst {
  // Bound traversal first, and find parser Error nodes even inside Sequence or
  // otherwise unsupported containers. A missing operand is a syntax error.
  const pending: { node: unknown; depth: number; path: readonly number[] }[] = [{ node: raw, depth: 0, path: [] }];
  let nodes = 0;
  while (pending.length) {
    const { node, depth, path } = pending.pop()!;
    checkTime(deadline);
    if (++nodes > limits.maxNodes) fail('node-budget', 'Перевищено розмір дерева.', { path });
    if (depth > limits.maxDepth) fail('depth-budget', 'Перевищено глибину дерева.', { path });
    if (Array.isArray(node)) {
      if (node[0] === 'Error') fail('syntax-error', 'Незавершений або некоректний вираз.', { path });
      if (node.length - 1 > limits.maxNodes - nodes - pending.length) fail('node-budget', 'Перевищено розмір дерева.', { path });
      for (let i = node.length - 1; i >= 1; i--) pending.push({ node: node[i], depth: depth + 1, path: [...path, i] });
    }
  }
  function walk(node: unknown, depth: number, path: readonly number[]): RealAst {
    checkTime(deadline);
    if (typeof node === 'number') {
      if (!Number.isFinite(node)) fail('nonfinite-number', 'Число не є скінченним.', { path });
      return node;
    }
    if (typeof node === 'string') {
      if (isActivationName(node)) fail('function-requires-call', 'Функцію потрібно викликати з аргументом.', { symbol: node });
      if (nonfiniteSymbols.has(node)) fail('nonfinite-number', 'Число не є скінченним.', { path });
      if (typeSymbols.has(node)) fail('invalid-type', 'Потрібне дійсне число.', { path });
      const symbol = normalizeSymbol(node);
      if (!symbol) fail('invalid-symbol', 'Непідтримуване ім’я символу.', { path, symbol: node });
      return symbol;
    }
    if (node && typeof node === 'object' && !Array.isArray(node)) {
      const object = node as Record<string, unknown>;
      if (Object.keys(object).length !== 1 || !Object.hasOwn(object, 'num') || typeof object.num !== 'string') {
        fail('invalid-type', 'Підтримуються лише числові MathJSON-об’єкти.', { path });
      }
      if (object.num.length > limits.maxSourceLength) fail('source-budget', 'Числовий токен перевищує ліміт.', { path });
      if (!numericLiteral.test(object.num)) fail('invalid-type', 'Непідтримуваний числовий токен.', { path });
      const value = Number(object.num);
      if (!Number.isFinite(value)) fail('nonfinite-number', 'Число не є скінченним.', { path });
      return Object.freeze({ num: object.num });
    }
    if (!Array.isArray(node) || typeof node[0] !== 'string') fail('invalid-type', 'Некоректний тип AST.', { path });
    const original = node[0];
    if (original === 'Error') fail('syntax-error', 'Незавершений або некоректний вираз.', { path });
    if (['List', 'Tuple', 'Sequence', 'Complex', 'String'].includes(original)
      || (original === 'Delimiter' && Array.isArray(node[1]) && node[1][0] === 'Sequence')) {
      fail('invalid-type', 'E2.3 приймає лише дійсні scalar-вирази.', { path, operator: original });
    }
    // InvisibleOperator is raw CE's scalar juxtaposition, not a user function.
    const operator = original === 'InvisibleOperator' ? 'Multiply' : original;
    const arity = isActivationName(operator) ? [ACTIVATIONS[operator].arity, ACTIVATIONS[operator].arity]
      : operator === 'WithArguments' ? [1, limits.maxNodes]
      : operator === 'Delimiter' ? [1, 1] : Object.hasOwn(REAL_OPERATORS, operator)
      ? REAL_OPERATORS[operator as RealOperator] : undefined;
    if (!arity) fail('unsupported-node', 'Цей вузол не підтримується E2.3.', { path, operator: original });
    if (node.length - 1 < arity[0] || node.length - 1 > arity[1]) {
      fail('invalid-arity', 'Неправильна кількість аргументів.', { path, operator: original });
    }
    const operands: RealAst[] = [];
    for (let i = 1; i < node.length; i++) operands.push(walk(node[i], depth + 1, [...path, i]));
    return Object.freeze([operator, ...operands]) as RealAst;
  }
  return walk(raw, 0, []);
}

export function symbolsIn(ast: RealAst): readonly string[] {
  const symbols = new Set<string>();
  function walk(node: RealAst): void {
    if (typeof node === 'string' && !Object.hasOwn(REAL_CONSTANTS, node) && !['i', 'ImaginaryUnit'].includes(node)) symbols.add(node);
    else if (Array.isArray(node)) for (let i = 1; i < node.length; i++) walk(node[i]);
  }
  walk(ast);
  return Object.freeze([...symbols].sort());
}

/** The only production import/instance of CE. No MathLive engine, definitions,
 * ambient bindings, simplify(), compile(), eval() or user-provided callbacks.
 */
export function createEngineAdapter() {
  const engine = new ComputeEngine({ precision: 'machine', tolerance: 0 });
  engine.iterationLimit = 1024;
  engine.recursionLimit = 128;

  /** Internal row parser. It returns inert raw data for E2.4's own whitelist;
   * neither declarations nor input callbacks are installed in the CE scope.
   * The host supplies data-only scalar identities; other allowed heads retain
   * call syntax, so the document classifier can diagnose unknown applications.
   */
  function parseRow(source: string, scalarSymbols: ReadonlySet<string>, budget: Partial<Limits> = {}) {
    return guarded(() => {
      const limits = resolveLimits(budget);
      const deadline = performance.now() + limits.maxTimeMs;
      const latex = prepareRealSource(source, limits, deadline);
      const raw = engine.withTimeLimit({ ms: limits.maxTimeMs, label: 'nnlab:row-parse' }, () =>
        engine.parse(latex, { form: 'raw', preserveLatex: true,
          resolveSymbol: name => {
            if (isActivationName(name)) return { type: 'function' };
            const symbol = normalizeSymbol(name);
            return symbol ? { type: scalarSymbols.has(symbol) ? 'real' : 'function' } : undefined;
          },
        }));
      checkTime(deadline);
      if (!raw) fail('syntax-error', 'Порожній вираз.');
      const rawAst = fromEngineRaw(raw, limits, deadline);
      checkTime(deadline);
      return { source, rawAst };
    });
  }

  function parse(source: string, budget: Partial<Limits> = {}): Result<RealExpression> {
    return guarded(() => {
      const limits = resolveLimits(budget);
      const deadline = performance.now() + limits.maxTimeMs;
      const latex = prepareRealSource(source, limits, deadline);
      const raw = engine.withTimeLimit({ ms: limits.maxTimeMs, label: 'nnlab:parse' }, () =>
        engine.parse(latex, { form: 'raw', preserveLatex: true,
          resolveSymbol: name => isActivationName(name) ? { type: 'function' } : undefined,
        }));
      checkTime(deadline);
      if (!raw) fail('syntax-error', 'Порожній вираз.');
      const rawAst = validateRealAst(fromEngineRaw(raw, limits, deadline), limits, deadline);
      const symbols = symbolsIn(rawAst);
      checkTime(deadline);
      return Object.freeze({ source, rawAst, symbols });
    });
  }

  function operation(operator: RealOperator, values: readonly number[], timeMs: number): number {
    // Defensive boundary: even JS callers cannot submit arbitrary functions/types to CE.
    if (!Object.hasOwn(REAL_OPERATORS, operator)) fail('unsupported-node', 'Невідомий оператор.');
    const [min, max] = REAL_OPERATORS[operator];
    if (values.length < min || values.length > max) fail('invalid-arity', 'Неправильна кількість аргументів.');
    if (!values.every(value => typeof value === 'number' && Number.isFinite(value))) fail('invalid-type', 'Потрібні скінченні числа.');
    if (!Number.isFinite(timeMs) || timeMs <= 0 || timeMs > REAL_LIMITS.maxTimeMs) fail('invalid-budget', 'Недопустимий часовий ліміт.');
    if (operator === 'Power' && values[0] < 0) {
      fail('domain-error', 'Від’ємна основа потребує перевірки показника з raw AST.', { operator, reason: 'unproven-real-power' });
    }
    // Keep the hard guard here too: no direct adapter caller can request huge
    // exact integer powers before the engine reaches its cooperative deadline.
    if ((operator === 'Power' || operator === 'Root') && Math.abs(values[1]) > REAL_LIMITS.maxAbsExponent) {
      fail('operation-budget', 'Показник степеня або індекс кореня перевищує ліміт.', { operator });
    }
    if (operator === 'Power' && values[0] !== 0
      && values[1] * Math.log(Math.abs(values[0])) > Math.log(Number.MAX_VALUE)) {
      fail('nonfinite-result', 'Переповнення степеня.', { operator });
    }
    const result = engine.withTimeLimit({ ms: timeMs, label: 'nnlab:operation' }, () => {
      const boxed = engine.box([operator, ...values]);
      // Complex components can both underflow to zero during N(). Preserve the
      // domain/type of the operation before that numeric approximation too.
      if (boxed.type.is('complex')) fail('domain-error', 'Комплексний результат у real mode.', { operator, reason: 'complex-in-real' });
      return boxed.N();
    });
    if (result.im !== 0) {
      if (!Number.isFinite(result.im) || !Number.isFinite(result.re)) fail('nonfinite-result', 'Нескінченний результат.', { operator });
      fail('domain-error', 'Комплексний результат у real mode.', { operator, reason: 'complex-in-real' });
    }
    if (!Number.isFinite(result.re)) fail('nonfinite-result', 'Результат не є скінченним числом.', { operator });
    return result.re;
  }
  return Object.freeze({ parse, parseRow, operation });
}
