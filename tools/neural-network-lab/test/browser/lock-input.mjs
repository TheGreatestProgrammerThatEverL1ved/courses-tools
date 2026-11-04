import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// Test-only observations of the production editor/keyboard/Worker route.
export function currentEditorPublication({ source, kind }) {
  const field = document.querySelector('math-field'), panel = document.querySelector('.plot-panel');
  const requests = window.__workerTraffic.flatMap(w => w.requests).filter(m => m.type === 'evaluate');
  const request = requests.at(-1);
  const response = window.__workerTraffic.flatMap(w => w.responses).filter(m => m.type === 'result' && m.geometry).at(-1);
  const curve = response?.geometry.curves[0], value = curve?.result?.value;
  return field?.value === source && ['ready', 'partial'].includes(panel?.dataset.phase)
    && request?.requestId === response?.requestId && request?.sessionId === response?.sessionId
    && ['documentEpoch', 'mathRevision', 'inputRevision', 'viewportRevision'].every(key => request?.[key] === response?.[key])
    && request?.snapshot?.rows?.some(row=>row.id===curve?.id&&row.source===source) && curve?.source === source && curve.result.ok
    && (kind === 'point' ? value?.kind === 'point' : Array.isArray(value?.segments) && value.segments.some(segment => segment.length > 1));
}
export async function editorKeyboardReady(page) {
  await page.waitForFunction(() => {
    const field = document.querySelector('math-field');
    return document.activeElement === field && field?.shadowRoot.activeElement?.matches('[part="keyboard-sink"]');
  });
}
export async function editorPublicationReady(page, source, kind) {
  await page.waitForFunction(currentEditorPublication, { source, kind });
}
export async function installLockInputTrace(page) {
  // Called AFTER the scenario's reload. No later reload may precede capture.
  await page.evaluate(() => {
    const entries = [], limit = 192; let dropped = 0, phase = 'installed';
    const node = el => el ? { tag: el.tagName ?? el.constructor.name, part: el.getAttribute?.('part'),
      label: el.getAttribute?.('aria-label'), lock: el.classList?.contains('plot-lock') ?? false } : null;
    function state() {
      const field = document.querySelector('math-field');
      const request = window.__workerTraffic.flatMap(w => w.requests).filter(m => m.type === 'evaluate').at(-1);
      const response = window.__workerTraffic.flatMap(w => w.responses).filter(m => m.type === 'result' && m.geometry).at(-1);
      const summary = m => m && ({ requestId: m.requestId, sessionId: m.sessionId, documentEpoch: m.documentEpoch,
        mathRevision: m.mathRevision, inputRevision: m.inputRevision, viewportRevision: m.viewportRevision,
        source: m.snapshot?.rows?.[0]?.source ?? m.geometry?.curves[0]?.source, viewport: m.geometry?.viewport ?? m.snapshot?.plot?.viewport,
        kind: m.geometry?.curves[0]?.result?.value?.kind ?? (m.geometry?.curves[0]?.result?.value?.segments ? 'curve' : undefined) });
      return { active: node(document.activeElement), shadow: node(field?.shadowRoot.activeElement),
        source: field?.value, phase: document.querySelector('.plot-panel')?.dataset.phase,
        pressed: document.querySelector('.plot-lock')?.getAttribute('aria-pressed'), request: summary(request), publication: summary(response) };
    }
    function push(entry) { if (entries.length === limit) { entries.shift(); dropped++; } entries.push(entry); }
    function record(event) { push({ type: event.type, key: event.key, code: event.code, trusted: event.isTrusted,
      at: performance.now(), timestamp: event.timeStamp, stage: phase, target: node(event.target),
      path: event.composedPath().slice(0, 20).map(node), ...state() }); }
    for (const type of ['focusin', 'focusout', 'keydown', 'keyup', 'click']) document.addEventListener(type, record, { capture: true, passive: true });
    window.__lockInput = { mark(next) { phase = next; push({ type: 'phase', stage: phase, at: performance.now(), ...state() }); },
      read() { return { limit, dropped, entries: entries.slice(), current: state() }; } };
  });
}
export const markLockInput = (page, stage) => page.evaluate(stage => window.__lockInput.mark(stage), stage);
export const readLockInput = page => page.evaluate(() => window.__lockInput?.read());

// Collect before the caller's existing failure path rethrows the ORIGINAL error.
// An observation/file failure must not replace it or trigger another activation.
export async function captureLockInputFailure(page, artifacts, stage, error) {
  let expired = false, timer;
  const controller = new AbortController();
  try {
    await Promise.race([
      (async () => {
        const trace = await readLockInput(page);
        if (expired || !trace) return;
        await writeFile(join(artifacts, 'lock-input-failure.json'), JSON.stringify({ stage,
          error: { message: error.message, stack: error.stack }, trace }, null, 2), { signal: controller.signal });
      })(),
      new Promise(resolve => { timer = setTimeout(() => { expired = true; controller.abort(); resolve(); }, 1000); }),
    ]);
  } catch { /* Capture is read-only and cannot replace the primary failure. */ }
  finally { expired = true; clearTimeout(timer); }
}
