import { analysisProbe, exponentialFit } from './analysis.mjs';
const cancelled = new Set();
const yieldTask = () => new Promise(resolve => setTimeout(resolve, 0));
self.postMessage({ kind: 'ready', noDOM: typeof document === 'undefined' });
self.onmessage = async ({ data }) => {
  if (data.kind === 'cancel') { cancelled.add(data.requestId); return; }
  const start = performance.now();
  try {
    if (data.kind === 'analysis') {
      self.postMessage({ kind: 'started', requestId: data.requestId });
      let iterations = 0, fit;
      const x = [0, .5, 1, 1.5, 2], y = x.map(t => 2 * Math.exp(.5 * t));
      // Реальні повторні нелінійні fit; тривалість контролюється стендом.
      while (performance.now() - start < data.duration) {
        const slice = performance.now();
        do { fit = exponentialFit(x, y); iterations++; } while (performance.now() - slice < 8);
        await yieldTask();
        if (cancelled.delete(data.requestId)) { self.postMessage({ ...data, status: 'cancelled', elapsed: performance.now() - start }); return; }
      }
      self.postMessage({ ...data, status: 'ok', fit, iterations, elapsed: performance.now() - start });
    }
    if (data.kind === 'analysis-probe') self.postMessage({ ...data, status: 'ok', result: analysisProbe(), elapsed: performance.now() - start });
    if (data.kind === 'hang') {
      self.postMessage({ kind: 'started', requestId: data.requestId });
      // Навмисний нескінченний цикл: лише watchdog у головному потоці та terminate()
      // можуть зупинити цей негативний сценарій. Cooperative cancel тут неможливий.
      for (;;) Math.sqrt(performance.now());
    }
  } catch (error) { self.postMessage({ ...data, status: 'error', error: error.message }); }
};
