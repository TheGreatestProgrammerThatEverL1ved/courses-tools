import { parentPort } from 'node:worker_threads';
import { createRealRuntime } from '../../../src/math/runtime.ts';

const runtime = createRealRuntime();
parentPort.once('message', expression => {
  parentPort.postMessage({
    hasDom: typeof document !== 'undefined' || typeof window !== 'undefined',
    source: expression.source,
    undefined: runtime.evaluate(expression, { x: 0 }),
    valid: runtime.evaluate(expression, { x: 2 }),
    next: runtime.evaluateSource('7/2'),
  });
});
