import { createSnapshotEvaluator } from './evaluate.ts';
import { COMPUTE_PROTOCOL_VERSION, isComputeInput, isComputeResponse, sameComputation } from './protocol.ts';
import type { ComputeRequest, ComputeResponse } from './protocol.ts';

const scope = self as DedicatedWorkerGlobalScope;
const evaluate = createSnapshotEvaluator();
let sessionId: string | undefined;
let active: { request: ComputeRequest; cancelled: boolean } | undefined;

scope.addEventListener('message', async (event: MessageEvent<unknown>) => {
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
  if (message.type === 'cancel') {
    if (active && sameComputation(active.request, message)) active.cancelled = true;
    return;
  }
  if (active) {
    scope.postMessage({ type: 'fault', sessionId, code: 'protocol-error' } satisfies ComputeResponse);
    return;
  }
  const work = { request: message, cancelled: false };
  active = work;
  try {
    const { requestId, documentEpoch, mathRevision, inputRevision, viewportRevision, snapshot } = message;
    const outcome = await evaluate(snapshot, () => work.cancelled);
    const response: ComputeResponse = work.cancelled || !outcome ? {
      type: 'cancelled', sessionId, requestId, documentEpoch, mathRevision, inputRevision, viewportRevision,
    } : {
      type: 'result', sessionId, requestId, documentEpoch, mathRevision, inputRevision, viewportRevision,
      ...outcome,
    };
    // Не передавати надмірний чи некоректний payload навіть у разі дефекту runtime.
    if (!isComputeResponse(response)) throw new Error('invalid-runtime-response');
    scope.postMessage(response);
  } catch {
    // postMessage/неочікуваний збій — task failure, не підміна локальних domain-діагностик.
    const { requestId, documentEpoch, mathRevision, inputRevision, viewportRevision } = message;
    scope.postMessage({ type: 'fault', sessionId, requestId, documentEpoch, mathRevision, inputRevision,
      viewportRevision, code: 'runtime-error' } satisfies ComputeResponse);
  } finally { active = undefined; }
});
