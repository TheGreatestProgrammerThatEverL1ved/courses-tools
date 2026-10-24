import { FIT_PROTOCOL_VERSION, isFitInput, matchesFitRequest } from './fit-protocol.ts';
import type { FitRequest, FitResult, FitSnapshot } from './fit-protocol.ts';
import { fitIdentity, isFitWorkerResponse, sameFitJob } from './fit-worker-protocol.ts';
import { createFitWorker } from './fit-worker.ts';
import { freezeWire, isDocumentVersions, isWireData } from './protocol.ts';
import type { ComputationMetadata, DocumentVersions } from './protocol.ts';
import type { ProbeWorker } from './readiness.ts';
import { SCHEDULER_LIMITS } from './scheduler.ts';
import type { SchedulerFailureCode, SchedulerOptions } from './scheduler.ts';

export type FitMetadata = ComputationMetadata & Readonly<{ intentId: string }>;
export interface FitSchedulerFailure {
  readonly code: SchedulerFailureCode | 'startup-error' | 'worker-busy';
  readonly message: string;
}
export type FitCompletion = Readonly<{ status: 'current'; publication: FitResult }>
  | Readonly<{ status: 'superseded' | 'cancelled' | 'restarted' | 'disposed'; metadata: FitMetadata }>
  | Readonly<{ status: 'error'; metadata: FitMetadata; failure: FitSchedulerFailure }>;
export type FitSchedulerState = Readonly<{ phase: 'idle' | 'cancelled' | 'disposed' }>
  | Readonly<{ phase: 'waiting'; metadata: FitMetadata; recovery?: FitSchedulerFailure }>
  | Readonly<{ phase: 'current'; publication: FitResult }>
  | Readonly<{ phase: 'error'; failure: FitSchedulerFailure; metadata?: FitMetadata }>;
export interface FitTicket { readonly requestId: string; readonly completion: Promise<FitCompletion> }
export type FitSchedulerOptions = SchedulerOptions;
interface Job {
  readonly metadata: FitMetadata;
  readonly snapshot?: FitSnapshot;
  settled: boolean;
  readonly resolve: (completion: FitCompletion) => void;
}
interface Work { readonly job: Job; readonly request: FitRequest; cancelRequested: boolean }
interface Session { readonly id: string; readonly worker: ProbeWorker; ready: boolean; readonly cleanup: () => void }
let nextScheduler = 0;

