/** Bare transport factory; no scheduler, store, automatic retry or publication. */
export function createFitWorker(): Worker {
  return new Worker(new URL('./fit.worker.ts', import.meta.url), { type: 'module' });
}
