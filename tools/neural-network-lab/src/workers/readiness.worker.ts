import type { ReadinessRequest, ReadinessResponse } from './protocol.ts';

const scope: DedicatedWorkerGlobalScope = self as DedicatedWorkerGlobalScope;

scope.addEventListener('message', (event: MessageEvent<ReadinessRequest>) => {
  if (event.data.type !== 'ping') return;
  const response: ReadinessResponse = { type: 'pong', token: event.data.token };
  scope.postMessage(response);
});
