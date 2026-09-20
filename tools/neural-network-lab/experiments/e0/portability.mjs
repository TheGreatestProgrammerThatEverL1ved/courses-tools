import { limits } from './persistence.mjs';
import { network } from './network-fixture.mjs';
import { WorkerClient } from './worker-client.mjs';

const client = new WorkerClient(() => new Worker(new URL('./persistence.worker.mjs', import.meta.url), { type: 'module' }));
const status = document.querySelector('#status');
let current = null, epoch = 0, generation = 0, historyCount = 0, lastMetrics = null;
let disposed = false, urls = [], rejectDisposed;
const ownedURLs = new Set(), downloadTimers = new Set();
const counters = { created: 0, revoked: 0, commits: 0 };
const ended = new Promise((_, reject) => { rejectDisposed = reject; });
ended.catch(() => {});
client.ready.catch(error => { if (!disposed) status.textContent = error.message; });

function createURL(blob) {
  const url = URL.createObjectURL(blob);
  ownedURLs.add(url);
  counters.created++;
  return url;
}
function revokeURL(url) {
  if (!ownedURLs.delete(url)) return;
  URL.revokeObjectURL(url);
  counters.revoked++;
}
function requireActive() {
  if (disposed) throw new Error('session-disposed');
}
function requireCurrent(ticket) {
  requireActive();
  if (ticket !== generation) throw new Error('stale-import');
}
function presentation(candidate) {
  const document = candidate.document;
  const weight = document.network.parameters.find(parameter => parameter.id === 'w1').value;
  return {
    weight,
    source: document.items.find(item => item.id === 'f').source,
    summary: JSON.stringify({ title: candidate.metadata.title, weight, y: network(2, { weight }).y,
      random: document.stochasticValues, note: document.items.find(item => item.id === 'note').text,
      paused: !document.interaction.toneSettings.playing })
  };
}
function render(view = presentation(current)) {
  document.querySelector('#weight').value = view.weight;
  document.querySelector('#source').value = view.source;
  document.querySelector('#summary').textContent = view.summary;
  for (const selector of ['#export', '#weight', '#source']) document.querySelector(selector).disabled = false;
}
async function decodeImage(image) {
  let timer;
  try {
    await Promise.race([image.decode(), ended, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('image-decode-timeout')), 5000);
    })]);
  } finally {
    clearTimeout(timer);
  }
}

async function importFile(file) {
  requireActive();
  if (!file) return { cancelled: true };
  // Кожен вибраний файл заміщує попередню спробу, навіть якщо одразу завеликий.
  const ticket = ++generation, candidateURLs = [];
  if (file.size > limits.file) {
    status.textContent = 'file:size';
    throw new Error('file:size');
  }
  let committed = false;
  status.textContent = 'Перевірка';
  try {
    const result = await client.request({ kind: 'import', file });
    requireCurrent(ticket);
    const images = [], view = presentation(result.candidate);
    for (const resource of result.decoded) {
      const url = createURL(new Blob([resource.buffer], { type: 'image/png' }));
      candidateURLs.push(url);
      const image = new Image();
      image.src = url;
      image.alt = `Ресурс ${resource.id}`;
      await decodeImage(image);
      requireCurrent(ticket);
      images.push(image);
    }
    // Єдина синхронна заміна після валідації/декодування. Пізня відповідь не відновлює disposed-сесію.
    const previousURLs = urls;
    current = result.candidate;
    urls = candidateURLs;
    lastMetrics = result.metrics;
    epoch++;
    historyCount = 1;
    counters.commits++;
    committed = true;
    document.querySelector('#images').replaceChildren(...images);
    render(view);
    previousURLs.forEach(revokeURL);
    status.textContent = 'Імпортовано';
    return result.metrics;
  } catch (error) {
    // Застарілий import не перезаписує статус новішого. Помилка повертається також зовнішньому await.
    if (!disposed && ticket === generation) status.textContent = error.message;
    throw error;
  } finally {
    if (!committed) candidateURLs.forEach(revokeURL);
  }
}
async function exportFile() {
  requireActive();
  const { file } = await client.request({ kind: 'export', candidate: current });
  requireActive();
  return file;
}

document.querySelector('#import').onchange = async event => {
  try { await importFile(event.target.files[0]); }
  catch { /* importFile показує локальну помилку; сесія залишається цілою. */ }
  finally { event.target.value = ''; }
};
document.querySelector('#weight').oninput = event => {
  if (disposed || !current) return;
  const value = event.target.valueAsNumber;
  if (!Number.isFinite(value)) { status.textContent = 'Некоректна вага'; return; }
  generation++;
  historyCount++;
  current.document.network.parameters.find(parameter => parameter.id === 'w1').value = value;
  render();
};
document.querySelector('#source').oninput = event => {
  if (disposed || !current) return;
  generation++;
  historyCount++;
  current.document.items.find(item => item.id === 'f').source = event.target.value;
};
document.querySelector('#export').onclick = async () => {
  try {
    const file = await exportFile(), url = createURL(file), link = document.createElement('a');
    link.href = url;
    link.download = file.name;
    link.click();
    const timer = setTimeout(() => { downloadTimers.delete(timer); revokeURL(url); }, 0);
    downloadTimers.add(timer);
  } catch (error) {
    if (!disposed) status.textContent = error.message;
  }
};

function dispose() {
  if (disposed) return;
  disposed = true;
  generation++;
  client.dispose();
  rejectDisposed(new Error('session-disposed'));
  for (const timer of downloadTimers) clearTimeout(timer);
  downloadTimers.clear();
  for (const url of ownedURLs) revokeURL(url);
  urls = [];
  document.querySelector('#images').replaceChildren();
  for (const selector of ['#import', '#export', '#weight', '#source']) document.querySelector(selector).disabled = true;
  current = null;
}
window.portability = {
  ready: client.ready, importFile, exportFile, dispose,
  snapshot: () => ({ current, epoch, historyCount, lastMetrics,
    counters: { ...counters, workers: client.worker ? 1 : 0, liveURLs: ownedURLs.size }, pending: client.pending.size })
};
window.addEventListener('pagehide', dispose, { once: true });
