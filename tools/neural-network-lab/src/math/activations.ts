/** Shared scalar operations and descriptions. No editor, DOM, React or CE scope. */
export const ACTIVATIONS = Object.freeze({
  identity: Object.freeze({
    name: 'identity', label: 'Identity', arity: 1,
    formula: 'identity(x) = x',
    argument: 'x — будь-яке скінченне дійсне число.',
    result: 'Повертає x без змін: режим без активації, для порівняння з нелінійними функціями.',
    evaluate: (x: number): number => x,
  }),
  sigmoid: Object.freeze({
    name: 'sigmoid', label: 'Sigmoid', arity: 1,
    formula: 'sigmoid(x) = 1 / (1 + exp(−x))',
    argument: 'x — будь-яке скінченне дійсне число.',
    result: 'Нелінійно перетворює x на число між 0 та 1: sigmoid(0) = 0.5. У Float64 крайні значення можуть округлитися до 0 чи 1.',
    evaluate: (x: number): number => {
      // Both branches exponentiate a nonpositive number, avoiding overflow.
      const tail = Math.exp(-Math.abs(x));
      return x >= 0 ? 1 / (1 + tail) : tail / (1 + tail);
    },
  }),
  relu: Object.freeze({
    name: 'relu', label: 'ReLU', arity: 1,
    formula: 'relu(x) = max(0, x)',
    argument: 'x — будь-яке скінченне дійсне число.',
    result: 'Повертає 0 для від’ємного x, інакше x. Додатні значення можуть перевищувати 1.',
    evaluate: (x: number): number => Math.max(0, x),
  }),
} as const);

export type ActivationName = keyof typeof ACTIVATIONS;
export const ACTIVATION_NAMES: readonly ActivationName[] = Object.freeze(Object.keys(ACTIVATIONS) as ActivationName[]);
export function isActivationName(name: unknown): name is ActivationName {
  return typeof name === 'string' && Object.hasOwn(ACTIVATIONS, name);
}
