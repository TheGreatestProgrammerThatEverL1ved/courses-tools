import { ComputeEngine } from '@cortex-js/compute-engine';
import {
  checkTime, fail, guarded, isScalarSymbol, REAL_CONSTANTS, REAL_LIMITS, REAL_OPERATORS, resolveLimits,
} from './contract.ts';
import type { Limits, RealAst, RealExpression, RealOperator, Result } from './contract.ts';
import { prepareRealSource } from '../calculator/syntax/real-source.ts';

export const COMPUTE_ENGINE_VERSION = '0.131.3';
const numericLiteral = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const typeSymbols = new Set(['True', 'False', 'Nothing', 'Undefined']);
const nonfiniteSymbols = new Set(['NaN', 'PositiveInfinity', 'NegativeInfinity', 'ComplexInfinity']);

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
      if (nonfiniteSymbols.has(node)) fail('nonfinite-number', 'Число не є скінченним.', { path });
      if (typeSymbols.has(node)) fail('invalid-type', 'Потрібне дійсне число.', { path });
      if (Object.hasOwn(REAL_CONSTANTS, node) || node === 'ImaginaryUnit' || node === 'i') return node;
      if (!isScalarSymbol(node)) fail('invalid-symbol', 'Непідтримуване ім’я символу.', { path, symbol: node });
      return node;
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
      return value;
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
    const arity = operator === 'Delimiter' ? [1, 1] : Object.hasOwn(REAL_OPERATORS, operator)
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

function symbolsIn(ast: RealAst): readonly string[] {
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

  function parse(source: string, budget: Partial<Limits> = {}): Result<RealExpression> {
    return guarded(() => {
      const limits = resolveLimits(budget);
      const deadline = performance.now() + limits.maxTimeMs;
      const latex = prepareRealSource(source, limits, deadline);
      const raw = engine.withTimeLimit({ ms: limits.maxTimeMs, label: 'nnlab:parse' }, () =>
        engine.parse(latex, { form: 'raw' })?.json);
      checkTime(deadline);
      const rawAst = validateRealAst(raw, limits, deadline);
      return Object.freeze({ source, rawAst, symbols: symbolsIn(rawAst) });
    });
  }

  function operation(operator: RealOperator, values: readonly number[], timeMs: number): number {
    // Defensive boundary: even JS callers cannot submit arbitrary functions/types to CE.
    if (!Object.hasOwn(REAL_OPERATORS, operator)) fail('unsupported-node', 'Невідомий оператор.');
    const [min, max] = REAL_OPERATORS[operator];
    if (values.length < min || values.length > max) fail('invalid-arity', 'Неправильна кількість аргументів.');
    if (!values.every(value => typeof value === 'number' && Number.isFinite(value))) fail('invalid-type', 'Потрібні скінченні числа.');
    if (!Number.isFinite(timeMs) || timeMs <= 0 || timeMs > REAL_LIMITS.maxTimeMs) fail('invalid-budget', 'Недопустимий часовий ліміт.');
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
  return Object.freeze({ parse, operation });
}
