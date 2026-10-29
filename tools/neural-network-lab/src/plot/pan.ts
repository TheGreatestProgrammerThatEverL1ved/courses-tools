import type { DocumentStore } from '../state/index.ts';
import type { FrameClock } from './session.ts';
import { panViewport } from './viewport.ts';
import { createViewportLock } from './viewport-lock.ts';
import type { ViewportLock } from './viewport-lock.ts';
import { createViewportGesture } from './viewport-gesture.ts';
import type { ViewportGesture, ViewportGestureCoordinator } from './viewport-gesture.ts';

type Drag = {
  token?: ViewportGesture; pointerId: number;
  x: number; y: number; latestX: number; latestY: number;
  frame: number | null; frameGeneration: number;
  detach: () => void;
};
const frameClock: FrameClock = { request: cb => requestAnimationFrame(cb), cancel: id => cancelAnimationFrame(id) };

/** Mouse input and numerical policy; session coordinator owns the transaction. */
export function mountMousePan(host: HTMLDivElement, store: DocumentStore, report: (message: string) => void,
  clock = frameClock, viewportLock: ViewportLock = createViewportLock(), shared?: ViewportGestureCoordinator) {
  const doc = host.ownerDocument, win = doc.defaultView!;
  const gestures = shared ?? createViewportGesture(store, viewportLock, () => {});
  let drag: Drag | undefined, disposed = false;
  // Before begin returns, drag still denotes the reservation currently being
  // opened. Cancel its reserved identity even when its token is not returned yet.
  function cancel() { if (drag) gestures.cancel(drag.token); }
  function down(event: PointerEvent) {
    if (disposed || viewportLock.getSnapshot() || drag || event.pointerType !== 'mouse' || !event.isPrimary || event.button !== 0
      || !gestures.canBegin()
      || (event.target as Element | null)?.closest('button, input, select, textarea, a, [contenteditable], math-field')) return;
    const { left, top, width, height } = host.getBoundingClientRect();
    try { panViewport(store.getSnapshot().document.viewport, { x: 0, y: 0 }, { width: Math.floor(width), height: Math.floor(height) }); }
    catch (error) { report((error as Error).message); return; }
    const current: Drag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY,
      latestX: event.clientX, latestY: event.clientY, frame: null, frameGeneration: 0, detach };
    let marked = false, captureRequested = false;
    // Reserve input identity before begin/fit-cancel can notify observers.
    drag = current;
    function owned() { return !disposed && drag === current && !!current.token && gestures.owned(current.token); }
    function stop() { if (drag === current) cancel(); }
    function detach() {
      if (drag !== current) return;
      drag = undefined;
      if (current.frame !== null) clock.cancel(current.frame);
      current.frame = null; current.frameGeneration++;
      win.removeEventListener('pointermove', move);
      win.removeEventListener('pointerup', up);
      win.removeEventListener('pointercancel', cancelPointer);
      win.removeEventListener('keydown', key, true);
      win.removeEventListener('blur', stop);
      host.removeEventListener('lostpointercapture', cancelPointer);
      doc.removeEventListener?.('visibilitychange', hidden);
      if (marked) delete host.dataset.panning;
      if (captureRequested && host.hasPointerCapture(current.pointerId)) host.releasePointerCapture(current.pointerId);
    }
    function apply() {
      if (!owned()) return;
      const rect = host.getBoundingClientRect();
      if (rect.width !== width || rect.height !== height || rect.left !== left || rect.top !== top) { stop(); return; }
      try {
        const viewport = panViewport(current.token!.viewport,
          { x: current.latestX - current.x, y: current.latestY - current.y },
          { width: Math.floor(width), height: Math.floor(height) });
        if (gestures.preview(current.token!, viewport) && owned()) report('');
      } catch (error) { if (owned()) report((error as Error).message); }
    }
    function move(e: PointerEvent) {
      if (!owned() || e.pointerId !== current.pointerId) return;
      if (!(e.buttons & 1)) { stop(); return; }
      current.latestX = e.clientX; current.latestY = e.clientY;
      if (current.frame !== null) return;
      const generation = ++current.frameGeneration;
      current.frame = clock.request(() => {
        // A cancelled/saved frame must not clear a newer frame or owner.
        if (!owned() || current.frame === null || generation !== current.frameGeneration) return;
        current.frame = null; apply();
      });
    }
    function up(e: PointerEvent) {
      if (!owned() || e.pointerId !== current.pointerId || e.button !== 0) return;
      current.latestX = e.clientX; current.latestY = e.clientY;
      apply(); // Final up coordinates participate even without a delivered frame.
      if (owned()) gestures.finish(current.token!);
    }
    function cancelPointer(e: PointerEvent) { if (owned() && e.pointerId === current.pointerId) stop(); }
    function key(e: KeyboardEvent) {
      if (owned() && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); stop(); }
    }
    function hidden() { if (doc.hidden) stop(); }
    current.token = gestures.begin(detach);
    if (!current.token || !owned()) { if (drag === current) detach(); return; }
    // Install listeners before capture; capture can synchronously notify.
    win.addEventListener('pointermove', move);
    win.addEventListener('pointerup', up);
    win.addEventListener('pointercancel', cancelPointer);
    win.addEventListener('keydown', key, true);
    win.addEventListener('blur', stop);
    host.addEventListener('lostpointercapture', cancelPointer);
    doc.addEventListener?.('visibilitychange', hidden);
    captureRequested = true;
    try { host.setPointerCapture(event.pointerId); }
    catch { stop(); return; }
    if (!owned()) return;
    event.preventDefault(); marked = true; host.dataset.panning = 'true'; report('');
  }
  host.addEventListener('pointerdown', down);
  win.addEventListener('resize', cancel);
  return {
    cancel,
    dispose() {
      if (disposed) return;
      disposed = true; cancel();
      host.removeEventListener('pointerdown', down);
      win.removeEventListener('resize', cancel);
      if (!shared) gestures.dispose();
    },
  };
}
