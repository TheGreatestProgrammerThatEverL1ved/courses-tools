import { createFitExecutor } from '../../../src/workers/fit-executor.ts';
import type { FitWorkerResponse } from '../../../src/workers/fit-worker-protocol.ts';

const scope = self as DedicatedWorkerGlobalScope;
const mode = scope.name;
let released = false;
const held: FitWorkerResponse[] = [];
function deliver(message: FitWorkerResponse) {
  scope.postMessage(message);
  if (mode === 'delay') {
    setTimeout(() => scope.postMessage(message), 150);
    setTimeout(() => scope.postMessage(message), 300);
  }
}
// The actual f.1 endpoint and maths. Only transport scheduling/faults are adversarial.
const handle = createFitExecutor(message => {
  if (mode === 'delay' && message.type === 'fit-result' && !released) held.push(message);
  else deliver(message);
});
scope.addEventListener('message', (event: MessageEvent<unknown>) => {
  const data = event.data as { type?: string; requestId?: string };
  if (data?.type === 'fixture-release') {
    released = true; for (const message of held.splice(0)) deliver(message); return;
  }
  if (data?.type === 'fit-init' && mode === 'silent-once') return;
  if (data?.type === 'fit-request') {
    scope.postMessage({ type: 'fixture-started', requestId: data.requestId });
    if (['hang-once', 'always-hang', 'hang-twice'].includes(mode)) {
      for (;;) { /* Main-thread watchdog must hard-terminate this native Worker. */ }
    }
    if (mode === 'error-once') { setTimeout(() => { throw new Error('intentional-fit-worker-error'); }, 0); return; }
    if (mode === 'malformed-once') { scope.postMessage({ type: 'fit-result' }); return; }
  }
  handle(event.data);
});
