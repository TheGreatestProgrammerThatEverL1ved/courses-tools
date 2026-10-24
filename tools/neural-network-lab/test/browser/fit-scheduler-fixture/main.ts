import { createFitScheduler } from '../../../src/workers/fit-scheduler.ts';
import type { FitCompletion, FitSchedulerOptions } from '../../../src/workers/fit-scheduler.ts';
import { createFitWorker } from '../../../src/workers/fit-worker.ts';
import type { FitSnapshot } from '../../../src/workers/fit-protocol.ts';
import { createComputationScheduler } from '../../../src/workers/scheduler.ts';
import type { Completion } from '../../../src/workers/scheduler.ts';
import type { DocumentVersions } from '../../../src/workers/protocol.ts';

interface Record {
  terminated: boolean; listeners: number; requests: unknown[]; responses: unknown[];
  events: { direction: 'in' | 'out'; type: string; requestId?: string }[];
}
const records: Record[] = [];
const saved: { listener: EventListenerOrEventListenerObject; event: Event }[] = [];
const started: string[] = [];
const completions: { [id: string]: Promise<FitCompletion> } = {};
const publications: string[] = [];
let scheduler: ReturnType<typeof createFitScheduler>;
let interactive: ReturnType<typeof createComputationScheduler> | undefined;
let interactiveCompletion: Promise<Completion> | undefined;
let release: (() => void) | undefined;
let clicks = 0;
document.querySelector('#heartbeat')!.addEventListener('click', () => {
  document.querySelector('#clicks')!.textContent = String(++clicks);
});
const api = {
  records, started, completions, publications,
  create(mode = 'production', options: Omit<FitSchedulerOptions, 'createWorker'> = {}) {
    scheduler?.dispose();
    let count = 0;
    const createWorker = () => {
      const useFixture = mode !== 'production' && (count === 0 || mode === 'always-hang' || (mode === 'hang-twice' && count < 2));
      count++;
      const worker = useFixture
        ? new Worker(new URL('./adversarial.worker.ts', import.meta.url), { type: 'module', name: mode }) : createFitWorker();
      const record: Record = { terminated: false, listeners: 0, requests: [], responses: [], events: [] }; records.push(record);
      const nativeAdd = worker.addEventListener.bind(worker), nativeRemove = worker.removeEventListener.bind(worker);
      const post = worker.postMessage.bind(worker), terminate = worker.terminate.bind(worker);
      const wrappers = new Map<EventListenerOrEventListenerObject, EventListener>();
      release = () => post({ type: 'fixture-release' });
      worker.addEventListener = ((type: string, listener: EventListenerOrEventListenerObject) => {
        record.listeners++;
        const wrapper: EventListener = event => {
          if (listener !== observer) saved.push({ listener, event });
          if (typeof listener === 'function') listener(event); else listener.handleEvent(event);
        };
        wrappers.set(listener, wrapper); nativeAdd(type, wrapper);
      }) as typeof worker.addEventListener;
      worker.removeEventListener = ((type: string, listener: EventListenerOrEventListenerObject) => {
        const wrapper = wrappers.get(listener);
        if (wrapper) { record.listeners--; wrappers.delete(listener); nativeRemove(type, wrapper); }
      }) as typeof worker.removeEventListener;
      const observer = (event: MessageEvent) => {
        if (event.data?.type === 'fixture-started') { started.push(event.data.requestId); event.stopImmediatePropagation(); }
        else {
          record.responses.push(event.data);
          record.events.push({ direction: 'in', type: event.data?.type, requestId: event.data?.requestId });
        }
      };
      worker.addEventListener('message', observer);
      worker.postMessage = ((message: { type: string; requestId?: string }) => {
        record.requests.push(structuredClone(message));
        record.events.push({ direction: 'out', type: message.type, requestId: message.requestId }); post(message);
      }) as typeof worker.postMessage;
      worker.terminate = () => { worker.removeEventListener('message', observer); record.terminated = true; terminate(); };
      return worker;
    };
    scheduler = createFitScheduler(mode === 'default' ? options : { ...options, createWorker });
    scheduler.subscribe(() => { const s = scheduler.getSnapshot(); if (s.phase === 'current') publications.push(s.publication.requestId); });
  },
  submit(snapshot: FitSnapshot, versions: DocumentVersions, intentId: string) {
    const ticket = scheduler.submit(snapshot, versions, intentId);
    completions[ticket.requestId] = ticket.completion; return ticket.requestId;
  },
  cancel: () => scheduler.cancel(), restart: () => scheduler.restart(),
  dispose: () => { scheduler.dispose(); interactive?.dispose(); interactive = undefined; },
  state: () => scheduler.getSnapshot(),
  release: () => release?.(),
  replay() {
    for (const { listener, event } of [...saved]) {
      if (typeof listener === 'function') listener(event); else listener.handleEvent(event);
    }
  },
  interactive(a: number) {
    interactive ??= createComputationScheduler();
    interactiveCompletion = interactive.submit({ rows: [{ id: 'a', source: `a=${a}` }, { id: 'call', source: '3^2+a' }] },
      { documentEpoch: 1, mathRevision: a, inputRevision: 0, viewportRevision: 0 }).completion;
  },
  interactiveState: () => interactive?.getSnapshot(), interactiveResult: () => interactiveCompletion,
};
Object.assign(window, { __fitScheduler: api });
declare global { interface Window { __fitScheduler: typeof api } }
