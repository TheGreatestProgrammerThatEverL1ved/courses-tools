import { parentPort } from 'node:worker_threads';
import { createCalculatorRuntime } from '../../../src/calculator/dependencies.ts';

const runtime = createCalculatorRuntime();
parentPort.once('message', inputs => {
  const before = JSON.stringify(inputs);
  const results = inputs.map(input => runtime.evaluate(input));
  parentPort.postMessage({
    hasDom: typeof document !== 'undefined' || typeof window !== 'undefined',
    inputsUnchanged: before === JSON.stringify(inputs),
    results,
    recovery: runtime.evaluate([{ id: 'row-0', source: '2+3' }]),
  });
});
