import { createFitEvaluator } from './fit-evaluate.ts';
import type { FitRequest } from './fit-protocol.ts';
import { fitIdentity, isFitWorkerInput, isFitWorkerResponse, sameFitJob } from './fit-worker-protocol.ts';
import type { FitWorkerResponse } from './fit-worker-protocol.ts';

const freeze = <T>(value: T): T => {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
};

/** Only the worker endpoint: one active job, zero pending jobs/retries/timers.
 * The factory seam exercises runtime/transport failures without fake maths. */
export function createFitExecutor(post: (message: FitWorkerResponse) => void, createEvaluator = createFitEvaluator) {
  let sessionId: string | undefined;
  let evaluate: ReturnType<typeof createFitEvaluator> | undefined;
  let active: { request: FitRequest; cancelled: boolean } | undefined;
  const send = (message: FitWorkerResponse) => {
    if (!isFitWorkerResponse(message)) throw new Error('invalid-fit-runtime-response');
    post(message);
  };
  const fault = (message: FitWorkerResponse) => {
    // A failed fault transport is terminal for delivery, never a math outcome.
    try { send(message); } catch { /* Owner observes error/timeout in f.2. */ }
  };
  const protocolFault = () => fault({ type: 'fit-fault', protocol: 1, purpose: 'fit',
    sessionId: sessionId ?? 'uninitialized', code: 'protocol-error' });
  async function run(work: NonNullable<typeof active>) {
    const identity = fitIdentity(work.request);
    try {
      const outcome = await evaluate!(work.request.snapshot, () => work.cancelled);
      if (work.cancelled) send({ ...identity, type: 'fit-cancelled' });
      else {
        if (!outcome) throw new Error('missing-fit-runtime-response');
        send({ ...identity, type: 'fit-result', snapshot: work.request.snapshot, result: outcome.result,
          ...(outcome.singleton ? { singleton: outcome.singleton } : {}) });
      }
    } catch {
      fault({ ...identity, type: 'fit-task-fault', code: 'runtime-error' });
    } finally { active = undefined; }
  }
  return (data: unknown): void => {
    if (!isFitWorkerInput(data)) { protocolFault(); return; }
    if (data.type === 'fit-init') {
      if (sessionId !== undefined) { protocolFault(); return; }
      sessionId = data.sessionId;
      try {
        evaluate = createEvaluator();
        send({ type: 'fit-ready', protocol: 1, purpose: 'fit', sessionId });
      } catch { fault({ type: 'fit-fault', protocol: 1, purpose: 'fit', sessionId, code: 'startup-error' }); }
      return;
    }
    if (data.sessionId !== sessionId || !evaluate) { protocolFault(); return; }
    if (data.type === 'fit-cancel') {
      if (active && sameFitJob(active.request, data)) active.cancelled = true;
      return;
    }
    if (active) { fault({ ...fitIdentity(data), type: 'fit-task-fault', code: 'busy' }); return; }
    // Freeze our own clone before the first yield, retaining -0 and full limits.
    try {
      const work = { request: freeze(structuredClone(data)), cancelled: false };
      active = work;
      void run(work);
    } catch { fault({ ...fitIdentity(data), type: 'fit-task-fault', code: 'runtime-error' }); }
  };
}
