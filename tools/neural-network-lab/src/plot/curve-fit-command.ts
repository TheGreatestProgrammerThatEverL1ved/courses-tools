import type { DocumentStore } from '../state/index.ts';
import { createFitScheduler } from '../workers/fit-scheduler.ts';
import type { FitSchedulerFailure } from '../workers/fit-scheduler.ts';
import { decodeFitEstimate, isFitSnapshot } from '../workers/fit-protocol.ts';
import type { FitOutcome, FitSnapshot } from '../workers/fit-protocol.ts';
import { freezeWire } from '../workers/protocol.ts';
import type { DocumentVersions } from '../workers/protocol.ts';
import type { ComputationPublication } from '../workers/scheduler.ts';
import { fitCurveViewport } from './fit-curve.ts';

export type CurveFitOptions = Pick<FitSnapshot, 'accuracy' | 'limits'>;
export type CurveFitState = Readonly<{ status: 'idle' | 'unavailable' | 'disposed' }>
  | Readonly<{ status: 'pending' | 'applied' | 'no-op' | 'cancelled'; intentId: string }>
  | Readonly<{ status: 'failed'; intentId: string; reason: string; outcome?: FitOutcome; failure?: FitSchedulerFailure }>;
export interface CurveFitTarget {
  readonly key: string;
  readonly publication: ComputationPublication;
  readonly versions: DocumentVersions;
  readonly snapshot: Omit<FitSnapshot, 'accuracy' | 'limits'>;
}
export interface CurveFitSessionOptions {
  /** Reads the actual plane size, including before ResizeObserver delivery. */
  readonly readExtent: () => Readonly<{ width: number; height: number }>;
  /** Ownership transfers to the session; never share this lane with another owner. */
  readonly createFitScheduler?: () => ReturnType<typeof createFitScheduler>;
}

/** Session-owned command. getTarget reads store/accepted publication/actual extent,
 * never React display. Parsing, preparation and bounds stay in the fit Worker. */
export function createCurveFitCommand(store: DocumentStore, getTarget: () => CurveFitTarget | undefined,
  factory: () => ReturnType<typeof createFitScheduler> = createFitScheduler) {
  let lane: ReturnType<typeof createFitScheduler> | undefined;
  let sequence = 0, disposed = false;
  let pending: { intentId: string; target: CurveFitTarget } | undefined;
  let state: CurveFitState = Object.freeze({ status: 'idle' });
  const listeners = new Set<() => void>();
  function publish(next: CurveFitState, expected = state): CurveFitState {
    const completion = freezeWire(next);
    // A completed operation may retain its outcome without replacing a newer
    // lifecycle state established synchronously by an observer.
    if (state !== expected || (disposed && next.status !== 'disposed')) return completion;
    state = completion;
    for (const listener of [...listeners]) {
      if (state !== completion) break;
      if (!listeners.has(listener)) continue;
      try { listener(); } catch { /* Observers cannot interrupt cancellation or commit. */ }
    }
    return completion;
  }
  function matches(target: CurveFitTarget) {
    const current = getTarget();
    return current?.key === target.key && current.publication === target.publication;
  }
  function cancel() {
    const old = pending;
    pending = undefined; // Fence intent before synchronous scheduler notifications.
    if (old) {
      const previous = state;
      lane?.cancel();
      return publish({ status: 'cancelled', intentId: old.intentId }, previous);
    }
    return state;
  }
  function revalidate() { if (pending && !matches(pending.target)) cancel(); }
  return {
    getSnapshot: () => state,
    subscribe(listener: () => void) {
      if (disposed) return () => {};
      listeners.add(listener); return () => { listeners.delete(listener); };
    },
    canFit: () => !disposed && !pending && !!getTarget(),
    revalidate, cancel,
    async execute(options: CurveFitOptions): Promise<CurveFitState> {
      const target = !disposed && !pending ? getTarget() : undefined;
      if (!target) return { status: disposed ? 'disposed' : 'unavailable' };
      const intentId = `curve-fit-${++sequence}`;
      const input = { ...target.snapshot, accuracy: options.accuracy, limits: options.limits };
      if (!isFitSnapshot(input)) return publish({ status: 'failed', intentId, reason: 'invalid-request' });
      const snapshot = freezeWire(structuredClone(input));
      const intent = { intentId, target };
      pending = intent;
      publish({ status: 'pending', intentId });
      // Subscribers may edit, cancel, retry or dispose synchronously.
      if (pending !== intent || !matches(target)) {
        if (pending === intent) cancel();
        return { status: 'cancelled', intentId };
      }
      lane ??= factory();
      const done = await lane.submit(snapshot, target.versions, intentId).completion;
      if (pending !== intent) return { status: 'cancelled', intentId };
      if (!matches(target)) { cancel(); return { status: 'cancelled', intentId }; }
      if (done.status !== 'current') {
        pending = undefined;
        return publish(done.status === 'error' ? { status: 'failed', intentId, reason: done.failure.code, failure: done.failure }
          : { status: 'cancelled', intentId });
      }
      // The owned scheduler has checked wire/session/request/intent/revisions and
      // the full captured snapshot (including limits). Only estimated reaches d.
      const p = done.publication;
      if (p.result.status !== 'estimated') {
        pending = undefined;
        return publish({ status: 'failed', intentId, reason: p.result.status, outcome: p.result });
      }
      const estimate = decodeFitEstimate(p.result, snapshot);
      const candidate = estimate && fitCurveViewport(snapshot.viewport, estimate, snapshot.extent,
        p.singleton ? { kind: 'singleton', value: p.singleton.value } : { kind: 'range' });
      // No await/observer notification between this final fence and the dispatch.
      if (!matches(target)) { cancel(); return { status: 'cancelled', intentId }; }
      pending = undefined;
      if (!candidate || candidate.status === 'numeric-failure' || candidate.status === 'not-estimated')
        return publish({ status: 'failed', intentId, reason: candidate?.status === 'numeric-failure' ? candidate.reason : 'invalid-estimate' });
      if (candidate.status === 'no-op') return publish({ status: 'no-op', intentId });
      const beforeCommit = state;
      const changed = store.dispatch({ type: 'set-viewport', viewport: candidate.viewport });
      return publish({ status: changed ? 'applied' : 'no-op', intentId }, beforeCommit);
    },
    restart() {
      if (disposed) return;
      const cancelled = cancel();
      if (disposed || state !== cancelled) return;
      lane?.restart(); publish({ status: 'idle' }, cancelled);
    },
    dispose() {
      if (disposed) return;
      disposed = true; pending = undefined; lane?.dispose();
      publish({ status: 'disposed' }); listeners.clear();
    },
  };
}
