// Reuse the accepted App/store/renderer fixture, including its actual Worker.
import '../plot-fixture/main.tsx';
import { boundedRecorder, observeInput } from './recorder.ts';

const field = (id: string) => document.getElementById(id) as HTMLInputElement;
field('system').value = navigator.userAgent;
const button = (id: string) => document.getElementById(id) as HTMLButtonElement;
const status = (message: string) => { document.getElementById('record-status')!.textContent = message; };
const rectOf = (el: Element | null) => {
  const r = el?.getBoundingClientRect();
  return r && { left: r.left, top: r.top, width: r.width, height: r.height };
};
function state() {
  const s = window.__plot.store.getSnapshot(), board = document.querySelector('.plot-board');
  return { at: performance.now(), viewport: s.document.viewport, history: s.history, versions: s.versions,
    source: s.document.expressionSource, rect: rectOf(board),
    locked: document.querySelector('.plot-lock')?.getAttribute('aria-pressed'),
    phase: (document.querySelector('.plot-panel') as HTMLElement | null)?.dataset.phase,
    scroll: [scrollX, scrollY], dpr: devicePixelRatio,
    visual: visualViewport && { scale: visualViewport.scale, x: visualViewport.offsetLeft,
      y: visualViewport.offsetTop, width: visualViewport.width, height: visualViewport.height } };
}
function geometry() {
  const s = window.__plot.stats();
  return { box: s.box, width: s.width, height: s.height, points: s.points,
    curves: s.curves.slice(0, 12).map(c => ({ count: c.x.length,
      samples: c.x.slice(0, 8).map((x: number, i: number) => [x, c.y[i], c.screen[i]]), visible: c.visible })),
    labels: [...document.querySelectorAll('.plot-point-label, .plot-curve-label')].map(el => ({
      text: el.textContent, rect: rectOf(el), surface: rectOf(el.closest('.plot-surface')),
      visible: getComputedStyle(el).visibility })) };
}
const metadata = () => Object.fromEntries(['performer', 'device', 'system', 'zoom', 'scenario'].map(id => [id, field(id).value.trim()]));
type InputRecord = Record<string, unknown>;
let session: ReturnType<typeof begin> | undefined;
let detach: (() => void) | undefined;
let sealed: Record<string, unknown> | undefined;
function begin() {
  return { schema: 'nnlab-physical-v1', build: document.querySelector('meta[name="physical-build"]')?.getAttribute('content'),
    started: new Date().toISOString(), metadata: metadata(),
    environment: { ua: navigator.userAgent, platform: navigator.platform, maxTouchPoints: navigator.maxTouchPoints,
      screen: { width: screen.width, height: screen.height }, window: [innerWidth, innerHeight] },
    initial: state(), initialGeometry: geometry(), events: boundedRecorder<InputRecord>(), states: boundedRecorder<ReturnType<typeof state>>() };
}
function stop(reason: string) {
  if (!session || !detach) return;
  detach(); detach = undefined;
  sealed = { ...session, events: session.events.entries, states: session.states.entries,
    dropped: { events: session.events.dropped, states: session.states.dropped },
    final: state(), finalGeometry: geometry(), stopped: new Date().toISOString(), reason };
  button('start').disabled = false; button('stop').disabled = true; button('save').disabled = false;
  for (const id of ['point', 'curve']) button(id).disabled = false;
  status(`Запис зупинено: ${session.events.entries.length} подій; пропущено ${session.events.dropped + session.states.dropped}. Додайте спостереження й збережіть.`);
}
button('start').onclick = () => {
  if (Object.values(metadata()).some(value => !value)) { status('Заповніть усі п’ять полів сеансу.'); return; }
  if (window.__plot.store.getSnapshot().history.transactionActive) { status('Спершу завершіть поточний жест.'); return; }
  session = begin(); const current = session; sealed = undefined;
  button('start').disabled = true; button('save').disabled = true; button('stop').disabled = false;
  for (const id of ['point', 'curve']) button(id).disabled = true;
  // A microtask can run between native event listeners, before the host's
  // preventDefault. Read final flags in the next task, with one bounded queue.
  let task: number | undefined;
  const pending: (() => void)[] = [];
  const finalize = () => {
    if (task !== undefined) clearTimeout(task);
    task = undefined;
    for (const finish of pending.splice(0)) finish();
  };
  const unlisten = observeInput(window, (event, prevented) => {
    if (performance.now() - current.initial.at > 120000) { stop('time-limit; incomplete'); return; }
    // Ignore idle mouse hovers; retain actual mouse drag and all touch moves.
    if (event instanceof PointerEvent && event.type === 'pointermove' && event.pointerType !== 'touch' && !event.buttons) return;
    const before = state(), path = event.composedPath().filter((el): el is Element => el instanceof Element);
    const record: InputRecord = { type: event.type, at: performance.now(), timestamp: event.timeStamp,
      trusted: event.isTrusted, cancelable: event.cancelable, target: path[0]?.tagName,
      path: path.slice(0, 7).map(el => `${el.tagName}.${el.classList.value}`.slice(0, 160)),
      overBoard: path.some(el => el.classList.contains('plot-board')), before };
    if (event instanceof WheelEvent) {
      const mode = event.deltaMode; // Read mode before deltas, matching the contract.
      Object.assign(record, { mode, dx: event.deltaX, dy: event.deltaY, dz: event.deltaZ });
    }
    if (event instanceof MouseEvent) Object.assign(record, { x: event.clientX, y: event.clientY,
      ctrl: event.ctrlKey, alt: event.altKey, meta: event.metaKey, shift: event.shiftKey, buttons: event.buttons });
    if (event instanceof PointerEvent) Object.assign(record, { id: event.pointerId, pointerType: event.pointerType,
      captured: document.querySelector('.plot-board')?.hasPointerCapture(event.pointerId) });
    if (event.type.startsWith('gesture')) {
      const gesture = event as Event & { scale?: number; rotation?: number };
      Object.assign(record, { scale: gesture.scale, rotation: gesture.rotation });
    }
    if (event.type === 'scroll' && event.target instanceof Element)
      record.targetScroll = [event.target.scrollLeft, event.target.scrollTop];
    const retained = current.events.entries.length < 1200;
    current.events.add(record);
    if (retained) {
      pending.push(() => { record.defaultPrevented = prevented(); record.afterDispatch = state(); });
      task ??= window.setTimeout(finalize, 0);
    }
  });
  const unsubscribe = window.__plot.store.subscribe(() => current.states.add(state()));
  const visualChange = () => current.states.add(state());
  visualViewport?.addEventListener('resize', visualChange, { passive: true });
  visualViewport?.addEventListener('scroll', visualChange, { passive: true });
  detach = () => { unlisten(); unsubscribe(); finalize(); visualViewport?.removeEventListener('resize', visualChange);
    visualViewport?.removeEventListener('scroll', visualChange); };
  status('Запис триває. Виконайте лише обрану групу жестів; після завершення дочекайтеся геометрії.');
};
button('stop').onclick = () => {
  if (window.__plot.store.getSnapshot().history.transactionActive) { status('Ще активний жест: відпустіть контакти й дочекайтеся idle.'); return; }
  stop('operator');
};
button('save').onclick = async () => {
  if (!sealed) return;
  try {
    const response = await fetch('/__physical', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...sealed, notes: field('notes').value,
        token: document.querySelector('meta[name="physical-token"]')?.getAttribute('content') }) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    status(`Збережено локально: ${await response.text()}. Повідомте Codex назву сеансу.`);
  } catch (error) { status(`Не збережено: ${String(error)}. Запис залишається в пам’яті цієї вкладки.`); }
};
for (const kind of ['point', 'curve']) button(kind).onclick = () => {
  const store = window.__plot.store, s = store.getSnapshot();
  if (s.history.transactionActive) { status('Спершу завершіть жест.'); return; }
  store.replaceDocument({ ...s.document, expressionSource: kind === 'point' ? '(8,-4)' : 'x-12',
    viewport: { xMin: 2, xMax: 14, yMin: -12, yMax: 4 },
    pointLabel: { text: 'Фізична точка', visible: true }, curveLabel: { text: 'Фізична крива', visible: true } });
  status('Дочекайтеся геометрії/підпису; lock зберігається. Потім починайте запис.');
};
window.addEventListener('pagehide', () => detach?.(), { once: true });
