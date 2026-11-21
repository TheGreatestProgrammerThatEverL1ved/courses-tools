import {inspectionMatches} from './inspection-protocol.ts';
import type {InspectionOutcome} from '../math/analysis/inspection.ts';
import { drawableRows } from '../calculator/drawable.ts';
import { PLOT_LIMITS } from '../plot/sampling/contract.ts';
import {isOwnedNetwork} from '../network/model.ts';
import {
  networkFrameMatches, COMPUTE_PROTOCOL_VERSION, freezeWire, isComputeResponse, isComputeSnapshot,
  isDocumentVersions, isWireData, sameComputation,
} from './protocol.ts';
import type { ComputationMetadata, ComputeRequest, ComputeSnapshot, DocumentVersions, PlotGeometry } from './protocol.ts';
import type { CalculatorDocument, CalculatorResult } from '../calculator/dependencies.ts';
import type { ProbeWorker } from './readiness.ts';
import { samplingLimits } from '../plot/sampling/contract.ts';
import type { SamplingLimits } from '../plot/sampling/contract.ts';

export type SchedulerFailureCode = 'invalid-request' | 'constructor' | 'post-message' | 'worker-error'
  | 'message-error' | 'startup-timeout' | 'watchdog' | 'malformed-response' | 'runtime-error' | 'recovery-required';
export interface SchedulerFailure { readonly code: SchedulerFailureCode; readonly message: string }
export interface ComputationPublication {
  readonly metadata: ComputationMetadata;
  readonly sessionId: string;
  readonly result: CalculatorResult<CalculatorDocument>;
  readonly geometry?: PlotGeometry;
  readonly inspection?:InspectionOutcome;
  readonly network?: import('../network/compute.ts').NetworkFrame;
}
export type Completion = Readonly<{ status: 'current'; publication: ComputationPublication }>
  | Readonly<{ status: 'superseded' | 'cancelled' | 'restarted' | 'disposed'; metadata: ComputationMetadata }>
  | Readonly<{ status: 'error'; metadata: ComputationMetadata; failure: SchedulerFailure }>;
export type SchedulerState = Readonly<{ phase: 'idle' | 'disposed' }>
  | Readonly<{ phase: 'waiting'; metadata: ComputationMetadata; previous?: ComputationPublication; recovery?: SchedulerFailure }>
  | Readonly<{ phase: 'current'; publication: ComputationPublication }>
  | Readonly<{ phase: 'cancelled'; previous?: ComputationPublication }>
  | Readonly<{ phase: 'error'; failure: SchedulerFailure; metadata?: ComputationMetadata; previous?: ComputationPublication }>;
export interface ComputationTicket { readonly requestId: string; readonly completion: Promise<Completion> }
export interface SchedulerOptions {
  readonly createWorker?: () => ProbeWorker;
  readonly startupTimeoutMs?: number;
  readonly watchdogMs?: number;
  readonly maxAutomaticRestarts?: number;
}
export const SCHEDULER_LIMITS = Object.freeze({ startupTimeoutMs: 5000, watchdogMs: 2000, maxAutomaticRestarts: 1 });
interface Job {
  metadata: ComputationMetadata;
  snapshot?: ComputeSnapshot;
  settled: boolean;
  cancelRequested?: boolean;
  resolve: (completion: Completion) => void;
}
interface Session { id: string; worker: ProbeWorker; ready: boolean; cleanup: () => void }
let nextScheduler = 0;
function createComputeWorker(): ProbeWorker {
  return new Worker(new URL('./compute.worker.ts', import.meta.url), { type: 'module' });
}

