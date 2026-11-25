import { evaluateReserve } from './reserve-evaluate.ts';
import { isReserveRequest } from './reserve-protocol.ts';
import type { ReserveResult } from './reserve-protocol.ts';

const scope = self as DedicatedWorkerGlobalScope;
scope.addEventListener('message', async (event: MessageEvent<unknown>) => {
  const request = event.data;
  if (!isReserveRequest(request)) return;
  let geometry: ReserveResult['geometry'];
  try { geometry = await evaluateReserve(request.snapshot); }
  catch { /* Speculation failed; no publication or recovery on the exact lane. */ }
  scope.postMessage({ type: 'reserve-result', requestId: request.requestId, geometry } satisfies ReserveResult);
}, { once: true });
