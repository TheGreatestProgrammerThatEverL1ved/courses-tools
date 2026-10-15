import { parentPort } from 'node:worker_threads';
import { createCalculatorRuntime } from '../../../src/calculator/dependencies.ts';

const runtime = createCalculatorRuntime();
parentPort.once('message', ({ curve, xs }) => {
  const before = JSON.stringify(curve);
  const values = xs.map(x => runtime.evaluateExplicitCurve(curve, x));
  const domain = runtime.prepareExplicitCurve({ id: 'domain', source: '1/x' });
  const recovery = runtime.prepareExplicitCurve({ id: 'recovery', source: 'x^2' });
  parentPort.postMessage({
    hasDom: typeof document !== 'undefined' || typeof window !== 'undefined',
    unchanged: before === JSON.stringify(curve), values,
    domain: domain.ok ? runtime.evaluateExplicitCurve(domain.value, 0) : domain,
    recovery: recovery.ok ? runtime.evaluateExplicitCurve(recovery.value, 3) : recovery,
  });
});