/** Independent fit lane: no interactive publication, meter, maths or document writes. */
export function createFitScheduler(options: FitSchedulerOptions = {}) {
  const factory = options.createWorker ?? createFitWorker;
  const startupMs = options.startupTimeoutMs ?? SCHEDULER_LIMITS.startupTimeoutMs;
  const watchdogMs = options.watchdogMs ?? SCHEDULER_LIMITS.watchdogMs;
  const maxRestarts = options.maxAutomaticRestarts ?? SCHEDULER_LIMITS.maxAutomaticRestarts;
  if (![startupMs, watchdogMs].every(n => Number.isSafeInteger(n) && n > 0 && n <= 60_000)
    || !Number.isSafeInteger(maxRestarts) || maxRestarts < 0 || maxRestarts > 2) throw new RangeError('Некоректні запобіжники fit scheduler.');
  const schedulerId = `fit-${++nextScheduler}`;
  let requestSequence = 0, sessionSequence = 0, generation = 0, restarts = 0;
  let state: FitSchedulerState = Object.freeze({ phase: 'idle' });
  let session: Session | undefined, active: Work | undefined, pending: Job | undefined, target: Job | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timerGeneration = 0;
  let failed = false, disposed = false;
  const listeners = new Set<() => void>();

  function publish(next: FitSchedulerState) {
    state = freezeWire(next);
    for (const listener of [...listeners]) {
      if (disposed) break;
      try { listener(); } catch { /* Observers cannot strand a ticket or prevent cleanup. */ }
    }
  }
  function settle(job: Job | undefined, completion: FitCompletion) {
    if (!job || job.settled) return;
    job.settled = true;
    job.resolve(freezeWire(completion));
  }
  function finish(job: Job | undefined, status: 'superseded' | 'cancelled' | 'restarted' | 'disposed') {
    if (job) settle(job, { status, metadata: job.metadata });
  }
  function disarm() {
    timerGeneration++;
    clearTimeout(timer); timer = undefined;
  }
  function arm(ms: number, code: 'startup-timeout' | 'watchdog') {
    disarm();
    const token = timerGeneration;
    timer = setTimeout(() => { if (!disposed && token === timerGeneration) fail(code); }, ms);
  }
  function stop() {
    generation++; disarm();
    const old = session;
    session = undefined; // Fence queued browser callbacks before removing listeners/terminating.
    old?.cleanup(); old?.worker.terminate();
  }
  function fail(code: FitSchedulerFailure['code']) {
    if (disposed || failed) return;
    const failure = { code, message: `Fit-обчислення: ${code}. Можна повторити після restart().` };
    stop(); active = undefined;
    pending = target?.settled ? undefined : target;
    if (pending && restarts < maxRestarts) {
      restarts++;
      const token = generation;
      queueMicrotask(() => { if (!disposed && !failed && token === generation) pump(); });
      publish({ phase: 'waiting', metadata: pending.metadata, recovery: failure });
    } else {
      failed = true;
      const metadata = target?.metadata;
      if (target) settle(target, { status: 'error', metadata: target.metadata, failure });
      pending = target = undefined;
      publish({ phase: 'error', failure, ...(metadata ? { metadata } : {}) });
    }
  }
  function dispatch() {
    if (disposed || failed || !session?.ready || active || !pending) return;
    const job = pending, current = session;
    pending = undefined;
    const request: FitRequest = freezeWire({ type: 'fit-request', protocol: FIT_PROTOCOL_VERSION, purpose: 'fit',
      sessionId: current.id, ...job.metadata, snapshot: job.snapshot! });
    const work: Work = { job, request, cancelRequested: false };
    active = work;
    arm(watchdogMs, 'watchdog');
    try { current.worker.postMessage(request); }
    catch { if (session === current && active === work) fail('post-message'); }
  }
  function start() {
    if (disposed || failed || session || !pending) return;
    const id = `${schedulerId}:${++sessionSequence}`;
    try {
      const worker = factory();
      const current: Session = { id, worker, ready: false, cleanup: () => {
        worker.removeEventListener('message', onMessage);
        worker.removeEventListener('error', onError);
        worker.removeEventListener('messageerror', onMessageError);
      } };
      const live = () => !disposed && session === current;
      const onError = (event: Event) => { event.preventDefault(); if (live()) fail('worker-error'); };
      const onMessageError = () => { if (live()) fail('message-error'); };
      const onMessage = (event: Event) => {
        if (!live()) return;
        const data: unknown = (event as MessageEvent<unknown>).data;
        // A well-formed foreign lane cannot acknowledge or fail fit work.
        if (isWireData(data) && data && typeof data === 'object' && !Array.isArray(data)
          && 'purpose' in data && typeof data.purpose === 'string' && data.purpose !== 'fit') return;
        if (!isFitWorkerResponse(data)) { fail('malformed-response'); return; }
        if (data.sessionId !== id) return;
        if (data.type === 'fit-fault') { fail(data.code === 'startup-error' ? 'startup-error' : 'malformed-response'); return; }
        if (data.type === 'fit-ready') {
          if (current.ready) return;
          disarm(); current.ready = true; dispatch(); return;
        }
        // Full identity before any timer/slot mutation, including ack and task faults.
        const work = active;
        if (!current.ready || !work || !sameFitJob(data, work.request)) return;
        if (data.type === 'fit-task-fault') { fail(data.code === 'busy' ? 'worker-busy' : 'runtime-error'); return; }
        if (data.type === 'fit-cancelled') {
          // Settled/superseded alone is NOT evidence that cancel was actually sent.
          if (!work.cancelRequested) return;
          disarm(); active = undefined; pump(); return;
        }
        if (!matchesFitRequest(data, work.request)) { fail('malformed-response'); return; }
        disarm(); active = undefined;
        if (work.job === target && !work.job.settled) {
          const publication = freezeWire(data);
          target = undefined;
          settle(work.job, { status: 'current', publication });
          publish({ phase: 'current', publication });
        } else pump();
      };
      session = current;
      worker.addEventListener('message', onMessage);
      worker.addEventListener('error', onError);
      worker.addEventListener('messageerror', onMessageError);
      arm(startupMs, 'startup-timeout');
      try { worker.postMessage({ type: 'fit-init', protocol: FIT_PROTOCOL_VERSION, purpose: 'fit', sessionId: id }); }
      catch { if (live()) fail('post-message'); }
    } catch { fail('constructor'); }
  }
  function pump() {
    if (disposed || failed) return;
    const work = active, current = session;
    if (work && work.job !== target && current?.ready && !work.cancelRequested) {
      work.cancelRequested = true;
      try { current.worker.postMessage({ ...fitIdentity(work.request), type: 'fit-cancel' }); }
      catch { if (session === current && active === work) fail('post-message'); }
    }
    dispatch(); start();
  }
  function clear(status: 'superseded' | 'cancelled' | 'restarted' | 'disposed') {
    finish(active?.job, status); finish(pending, status);
    active = pending = target = undefined;
    stop();
  }
  function submit(snapshot: FitSnapshot, versions: DocumentVersions, intentId: string): FitTicket {
    const requestId = `${schedulerId}/${++requestSequence}`;
    let copied: FitRequest | undefined;
    try {
      if (isWireData(versions) && isDocumentVersions(versions)) {
        const request = { type: 'fit-request', protocol: FIT_PROTOCOL_VERSION, purpose: 'fit', sessionId: 'pending',
          requestId, intentId, documentEpoch: versions.documentEpoch, mathRevision: versions.mathRevision,
          inputRevision: versions.inputRevision, viewportRevision: versions.viewportRevision, snapshot };
        if (isFitInput(request)) {
          const clone = structuredClone(request);
          if (isFitInput(clone) && clone.type === 'fit-request') copied = freezeWire(clone);
        }
      }
    } catch { /* Proxies, accessors and uncloneable inputs become explicit invalid-request. */ }
    const metadata: FitMetadata = freezeWire({ requestId, intentId: copied?.intentId ?? 'invalid',
      documentEpoch: copied?.documentEpoch ?? 0, mathRevision: copied?.mathRevision ?? 0,
      inputRevision: copied?.inputRevision ?? 0, viewportRevision: copied?.viewportRevision ?? 0 });
    let resolve!: Job['resolve'];
    const completion = new Promise<FitCompletion>(done => { resolve = done; });
    const job: Job = { metadata, snapshot: copied?.snapshot, resolve, settled: false };
    if (disposed) finish(job, 'disposed');
    else if (!copied || failed) {
      const failure: FitSchedulerFailure = { code: copied ? 'recovery-required' : 'invalid-request',
        message: 'Потрібен коректний fit snapshot та доступний scheduler; після відмови викличте restart().' };
      settle(job, { status: 'error', metadata, failure });
      if (!copied) clear('superseded');
      publish({ phase: 'error', metadata, failure });
    } else {
      finish(active?.job, 'superseded'); finish(pending, 'superseded');
      target = pending = job;
      publish({ phase: 'waiting', metadata });
      // Re-read all slots after observers: they may submit/cancel/restart/dispose.
      pump();
    }
    return Object.freeze({ requestId, completion });
  }
  return Object.freeze({
    submit,
    getSnapshot: (): FitSchedulerState => state,
    subscribe(listener: () => void) {
      if (disposed) return () => {};
      listeners.add(listener); return () => { listeners.delete(listener); };
    },
    cancel() { if (!disposed) { clear('cancelled'); publish({ phase: 'cancelled' }); } },
    restart() { if (!disposed) { clear('restarted'); failed = false; publish({ phase: 'idle' }); } },
    dispose() {
      if (disposed) return;
      disposed = true; clear('disposed'); listeners.clear(); state = Object.freeze({ phase: 'disposed' });
    },
  });
}
