import { ComputeEngine } from '@cortex-js/compute-engine';
import { activations } from './network-fixture.mjs';
export { activations, network } from './network-fixture.mjs';
export function engine() {
  const ce = new ComputeEngine();
  for (const [name, fn] of Object.entries(activations)) {
    ce.declare(name, { signature: '(number) -> number', evaluate: ([x], { engine }) => engine.number(fn(x.re)) });
  }
  ce.declare('f', '(number) -> number');
  return ce;
}

// Обмежений дослідницький whitelist. Це не реалізація повного каталогу E7.
const scalar = new Set(['Add', 'Subtract', 'Multiply', 'Divide', 'Negate', 'Power', 'Sqrt', 'Root',
  'Exp', 'Ln', 'Log', 'Sin', 'Cos', 'Tan', 'Abs', 'Less', 'LessEqual', 'Greater', 'GreaterEqual',
  'Equal', 'NotEqual', 'identity', 'sigmoid', 'relu', 'Conjugate']);
export function rawParse(ce, latex) {
  if (latex.length > 20000) throw Error('source-budget');
  const expr = ce.parse(latex, { canonical: false });
  if (!expr.isValid) throw Error(`syntax: ${JSON.stringify(expr.errors.map(e => e.json))}`);
  return expr.json;
}

// Обчислюємо оригінальне дерево знизу вгору ДО canonical/simplify.
// Так зберігаються виключені значення навіть у x/x, 0*(1/x), (sqrt(x))^2.
// CE залишається обчислювачем операцій; адаптер керує областю/типами/бюджетом.
export function guarded(ce, ast, scope = {}, options = {}) {
  const state = { steps: 0, complex: options.complex ?? false, maxSteps: options.maxSteps ?? 10000 };
  const walk = (node, depth = 0) => {
    if (++state.steps > state.maxSteps || depth > 128) throw Error('ast-budget');
    if (typeof node === 'number') { if (!Number.isFinite(node)) throw Error('nonfinite'); return node; }
    if (typeof node === 'string') {
      if (Object.hasOwn(scope, node)) return walk(scope[node], depth + 1);
      if (['Pi', 'ExponentialE', 'ImaginaryUnit', 'i', 'True', 'False'].includes(node)) return node;
      throw Error(`unknown-symbol: ${node}`);
    }
    if (!Array.isArray(node)) throw Error('unsupported-node');
    const [op, ...args] = node;
    if (op === 'Delimiter') return walk(args[0], depth + 1);
    if (op === 'Which') {
      for (let i = 0; i < args.length; i += 2) {
        if (ce.box(walk(args[i], depth + 1)).evaluate().json === 'True') return walk(args[i + 1], depth + 1);
      }
      throw Error('domain: no-piece');
    }
    if (['List', 'Tuple', 'Sequence'].includes(op)) return [op === 'Sequence' ? 'Tuple' : op, ...args.map(a => walk(a, depth + 1))];
    if (!scalar.has(op)) throw Error(`unsupported-node: ${op}`);
    const values = args.map(a => walk(a, depth + 1));
    const nums = values.map(a => ce.box(a).N());
    if (op === 'Divide' && nums[1].re === 0 && nums[1].im === 0) throw Error('domain: divide-by-zero');
    if (!state.complex) {
      if (op === 'Sqrt' && nums[0].re < 0) throw Error('domain: sqrt');
      if (['Ln', 'Log'].includes(op) && nums[0].re <= 0) throw Error('domain: log');
      if (op === 'Tan' && Math.abs(Math.cos(nums[0].re)) < 1e-14) throw Error('domain: tan-pole');
    }
    const result = ce.box([op, ...values]).N();
    if (['True', 'False'].includes(result.json)) return result.json;
    if (!Number.isFinite(result.re) || !Number.isFinite(result.im)) throw Error('nonfinite-or-unresolved');
    if (!state.complex && result.im !== 0) throw Error('domain: complex-in-real');
    return result.json;
  };
  return ce.box(walk(ast)).N();
}

export const parserCases = [
  ['fraction-index', String.raw`\frac{x_1}{2}`, 'Divide'],
  ['definition', 'f(x)=x^2', 'Equal'],
  ['call', 'f(3)', 'f'],
  ['implicit', 'x^2+y^2=1', 'Equal'],
  ['piecewise', String.raw`\begin{cases}x^2&x<0\\x&x\ge0\end{cases}`, 'Which'],
  ['pair', String.raw`(\cos(t),\sin(t))`, 'Delimiter'],
  ['list', '[1,2,3]', 'List'],
  ['derivative', String.raw`\frac{d}{dx}x^2`, 'D'],
  ['integral', String.raw`\int_0^1 x^2\,dx`, 'Integrate'],
  ['recurrence', 'a_n=a_{n-1}+1', 'Equal'],
  ['complex', 'i^2', 'Power'],
  ['activation', String.raw`\operatorname{sigmoid}(x)`, 'sigmoid']
];
export function parserProbe() {
  const ce = engine();
  return parserCases.map(([id, source, head]) => {
    const raw = rawParse(ce, source);
    const latex = ce.box(raw, { canonical: false }).latex;
    return { id, source, head, raw, latex, roundTrip: rawParse(ce, latex) };
  });
}