/** One interactive lane. No parsing/evaluation, patch cache, or unbounded queue on the main thread. */
export function createComputationScheduler(options: SchedulerOptions = {}) {
  const factory = options.createWorker ?? createComputeWorker;
  const startupMs = options.startupTimeoutMs ?? SCHEDULER_LIMITS.startupTimeoutMs;
  const watchdogMs = options.watchdogMs ?? SCHEDULER_LIMITS.watchdogMs;
  const maxRestarts = options.maxAutomaticRestarts ?? SCHEDULER_LIMITS.maxAutomaticRestarts;
  if (![startupMs, watchdogMs].every(n => Number.isSafeInteger(n) && n > 0 && n <= 60_000)
    || !Number.isSafeInteger(maxRestarts) || maxRestarts < 0 || maxRestarts > 2) throw new RangeError('Некоректні запобіжники scheduler.');
  const schedulerId = ++nextScheduler;
  let requestSequence = 0, sessionSequence = 0, restarts = 0;
  let state: SchedulerState = Object.freeze({ phase: 'idle' });
  let session: Session | undefined;
  let active: Job | undefined, pending: Job | undefined, target: Job | undefined;
  let previous: ComputationPublication | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let failed = false, disposed = false;
  const listeners = new Set<() => void>();

  function publish(next: SchedulerState) {
    state = freezeWire(next);
    // Observer exceptions cannot strand a request or prevent cleanup.
    for (const listener of [...listeners]) {
      if (disposed) break;
      try { listener(); } catch { /* Subscription owns its exception handling. */ }
    }
  }
  function settle(job: Job | undefined, completion: Completion) {
    if (!job || job.settled) return;
    job.settled = true;
    job.resolve(freezeWire(completion));
  }
  function finish(job: Job | undefined, status: 'superseded' | 'cancelled' | 'restarted' | 'disposed') {
    if (job) settle(job, { status, metadata: job.metadata });
  }
  function stop() {
    clearTimeout(timer);
    timer = undefined;
    const old = session;
    session = undefined; // Fence callbacks before terminate/listener removal.
    old?.cleanup();
    old?.worker.terminate();
  }
  function fail(code: SchedulerFailureCode) {
    if (disposed || failed) return;
    const failure: SchedulerFailure = { code, message: `Фонові обчислення: ${code}. Можна повторити після restart().` };
    stop();
    active = undefined;
    // Only the latest still wanted full snapshot may survive a bounded restart.
    pending = target?.settled ? undefined : target;
    if (pending && restarts < maxRestarts) {
      restarts++;
      // No recursive constructor/postMessage failures; dispose/restart can fence this microtask.
      const generation = sessionSequence;
      queueMicrotask(() => {
        if (!disposed && !failed && generation === sessionSequence && target === pending && pending) start();
      });
      publish({ phase: 'waiting', metadata: pending.metadata, previous, recovery: failure });
    } else {
      failed = true;
      const metadata = target?.metadata;
      if (target) settle(target, { status: 'error', metadata: target.metadata, failure });
      pending = target = undefined;
      publish({ phase: 'error', metadata, failure, previous });
    }
  }
  function dispatch() {
    if (disposed || failed || !session?.ready || active || !pending) return;
    const job = pending;
    pending = undefined;
    active = job;
    const request: ComputeRequest = { type: 'evaluate', sessionId: session.id, ...job.metadata, snapshot: job.snapshot! };
    const current = session;
    timer = setTimeout(() => { if (session === current && active === job) fail('watchdog'); }, watchdogMs);
    try { current.worker.postMessage(request); }
    catch { fail('post-message'); }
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
        if (!isComputeResponse(data)) { fail('malformed-response'); return; }
        if (data.sessionId !== id) return;
        if (data.type === 'fault') {
          if (data.code === 'protocol-error') fail('malformed-response');
          else if (active && sameComputation(active.metadata, data)) fail('runtime-error');
          return;
        }
        if (data.type === 'ready') {
          if (current.ready) return; // Duplicate ready cannot clear an active watchdog.
          clearTimeout(timer);
          timer = undefined;
          current.ready = true;
          dispatch();
          return;
        }
        // Check identity BEFORE touching the slot/watchdog, including duplicate/out-of-order replies.
        if (!current.ready || !active || !sameComputation(active.metadata, data)) return;
        if (data.type === 'cancelled') {
          if (active === target && !active.settled) { fail('malformed-response'); return; }
          clearTimeout(timer); timer = undefined; active = undefined; dispatch(); return;
        }
        if (data.result.ok && (data.result.value.rows.length !== active.snapshot!.rows.length
          || data.result.value.rows.some((row, index) => row.id !== active!.snapshot!.rows[index].id
             || row.source !== active!.snapshot!.rows[index].source
             || row.preStatistics!==active!.snapshot!.rows[index].preStatistics
            || JSON.stringify([row.legacySyntax,row.parameterBounds,row.sliderBounds,row.shuffleOrders,row.randomSamples,row.connectPoints,row.featureBinding,row.tableCell,row.tableColumn,row.presentation])!==JSON.stringify([active!.snapshot!.rows[index].legacySyntax,active!.snapshot!.rows[index].parameterBounds,active!.snapshot!.rows[index].sliderBounds,active!.snapshot!.rows[index].shuffleOrders,active!.snapshot!.rows[index].randomSamples,active!.snapshot!.rows[index].connectPoints,active!.snapshot!.rows[index].featureBinding,active!.snapshot!.rows[index].tableCell,active!.snapshot!.rows[index].tableColumn,active!.snapshot!.rows[index].presentation])))) { fail('malformed-response'); return; }
        if(data.result.ok&&data.result.value.shuffleProposal&&(active.snapshot!.realizeShuffle===undefined||data.result.value.shuffleProposal.some(entry=>!active!.snapshot!.rows.some(row=>row.id===entry.rowId)))){fail('malformed-response');return;}
        if(data.result.ok&&data.result.value.randomProposal&&(active.snapshot!.realizeRandom===undefined||data.result.value.randomProposal.some(entry=>entry.rowId!==active!.snapshot!.realizeRandom))){fail('malformed-response');return;}
        if(!inspectionMatches(data.inspection,active.snapshot!.inspection)){fail('malformed-response');return;}
        if(!networkFrameMatches(data.network,active.snapshot!.network)){fail('malformed-response');return;}
        const plot = active.snapshot!.plot;
        const expected=plot?.automatic&&data.result.ok?drawableRows(data.result.value):plot?.curves??[];
        const overflow=!!plot?.automatic&&expected.length>PLOT_LIMITS.maxCurves;
        const curveInputs=overflow?[]:expected;
        if (plot ? !data.geometry || JSON.stringify(data.geometry.viewport)!==JSON.stringify(plot.viewport)
          || (Object.keys(data.geometry.limits) as (keyof SamplingLimits)[]).some(key => data.geometry!.limits[key] !== samplingLimits(plot.budget)[key])
          || data.geometry.automatic!==plot.automatic||!!data.geometry.diagnostic!==overflow
          || data.geometry.curves.length !== curveInputs.length || data.geometry.curves.some((curve, index) =>
            curve.id !== curveInputs[index].id || curve.source !== curveInputs[index].source)
          : data.geometry !== undefined) { fail('malformed-response'); return; }
        clearTimeout(timer);
        timer = undefined;
        const done = active;
        active = undefined;
        if (done === target && !done.settled) {
          const publication = freezeWire({ metadata: done.metadata, sessionId: id, result: data.result,
            ...(data.geometry ? { geometry: data.geometry } : {}),...(data.network?{network:data.network}:{}),...(data.inspection?{inspection:data.inspection}:{}) });
          previous = publication;
          target = undefined;
          settle(done, { status: 'current', publication });
          publish({ phase: 'current', publication });
        } else dispatch();
      };
      session = current;
      worker.addEventListener('message', onMessage);
      worker.addEventListener('error', onError);
      worker.addEventListener('messageerror', onMessageError);
      timer = setTimeout(() => { if (live()) fail('startup-timeout'); }, startupMs);
      try { worker.postMessage({ type: 'init', protocol: COMPUTE_PROTOCOL_VERSION, sessionId: id }); }
      catch { fail('post-message'); }
    } catch { fail('constructor'); }
  }
  function submit(snapshot: ComputeSnapshot, versions: DocumentVersions): ComputationTicket {
    const requestId = `${schedulerId}/${++requestSequence}`;
    // Invalid public data never invokes getters nor crosses the Worker boundary.
    let valid = false;
    let copiedSnapshot: ComputeSnapshot | undefined;
    let copiedVersions: DocumentVersions | undefined;
    try {
      if (isWireData(versions) && isDocumentVersions(versions) && isComputeSnapshot(snapshot)) {
        // The public envelope still receives both complete validations. Reuse
        // only our deeply immutable model; clone every caller-owned subtree.
        const owned=snapshot.network?.model&&isOwnedNetwork(snapshot.network.model)?snapshot.network.model:undefined;
        const cloned:ComputeSnapshot = structuredClone(owned?{...snapshot,network:{...snapshot.network!,model:undefined}}:snapshot);
        copiedSnapshot=owned?{...cloned,network:{...cloned.network!,model:owned}}:cloned;
        copiedVersions = structuredClone(versions);
        valid = isComputeSnapshot(copiedSnapshot) && isDocumentVersions(copiedVersions);
      }
    } catch { /* Uncloneable/proxy public inputs become controlled invalid-request outcomes. */ }
    const metadata: ComputationMetadata = freezeWire({
      ...(valid ? { documentEpoch: copiedVersions!.documentEpoch, mathRevision: copiedVersions!.mathRevision,
        inputRevision: copiedVersions!.inputRevision, viewportRevision: copiedVersions!.viewportRevision }
        : { documentEpoch: 0, mathRevision: 0, inputRevision: 0, viewportRevision: 0 }), requestId,
    });
    let resolve!: Job['resolve'];
    const completion = new Promise<Completion>(done => { resolve = done; });
    const job: Job = { metadata, resolve, settled: false };
    if (disposed) finish(job, 'disposed');
    else if (!valid || failed) {
      const failure: SchedulerFailure = { code: valid ? 'recovery-required' : 'invalid-request', message: 'Потрібен коректний snapshot і доступний scheduler; після відмови викличте restart().' };
      settle(job, { status: 'error', metadata, failure });
      // Invalid input also fences older computations: it cannot restore an old state.
      if (!valid) {
        finish(active, 'superseded'); finish(pending, 'superseded');
        target = pending = undefined;
        stop(); active = undefined;
      }
      publish({ phase: 'error', metadata, failure, previous });
    } else {
      job.snapshot = freezeWire(copiedSnapshot!);
      finish(active, 'superseded');
      finish(pending, 'superseded');
      target = pending = job;
      if (previous?.metadata.documentEpoch !== metadata.documentEpoch) previous = undefined;
      publish({ phase: 'waiting', metadata, previous });
      // Cooperative supersession frees a yielding sampler without restarting
      // its Worker. Explicit cancel still uses terminate for hard interruption.
      if (active?.snapshot?.plot && session?.ready && !active.cancelRequested) {
        active.cancelRequested = true;
        try { session.worker.postMessage({ type: 'cancel', sessionId: session.id, ...active.metadata }); }
        catch { fail('post-message'); }
      }
      dispatch();
      start();
    }
    return Object.freeze({ requestId, completion });
  }
  function clear(status: 'cancelled' | 'restarted' | 'disposed') {
    finish(active, status); finish(pending, status);
    active = pending = target = undefined;
    sessionSequence++; // Fence queued automatic recovery as well as Worker callbacks.
    stop();
  }
  return Object.freeze({
    submit,
    getSnapshot: (): SchedulerState => state,
    subscribe(listener: () => void) {
      if (disposed) return () => {};
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    cancel() {
      if (disposed) return;
      clear('cancelled');
      publish({ phase: 'cancelled', previous });
    },
    restart() {
      if (disposed) return;
      clear('restarted'); failed = false; previous = undefined;
      publish({ phase: 'idle' });
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      clear('disposed'); previous = undefined; listeners.clear();
      state = Object.freeze({ phase: 'disposed' });
    },
  });
}
