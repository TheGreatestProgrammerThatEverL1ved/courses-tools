import type { DocumentStore } from '../state/index.ts';
import type { FrameClock } from './session.ts';
import type { ViewportLock } from './viewport-lock.ts';
import type { ViewportGesture, ViewportGestureCoordinator } from './viewport-gesture.ts';
import { clientToViewportAnchor, transformViewport } from './viewport-transform.ts';

const frameClock: FrameClock = { request: cb => requestAnimationFrame(cb), cancel: id => cancelAnimationFrame(id) };
type ContactGroup = { ids: Set<number>; detach: () => void };
type Drag = { token?: ViewportGesture; detach: () => void };

/** h.1: one captured touch. Cancelled groups drain globally; only a fresh down
 * after the last contact can reserve another gesture. No Touch Events fallback. */
export function mountTouchNavigation(host: HTMLDivElement, store: DocumentStore, report: (message: string) => void,
  lock: ViewportLock, gestures: ViewportGestureCoordinator, clock = frameClock) {
  const doc = host.ownerDocument, win = doc.defaultView!;
  let group: ContactGroup | undefined, drag: Drag | undefined, disposed = false;
  function cancel() { if (drag?.token) gestures.cancel(drag.token); }
  function reset() { cancel(); group?.detach(); }
  function down(event: PointerEvent) {
    if (disposed || group || event.pointerType !== 'touch' || lock.getSnapshot() || event.defaultPrevented
      || (event.target as Element | null)?.closest('button, input, select, textarea, a, [contenteditable], math-field')) return;
    const rect = host.getBoundingClientRect();
    const frozen = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
    const extent = { width: Math.floor(rect.width), height: Math.floor(rect.height) };
    let initial: ReturnType<typeof clientToViewportAnchor>;
    try {
      initial = clientToViewportAnchor({ x: event.clientX, y: event.clientY }, frozen, extent);
      transformViewport(store.getSnapshot().document.viewport, initial, initial, 1, extent);
    } catch (error) { report((error as Error).message); return; }
    let x = event.clientX, y = event.clientY, frame: number | null = null, generation = 0;
    const current: Drag = { detach };
    const contacts: ContactGroup = { ids: new Set([event.pointerId]), detach: drainCleanup };
    const owned = () => !disposed && drag === current && group === contacts
      && !!current.token && gestures.owned(current.token);
    const sameRect = () => {
      const r = host.getBoundingClientRect();
      return r.left === frozen.left && r.top === frozen.top && r.width === frozen.width && r.height === frozen.height;
    };
    function stop() { if (drag === current) cancel(); }
    function detach() {
      if (drag !== current) return;
      drag = undefined; // Fence before release can synchronously dispatch lost capture.
      if (frame !== null) clock.cancel(frame);
      frame = null; generation++;
      host.removeEventListener('lostpointercapture', lost);
      delete host.dataset.panning;
      if (host.hasPointerCapture(event.pointerId)) host.releasePointerCapture(event.pointerId);
    }
    function drainCleanup() {
      if (group !== contacts) return;
      group = undefined; contacts.ids.clear();
      win.removeEventListener('pointerdown', additional, true);
      win.removeEventListener('pointermove', move);
      win.removeEventListener('pointerup', end, true);
      win.removeEventListener('pointercancel', end, true);
      win.removeEventListener('keydown', key, true);
      win.removeEventListener('blur', abandon);
      win.removeEventListener('resize', stop);
      win.removeEventListener('scroll', scroll, true);
      doc.removeEventListener('visibilitychange', hidden);
    }
    function abandon() { if (group === contacts) { stop(); drainCleanup(); } }
    function hidden() { if (doc.hidden) abandon(); }
    function scroll() { if (group === contacts && !sameRect()) stop(); }
    function additional(e: PointerEvent) {
      if (group !== contacts || e.pointerType !== 'touch' || contacts.ids.has(e.pointerId)) return;
      contacts.ids.add(e.pointerId); stop(); // h.2 will own transitions; h.1 rolls back all preview.
    }
    function apply() {
      if (!owned()) return;
      if (!sameRect()) { stop(); return; }
      try {
        const anchor = clientToViewportAnchor({ x, y }, frozen, extent);
        const candidate = transformViewport(current.token!.viewport, initial, anchor, 1, extent);
        if (!gestures.preview(current.token!, candidate, sameRect) || !sameRect()) { stop(); return; }
        if (owned()) report('');
      } catch (error) {
        if (!owned()) return;
        stop(); report((error as Error).message);
      }
    }
    function move(e: PointerEvent) {
      if (!owned() || e.pointerType !== 'touch' || e.pointerId !== event.pointerId) return;
      x = e.clientX; y = e.clientY;
      if (frame !== null) return;
      const saved = ++generation;
      frame = clock.request(() => {
        if (!owned() || frame === null || saved !== generation) return;
        frame = null; apply();
      });
    }
    function end(e: PointerEvent) {
      if (group !== contacts || e.pointerType !== 'touch' || !contacts.ids.has(e.pointerId)) return;
      if (owned() && e.pointerId === event.pointerId) {
        if (e.type === 'pointercancel') stop();
        else {
          x = e.clientX; y = e.clientY; apply(); // Up participates before commit, even before the first frame.
          if (owned()) gestures.finish(current.token!);
        }
      }
      contacts.ids.delete(e.pointerId);
      if (!contacts.ids.size) drainCleanup();
    }
    function lost(e: PointerEvent) { if (owned() && e.pointerId === event.pointerId) stop(); }
    function key(e: KeyboardEvent) {
      if (owned() && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); stop(); }
    }
    current.token = gestures.reserve(detach);
    // reserve has no callbacks/store notifications. A rejected contact has no
    // resources to detach, and must not clear another controller's pan marker.
    if (!current.token) return;
    drag = current; group = contacts; // Fence identities before capture or any observer.
    if (!owned()) { detach(); drainCleanup(); return; }
    win.addEventListener('pointerdown', additional, true);
    win.addEventListener('pointermove', move);
    win.addEventListener('pointerup', end, true);
    win.addEventListener('pointercancel', end, true);
    win.addEventListener('keydown', key, true);
    win.addEventListener('blur', abandon);
    win.addEventListener('resize', stop);
    win.addEventListener('scroll', scroll, true);
    doc.addEventListener('visibilitychange', hidden);
    host.addEventListener('lostpointercapture', lost);
    try { host.setPointerCapture(event.pointerId); }
    catch { stop(); drainCleanup(); return; }
    if (!owned()) return;
    event.preventDefault(); host.dataset.panning = 'true'; report('');
  }
  host.addEventListener('pointerdown', down);
  return {
    cancel,
    dispose() {
      if (disposed) return;
      disposed = true; reset(); host.removeEventListener('pointerdown', down);
    },
  };
}
