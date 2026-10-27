import type { DocumentStore, Viewport } from '../state/index.ts';
import type { FrameClock } from './session.ts';
import { panViewport } from './viewport.ts';
import type { ViewportLock } from './viewport-lock.ts';

type Drag = {
  pointerId: number; epoch: number; viewport: Viewport;
  x: number; y: number; latestX: number; latestY: number;
  width: number; height: number; frame: number | null;
};
const frameClock: FrameClock = { request: cb => requestAnimationFrame(cb), cancel: id => cancelAnimationFrame(id) };

/** Owns only a mouse viewport transaction. Synchronous store notifications
 * revoke ownership before an old frame/event can touch a replacement document
 * or a subsequently opened transaction. No writes from store subscriptions. */
export function mountMousePan(host: HTMLDivElement, store: DocumentStore, report: (message: string) => void,
  clock = frameClock, viewportLock?: ViewportLock) {
  const win = host.ownerDocument.defaultView!;
  let drag: Drag | null = null;
  function owned(current: Drag) {
    const snapshot = store.getSnapshot();
    return drag === current && snapshot.history.transactionActive && snapshot.versions.documentEpoch === current.epoch;
  }
  function detach() {
    const current = drag;
    drag = null;
    if (!current) return;
    if (current.frame !== null) clock.cancel(current.frame);
    win.removeEventListener('pointermove', move);
    win.removeEventListener('pointerup', up);
    win.removeEventListener('pointercancel', cancelPointer);
    win.removeEventListener('keydown', key, true);
    win.removeEventListener('blur', cancel);
    delete host.dataset.panning;
    if (host.hasPointerCapture(current.pointerId)) host.releasePointerCapture(current.pointerId);
  }
  function finish(cancelled: boolean) {
    const current = drag;
    if (!current) return;
    const canFinish = owned(current);
    detach(); // Release can emit lostpointercapture; ownership is already gone.
    if (canFinish) {
      if (cancelled) store.cancelTransaction();
      else store.commitTransaction();
    }
  }
  function cancel() { finish(true); }
  function apply(current: Drag) {
    if (viewportLock?.getSnapshot()) { cancel(); return; }
    if (!owned(current)) { detach(); return; }
    const rect = host.getBoundingClientRect();
    if (rect.width !== current.width || rect.height !== current.height) { cancel(); return; }
    try {
      const viewport = panViewport(current.viewport,
        { x: current.latestX - current.x, y: current.latestY - current.y },
        { width: Math.floor(current.width), height: Math.floor(current.height) });
      store.updateTransaction({ type: 'set-viewport', viewport });
      report('');
    } catch (error) { report((error as Error).message); }
  }
  function down(event: PointerEvent) {
    if (viewportLock?.getSnapshot() || drag || event.pointerType !== 'mouse' || !event.isPrimary || event.button !== 0
      || store.getSnapshot().history.transactionActive
      || (event.target as Element | null)?.closest('button, input, select, textarea, a, [contenteditable], math-field')) return;
    const rect = host.getBoundingClientRect(), snapshot = store.getSnapshot();
    // Validate the starting numerical geometry before opening a transaction.
    try { panViewport(snapshot.document.viewport, { x: 0, y: 0 }, { width: Math.floor(rect.width), height: Math.floor(rect.height) }); }
    catch (error) { report((error as Error).message); return; }
    host.setPointerCapture(event.pointerId);
    event.preventDefault();
    store.beginTransaction();
    drag = { pointerId: event.pointerId, epoch: snapshot.versions.documentEpoch, viewport: snapshot.document.viewport,
      x: event.clientX, y: event.clientY, latestX: event.clientX, latestY: event.clientY,
      width: rect.width, height: rect.height, frame: null };
    host.dataset.panning = 'true';
    report('');
    win.addEventListener('pointermove', move);
    win.addEventListener('pointerup', up);
    win.addEventListener('pointercancel', cancelPointer);
    win.addEventListener('keydown', key, true);
    win.addEventListener('blur', cancel);
  }
  function move(event: PointerEvent) {
    const current = drag;
    if (!current || event.pointerId !== current.pointerId) return;
    // Missing mouseup (for example outside the browser) cancels the gesture.
    if (!(event.buttons & 1)) { cancel(); return; }
    current.latestX = event.clientX; current.latestY = event.clientY;
    if (current.frame === null) current.frame = clock.request(() => {
      current.frame = null;
      if (drag === current) apply(current);
    });
  }
  function up(event: PointerEvent) {
    const current = drag;
    if (!current || event.pointerId !== current.pointerId || event.button !== 0) return;
    current.latestX = event.clientX; current.latestY = event.clientY;
    apply(current); // Flush the final pointerup position, even before a frame.
    finish(false);
  }
  function cancelPointer(event: PointerEvent) { if (drag?.pointerId === event.pointerId) cancel(); }
  function key(event: KeyboardEvent) {
    if (event.key === 'Escape' && drag) { event.preventDefault(); event.stopPropagation(); cancel(); }
  }
  const unsubscribe = store.subscribe(snapshot => {
    if (drag && (!snapshot.history.transactionActive || snapshot.versions.documentEpoch !== drag.epoch)) detach();
  });
  const unsubscribeLock = viewportLock?.subscribe(() => { if (viewportLock.getSnapshot()) cancel(); });
  host.addEventListener('pointerdown', down);
  host.addEventListener('lostpointercapture', cancelPointer);
  win.addEventListener('resize', cancel);
  return {
    cancel,
    dispose() {
      cancel(); unsubscribe(); unsubscribeLock?.();
      host.removeEventListener('pointerdown', down);
      host.removeEventListener('lostpointercapture', cancelPointer);
      win.removeEventListener('resize', cancel);
    },
  };
}
