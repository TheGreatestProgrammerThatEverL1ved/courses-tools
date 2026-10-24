import { createFitWorker } from '../../../src/workers/fit-worker.ts';
import { isFitWorkerResponse } from '../../../src/workers/fit-worker-protocol.ts';

let worker: Worker | undefined;
let listeners: { message: (event: MessageEvent<unknown>) => void; messageerror: () => void; error: () => void } | undefined;
const records: { terminated: boolean; listeners: number; errors: number; valid: boolean; messages: unknown[] }[] = [];
function dispose() {
  if (!worker || !listeners) return;
  worker.removeEventListener('message', listeners.message);
  worker.removeEventListener('messageerror', listeners.messageerror);
  worker.removeEventListener('error', listeners.error);
  worker.terminate(); worker = undefined; listeners = undefined;
  const record = records.at(-1)!; record.terminated = true; record.listeners = 0;
}
const api = {
  records,
  create() {
    dispose();
    worker = createFitWorker();
    const record = { terminated: false, listeners: 3, errors: 0, valid: true, messages: [] as unknown[] };
    records.push(record);
    listeners = { message: event => { record.valid &&= isFitWorkerResponse(event.data); record.messages.push(event.data); },
      messageerror: () => { record.errors++; }, error: () => { record.errors++; } };
    worker.addEventListener('message', listeners.message);
    worker.addEventListener('messageerror', listeners.messageerror);
    worker.addEventListener('error', listeners.error);
  },
  send(message: unknown) { worker!.postMessage(message); },
  dispose,
};
Object.assign(window, { __fit: api });
document.getElementById('heartbeat')!.onclick = () => {
  const clicks = document.getElementById('clicks')!; clicks.textContent = String(Number(clicks.textContent) + 1);
};
declare global { interface Window { __fit: typeof api } }
