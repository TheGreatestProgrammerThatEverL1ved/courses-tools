import { createCalculatorRuntime } from '../calculator/dependencies.ts';
import { COMPUTE_PROTOCOL_VERSION, isComputeInput, isComputeResponse } from './protocol.ts';
import type { ComputeResponse } from './protocol.ts';

const scope = self as DedicatedWorkerGlobalScope;
const calculator = createCalculatorRuntime();
let sessionId: string | undefined;

scope.addEventListener('message', (event: MessageEvent<unknown>) => {
  if (!isComputeInput(event.data)) {
    scope.postMessage({ type: 'fault', sessionId: sessionId ?? 'uninitialized', code: 'protocol-error' } satisfies ComputeResponse);
    return;
  }
  const message = event.data;
  if (message.type === 'init') {
    if (sessionId !== undefined) {
      scope.postMessage({ type: 'fault', sessionId, code: 'protocol-error' } satisfies ComputeResponse);
      return;
    }
    sessionId = message.sessionId;
    scope.postMessage({ type: 'ready', protocol: COMPUTE_PROTOCOL_VERSION, sessionId } satisfies ComputeResponse);
    return;
  }
  if (message.sessionId !== sessionId) {
    scope.postMessage({ type: 'fault', sessionId: sessionId ?? 'uninitialized', code: 'protocol-error' } satisfies ComputeResponse);
    return;
  }
  try {
    const { requestId, documentEpoch, mathRevision, inputRevision, viewportRevision, snapshot } = message;
    const response: ComputeResponse = {
      type: 'result', sessionId, requestId, documentEpoch, mathRevision, inputRevision, viewportRevision,
      result: calculator.evaluate(snapshot.rows, snapshot.budget),
    };
    // Не передавати надмірний чи некоректний payload навіть у разі дефекту runtime.
    if (!isComputeResponse(response)) throw new Error('invalid-runtime-response');
    scope.postMessage(response);
  } catch {
    // postMessage/неочікуваний збій — task failure, не підміна локальних domain-діагностик.
    const { requestId, documentEpoch, mathRevision, inputRevision, viewportRevision } = message;
    scope.postMessage({ type: 'fault', sessionId, requestId, documentEpoch, mathRevision, inputRevision,
      viewportRevision, code: 'runtime-error' } satisfies ComputeResponse);
  }
});
