import { Lane } from './scheduler.mjs';

export function schedulingProbe() {
  let revision = 0, epoch = 1, latest = null, analysisResult = null;
  const frames = [], analysisEvents = [], paintLatencies = [];
  const display = document.querySelector('#network-result');
  const compute = new Lane(() => new Worker(new URL('./compute.worker.mjs', import.meta.url), { type: 'module' }), data => {
    if (data.status !== 'ok') return;
    latest = data;
    const drawn = window.e0.plot.renderNetwork(data);
    const frame = { ...data, geometry: undefined, drawn, publishedAt: performance.now(), analysisPending: !analysisResult,
      // Точка x=2 є 768-м sample від -4 з кроком 1/128.
      sampleAtInput: data.geometry.y[768] };
    frames.push(frame);
    // Один синхронний commit групи формули/чисел/точки/кривої.
    display.textContent = JSON.stringify(frame);
    display.dataset.revision = data.revision;
    display.dataset.status = 'current';
    window.e0.accessibility.update();
  });
  const analysis = new Lane(() => new Worker(new URL('./analysis.worker.mjs', import.meta.url), { type: 'module' }), data => {
    analysisEvents.push(data); if (data.status === 'ok') analysisResult = data;
    document.querySelector('#analysis-status').textContent = data.status;
  }, 10000);
  const input = document.querySelector('#weight');
  input.oninput = () => {
    const t = performance.now();
    display.dataset.status = 'updating';
    compute.submit({ kind: 'network', documentEpoch: epoch, revision: ++revision, x: 2, weight: Number(input.value), activation: 'sigmoid' });
    requestAnimationFrame(() => paintLatencies.push(performance.now() - t));
  };
  return { compute, analysis, frames, analysisEvents, paintLatencies,
    changeEpoch: () => ++epoch,
    snapshot: () => ({ latest, frames, analysisEvents, paintLatencies, computeStats: compute.stats, analysisStats: analysis.stats,
      active: !!compute.active, pending: !!compute.pending, analysisActive: !!analysis.active }),
    dispose: () => { compute.dispose(); analysis.dispose(); } };
}
