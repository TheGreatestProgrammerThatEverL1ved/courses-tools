import { engine, parserProbe, rawParse, guarded, network } from './math.mjs';
import { geometryProbe } from './geometry.mjs';
const ce = engine();
self.postMessage({ kind: 'ready', noDOM: typeof document === 'undefined' });
self.onmessage = ({ data }) => {
  try {
    if (data.kind === 'geometry') self.postMessage({ ...data, geometry: geometryProbe() });
    if (data.kind === 'probe') self.postMessage({ ...data, rows: parserProbe(), noDOM: typeof document === 'undefined' });
    if (data.kind === 'parse') {
      const raw = rawParse(ce, data.source);
      self.postMessage({ ...data, raw, value: guarded(ce, raw, { x_1: 6, x: 2 }).json });
    }
    if (data.kind === 'network') {
      const started = performance.now();
      const values = network(data.x, data), xs = new Float64Array(1025), ys = new Float64Array(1025);
      for (let i = 0; i <= 1024; i++) { xs[i] = -4 + i / 128; ys[i] = network(xs[i], data).y; }
      const response = { ...data, status: 'ok', values, geometry: { x: xs, y: ys },
        formula: `${data.weight}*x-5`, point: [data.x, values.y], elapsed: performance.now() - started };
      const publish = () => self.postMessage(response);
      // Відкладене повторне повідомлення перевіряє stale gate реального Worker.
      if (data.delay) setTimeout(publish, data.delay); else publish();
      if (data.replayDelay) setTimeout(publish, data.replayDelay);
    }
  } catch (error) { self.postMessage({ ...data, status:'error', error: error.message }); }
};
