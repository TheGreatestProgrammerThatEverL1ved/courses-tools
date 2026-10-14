import { parentPort } from 'node:worker_threads';
import { createRealRuntime } from '../../../src/math/runtime.ts';

const runtime = createRealRuntime();
parentPort.once('message', expression => {
  if (Array.isArray(expression)) {
    parentPort.postMessage(expression.map(input => {
      const before = JSON.stringify(input.bindings);
      const result = runtime.evaluate(input.expression, input.bindings);
      return {
        hasDom: typeof document !== 'undefined' || typeof window !== 'undefined',
        source: input.expression.source,
        result,
        bindingsUnchanged: before === JSON.stringify(input.bindings),
        recovery: runtime.evaluateSource('2+3'),
      };
    }));
    return;
  }
  parentPort.postMessage({
    hasDom: typeof document !== 'undefined' || typeof window !== 'undefined',
    source: expression.source,
    undefined: runtime.evaluate(expression, { x: 0 }),
    valid: runtime.evaluate(expression, { x: 2 }),
    next: runtime.evaluateSource('7/2'),
  });
});
