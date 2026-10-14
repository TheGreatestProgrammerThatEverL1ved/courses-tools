import { createCalculatorRuntime } from '../../../src/calculator/dependencies.ts';
import { isComputeInput } from '../../../src/workers/protocol.ts';
import type { ComputeResponse } from '../../../src/workers/protocol.ts';

const scope = self as DedicatedWorkerGlobalScope;
const calculator = createCalculatorRuntime();
const mode = scope.name;
let released = false;
const held: ComputeResponse[] = [];
function deliver(response: ComputeResponse) {
  scope.postMessage(response);
  if (mode === 'delay') {
    setTimeout(() => scope.postMessage(response), 150);
    setTimeout(() => scope.postMessage(response), 300);
  }
}
scope.addEventListener('message', (event: MessageEvent<unknown>) => {
  if ((event.data as { type?: string })?.type === 'fixture-release') {
    released = true;
    for (const response of held.splice(0)) deliver(response);
    return;
  }
  if (!isComputeInput(event.data)) throw new Error('invalid-fixture-input');
  const message = event.data;
  if (message.type === 'init') {
    if (mode === 'silent-once') return;
    scope.postMessage({ ...message, type: 'ready' } satisfies ComputeResponse);
    return;
  }
  scope.postMessage({ type: 'fixture-started', requestId: message.requestId });
  if (mode === 'hang-once' || mode === 'always-hang' || mode === 'hang-twice') {
    // Test-only monolithic synchronous call: no event loop, yields or cooperative cancellation.
    for (;;) { /* The main-thread watchdog must terminate this actual Worker. */ }
  }
  if (mode === 'error-once') throw new Error('intentional-browser-worker-error');
  if (mode === 'malformed-once') { scope.postMessage({ type: 'result', sessionId: message.sessionId }); return; }
  const { snapshot, type: _type, ...metadata } = message;
  const result = calculator.evaluate(snapshot.rows, snapshot.budget);
  const response = { ...metadata, type: 'result', result } satisfies ComputeResponse;
  // Real runtime result; only delivery order is adversarial. Three duplicates can arrive after newer data.
  if (mode === 'delay' && !released) held.push(response);
  else deliver(response);
});
