import { MathfieldElement } from 'mathlive';
import { plotProbe } from './plot.mjs';
import { schedulingProbe } from './scheduling.mjs';
import { setupAccessibility } from './accessibility.mjs';
import { WorkerClient } from './worker-client.mjs';

MathfieldElement.fontsDirectory = '/fonts';
MathfieldElement.soundsDirectory = null;
// MathLive реєструє math-field; browser-check перевіряє фактичний customElements registry.
const field = new MathfieldElement();
field.className = 'math-input';
field.id = 'formula';
field.setAttribute('aria-labelledby', 'formula-label');
field.value = String.raw`\frac{x_1}{2}`;
field.mathVirtualKeyboardPolicy = 'manual';
document.querySelector('#formula-host').append(field);

const client = new WorkerClient(() => new Worker(new URL('./compute.worker.mjs', import.meta.url), { type: 'module' }));
const status = document.querySelector('#status');
let disposed = false, parseRevision = 0;
const showError = error => { if (!disposed) status.textContent = error.message; };
const request = data => client.request(data);
client.ready.catch(showError);

document.querySelector('#parse').onclick = async () => {
  const revision = ++parseRevision;
  try {
    const result = await request({ kind: 'parse', source: field.value });
    if (disposed || revision !== parseRevision) return;
    status.textContent = 'Обчислено';
    document.querySelector('#result').textContent = JSON.stringify(result, null, 2);
  } catch (error) {
    if (revision === parseRevision) showError(error);
  }
};

const experiment = window.e0 = { ready: client.ready, request, field };
experiment.accessibility = setupAccessibility(() => experiment.scheduling?.snapshot().latest ?? { weight: 5, activation: 'sigmoid' });
experiment.startScheduling = () => {
  if (disposed) throw new Error('experiment-disposed');
  // Справжнє закриття probe завершує також його pending promises.
  client.dispose();
  experiment.scheduling?.dispose();
  experiment.scheduling = schedulingProbe();
};
experiment.plotReady = request({ kind: 'geometry' }).then(({ geometry }) => {
  if (disposed) throw new Error('experiment-disposed');
  experiment.plot = plotProbe(geometry);
  return experiment.plot.snapshot();
});
experiment.plotReady.catch(showError);
for (const mode of ['cartesian', 'log', 'polar']) {
  document.querySelector(`#${mode}`).onclick = () => {
    if (disposed) return;
    if (experiment.plot) experiment.plot.setMode(mode);
    else status.textContent = 'Площина ще не готова';
  };
}
experiment.dispose = async () => {
  if (disposed) return;
  disposed = true;
  parseRevision++;
  client.dispose();
  experiment.scheduling?.dispose();
  experiment.plot?.dispose();
  await experiment.accessibility.dispose();
};
window.addEventListener('pagehide', () => { void experiment.dispose().catch(() => {}); }, { once: true });
