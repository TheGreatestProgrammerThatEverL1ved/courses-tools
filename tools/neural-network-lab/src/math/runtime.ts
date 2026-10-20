import { createEngineAdapter, validateRealAst } from './engine-adapter.ts';
import { checkTime, fail, guarded, MathFailure, REAL_CONSTANTS, resolveLimits } from './contract.ts';
import type { Limits, RealAst, RealExpression, RealOperator, Result } from './contract.ts';
import { normalizeSymbol } from './symbols.ts';
import { createExponentProof } from './exact-exponent.ts';
import { ACTIVATIONS, isActivationName } from './activations.ts';
export type { Diagnostic, DiagnosticCode, Limits, RealExpression, Result } from './contract.ts';
export { REAL_LIMITS } from './contract.ts';

export type NumericBindings = Readonly<Record<string, number>>;

export function createRealRuntime() {
  const adapter = createEngineAdapter();

  function evaluateTrees(expression: RealExpression, bindings: NumericBindings, budget: Partial<Limits>, pair = false): Result<number[]> {
    return guarded(() => {
      const limits = resolveLimits(budget);
      const deadline = performance.now() + limits.maxTimeMs;
      if (!expression || typeof expression.source !== 'string') fail('invalid-input', 'Потрібний підготовлений вираз.');
      if (expression.source.length > limits.maxSourceLength) fail('source-budget', 'Вираз перевищує ліміт довжини.');
      // Revalidate data arriving from a Worker/JS caller; never trust symbols metadata.
      const ast = validateRealAst(expression.rawAst, limits, deadline);
      if (!bindings || typeof bindings !== 'object' || Array.isArray(bindings)) fail('invalid-type', 'Потрібні числові bindings.');
      const scope = new Map<string, number>();
      let count = 0;
      for (const key in bindings) {
        if (!Object.hasOwn(bindings, key)) continue;
        checkTime(deadline);
        if (++count > limits.maxNodes) fail('node-budget', 'Забагато числових bindings.');
        const symbol = normalizeSymbol(key);
        if (!symbol || Object.hasOwn(REAL_CONSTANTS, symbol) || symbol === 'ImaginaryUnit') {
          fail('invalid-symbol', 'Недопустиме ім’я binding.', { symbol: key });
        }
        const descriptor = Object.getOwnPropertyDescriptor(bindings, key);
        if (!descriptor || !('value' in descriptor) || typeof descriptor.value !== 'number') {
          fail('invalid-type', 'Binding має бути числовим значенням.', { symbol: key });
        }
        if (!Number.isFinite(descriptor.value)) fail('nonfinite-number', 'Binding не є скінченним.', { symbol: key });
        if (scope.has(symbol)) fail('symbol-alias-conflict', 'Кілька bindings називають той самий символ.', { symbol });
        scope.set(symbol, descriptor.value);
      }
      let operations = pair ? 1 : 0;
      const proof = createExponentProof(limits, deadline);
      function walk(node: RealAst, path: readonly number[]): number {
        checkTime(deadline);
        if (++operations > limits.maxOperations) fail('operation-budget', 'Перевищено кількість кроків обчислення.', { path });
        if (typeof node === 'number') return node;
        if (typeof node === 'string') {
          if (node === 'i' || node === 'ImaginaryUnit') fail('domain-error', 'Комплексне значення у real mode.', { path, reason: 'complex-in-real' });
          if (Object.hasOwn(REAL_CONSTANTS, node)) return REAL_CONSTANTS[node];
          if (!scope.has(node)) fail('unknown-symbol', 'Не передано числове значення символу.', { path, symbol: node });
          return scope.get(node)!;
        }
        if (!Array.isArray(node)) return Number((node as { num: string }).num);
        const [operator, ...args] = node;
        const values = args.map((arg, i) => walk(arg, [...path, i + 1]));
        if (isActivationName(operator)) {
          const value = ACTIVATIONS[operator].evaluate(values[0]);
          if (!Number.isFinite(value)) fail('nonfinite-result', 'Результат активації не є скінченним.', { path, operator });
          return value;
        }
        if (operator === 'Delimiter') return values[0];
        if (operator === 'WithArguments') return values[values.length - 1];
        const [a, b] = values;
        const domain = (reason: string, message: string) => fail('domain-error', message, { path, operator, reason });
        if (operator === 'Divide' && b === 0) domain('divide-by-zero', 'Ділення на нуль.');
        if (operator === 'Sqrt' && a < 0) domain('sqrt-negative', 'Квадратний корінь від від’ємного числа.');
        if (operator === 'Root') {
          if (!Number.isInteger(b) || b === 0) domain('root-degree', 'Індекс кореня має бути ненульовим цілим числом.');
          if (a < 0 && b % 2 === 0) domain('root-negative', 'Парний корінь від від’ємного числа.');
          if (a === 0 && b < 0) domain('zero-negative-power', 'Від’ємний корінь від нуля.');
        }
        if (operator === 'Power' && a === 0 && b <= 0) domain(b === 0 ? 'zero-to-zero' : 'zero-negative-power', 'Невизначений степінь нуля.');
        if ((operator === 'Power' || operator === 'Root') && Math.abs(b) > limits.maxAbsExponent) {
          fail('operation-budget', 'Показник степеня або індекс кореня перевищує ліміт.', { path, operator });
        }
        let powerExponent = b;
        let powerSign = 1;
        if (operator === 'Power' && a < 0) {
          const exponent = proof.get(args[1], scope);
          if (!exponent) return domain('unproven-real-power', 'Не доведено раціональний показник степеня від’ємної основи.');
          if (exponent.denominator % 2n === 0n) domain('complex-in-real', 'Парний знаменник показника при від’ємній основі.');
          const p = exponent.numerator;
          if ((p < 0n ? -p : p) > exponent.denominator * BigInt(limits.maxAbsExponent)) {
            fail('operation-budget', 'Точний показник перевищує ліміт.', { path, operator });
          }
          // Domain, sign and magnitude all derive from this same exact p/q.
          powerExponent = proof.toFloat64(exponent);
          powerSign = p % 2n === 0n ? 1 : -1;
        }
        // box() may compute huge exact integer powers BEFORE N(). Reject Float64
        // overflow before boxing, using the exponent that will actually run.
        if (operator === 'Power' && a !== 0 && powerExponent * Math.log(Math.abs(a)) > Math.log(Number.MAX_VALUE)) {
          fail('nonfinite-result', 'Переповнення степеня.', { path, operator });
        }
        checkTime(deadline);
        if (operator === 'Power' && a < 0) {
          const magnitude = adapter.operation('Power', [-a, powerExponent], Math.max(1, deadline - performance.now()));
          return powerSign * magnitude;
        }
        return adapter.operation(operator as RealOperator, values, Math.max(1, deadline - performance.now()));
      }
      // A trusted pair wrapper shares validation, deadline, operation and exact
      // proof meters across both coordinates; scalar semantics stay unchanged.
      const value = pair ? (ast as readonly RealAst[]).slice(1).map((node, i) => walk(node, [i + 1])) : [walk(ast, [])];
      checkTime(deadline);
      return value;
    });
  }

  function evaluate(expression: RealExpression, bindings: NumericBindings = {}, budget: Partial<Limits> = {}): Result<number> {
    const result = evaluateTrees(expression, bindings, budget);
    return result.ok ? { ok: true, value: result.value[0] } : result;
  }

  function evaluateCoordinates(source: string, coordinates: readonly [RealAst, RealAst], budget: Partial<Limits> = {}): Result<readonly [number, number]> {
    return guarded(() => {
      if (!Array.isArray(coordinates) || coordinates.length !== 2) fail('invalid-arity', 'Точка потребує рівно двох координат.');
      const result = evaluateTrees({ source, rawAst: ['WithArguments', ...coordinates], symbols: [] }, {}, budget, true);
      if (!result.ok) throw new MathFailure(result.diagnostic.code, result.diagnostic.message, result.diagnostic);
      return [result.value[0], result.value[1]] as const;
    });
  }

  function evaluateSource(source: string, bindings: NumericBindings = {}, budget: Partial<Limits> = {}): Result<number> {
    const start = performance.now();
    const parsed = adapter.parse(source, budget);
    if (!parsed.ok) return parsed;
    // One end-to-end time budget, rather than a fresh full allowance after parse.
    const result = guarded(() => {
      const limits = resolveLimits(budget);
      const remaining = Math.floor(limits.maxTimeMs - (performance.now() - start));
      if (remaining < 1) fail('time-budget', 'Перевищено час розбору й обчислення.');
      return evaluate(parsed.value, bindings, { ...limits, maxTimeMs: remaining });
    });
    return result.ok ? result.value : result;
  }
  return Object.freeze({ parse: adapter.parse, evaluate, evaluateSource, evaluateCoordinates });
}
