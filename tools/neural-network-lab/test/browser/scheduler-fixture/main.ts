import { createComputationScheduler } from '../../../src/workers/scheduler.ts';
import type { Completion, ComputationPublication, SchedulerOptions } from '../../../src/workers/scheduler.ts';
import type { ComputeSnapshot, DocumentVersions } from '../../../src/workers/protocol.ts';

import type { SamplingTimingReport } from './sampling-timing.ts';

const records: { diagnostics: SamplingTimingReport[]; terminated: boolean; listeners: number; requests: unknown[]; responses: unknown[] }[] = [];
const saved: { listener: EventListener; event: Event }[] = [];
const started: string[] = [];
let release: (() => void) | undefined;
let scheduler: ReturnType<typeof createComputationScheduler>;
let unsubscribe: (() => void) | undefined;
let clicks = 0;
document.querySelector('#heartbeat')!.addEventListener('click', () => {
  document.querySelector('#clicks')!.textContent = String(++clicks);
});
const completions: Record<string, Promise<Completion>> = {};
const publications: ComputationPublication[] = [];
const api = {
  records, started, completions, publications,
  create(mode = 'production', options: Omit<SchedulerOptions, 'createWorker'> = {}) {
    unsubscribe?.(); scheduler?.dispose();
    let count = 0;
    const createWorker = () => {
      const first = count++ === 0;
      const useFixture = mode !== 'production' && (first || mode === 'always-hang' || (mode === 'hang-twice' && count <= 2));
      const worker = useFixture
        ? new Worker(new URL(`./adversarial.worker.ts`, import.meta.url), { type: 'module', name: mode })
        : new Worker(new URL('../../../src/workers/compute.worker.ts', import.meta.url), { type: 'module' });
      const record = { diagnostics: [] as SamplingTimingReport[], terminated: false, listeners: 0, requests: [] as unknown[], responses: [] as unknown[] };
      records.push(record);
      const nativeAdd = worker.addEventListener.bind(worker);
      const nativeRemove = worker.removeEventListener.bind(worker);
      const post = worker.postMessage.bind(worker), terminate = worker.terminate.bind(worker);
      release = () => post({ type: 'fixture-release' });
      nativeAdd('message', event => {
        if (event.data?.type === 'sampling-diagnostic') {
          if (record.diagnostics.length < 1) record.diagnostics.push(event.data.timing);
          event.stopImmediatePropagation();
        } else if (event.data?.type === 'fixture-started') {
          started.push(event.data.requestId); event.stopImmediatePropagation();
        } else record.responses.push(event.data);
      });
      // Hold actual browser events/listeners to replay already queued callbacks after terminate.
      const wrappers = new Map<EventListenerOrEventListenerObject, EventListener>();
      worker.addEventListener = ((type: string, listener: EventListenerOrEventListenerObject) => {
        record.listeners++;
        const wrapper: EventListener = event => {
          if (type === 'message' && typeof listener === 'function') saved.push({ listener, event });
          if (typeof listener === 'function') listener(event); else listener.handleEvent(event);
        };
        wrappers.set(listener, wrapper); nativeAdd(type, wrapper);
      }) as typeof worker.addEventListener;
      worker.removeEventListener = ((type: string, listener: EventListenerOrEventListenerObject) => {
        const wrapper = wrappers.get(listener);
        if (wrapper) { record.listeners--; wrappers.delete(listener); nativeRemove(type, wrapper); }
      }) as typeof worker.removeEventListener;
      worker.postMessage = ((message: unknown) => { record.requests.push(message); post(message); }) as typeof worker.postMessage;
      worker.terminate = () => { record.terminated = true; terminate(); };
      return worker;
    };
    // Exercise the default factory too: it must be bundled by Vite as a module Worker.
    scheduler = createComputationScheduler(mode === 'default' ? options : { ...options, createWorker });
    unsubscribe = scheduler.subscribe(() => {
      const state = scheduler.getSnapshot();
      if (state.phase === 'current') publications.push(state.publication);
    });
  },
  submit(snapshot: ComputeSnapshot, versions: DocumentVersions) {
    const ticket = scheduler.submit(snapshot, versions);
    completions[ticket.requestId] = ticket.completion;
    return ticket.requestId;
  },
  cancel: () => scheduler.cancel(), restart: () => scheduler.restart(), dispose: () => scheduler.dispose(),
  state: () => scheduler.getSnapshot(),
  replayRetired() { for (const { listener, event } of [...saved]) listener(event); },
  release: () => release?.(),
};
declare global { interface Window { __compute: typeof api } }
window.__compute = api;
