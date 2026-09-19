import { MathfieldElement } from 'mathlive';
import { plotProbe } from './plot.mjs';
import { schedulingProbe } from './scheduling.mjs';
import { setupAccessibility } from './accessibility.mjs';
MathfieldElement.fontsDirectory = '/fonts';
MathfieldElement.soundsDirectory = null;
const field = new MathfieldElement();
field.id = 'formula';
field.setAttribute('aria-labelledby', 'formula-label');
field.value = String.raw`\frac{x_1}{2}`;
field.mathVirtualKeyboardPolicy = 'manual';
document.querySelector('#formula-host').append(field);
const worker = new Worker(new URL('./compute.worker.mjs', import.meta.url), { type: 'module' });
let requestId = 0;
const pending = new Map();
const ready = new Promise(resolve => worker.addEventListener('message', ({ data }) => {
  if (data.kind === 'ready') resolve(data);
}));
worker.addEventListener('message', ({ data }) => {
  const resolve = pending.get(data.requestId);
  if (resolve) { pending.delete(data.requestId); resolve(data); }
});
async function request(data) {
  await ready;
  const id = ++requestId;
  return new Promise(resolve => { pending.set(id, resolve); worker.postMessage({ ...data, requestId: id }); });
}
document.querySelector('#parse').onclick = async () => {
  const result = await request({ kind: 'parse', source: field.value });
  document.querySelector('#status').textContent = result.error ?? 'Обчислено';
  document.querySelector('#result').textContent = JSON.stringify(result, null, 2);
};
window.e0 = { ready, request, field };
window.e0.accessibility = setupAccessibility(() => window.e0.scheduling?.snapshot().latest ?? {weight:5,activation:'sigmoid'});
window.e0.startScheduling = () => { worker.terminate(); window.e0.scheduling = schedulingProbe(); };
window.e0.plotReady = request({ kind: 'geometry' }).then(({ geometry }) => {
  const plot = plotProbe(geometry); window.e0.plot = plot; return plot.snapshot();
});
for (const mode of ['cartesian', 'log', 'polar']) document.querySelector(`#${mode}`).onclick = () => window.e0.plot.setMode(mode);
