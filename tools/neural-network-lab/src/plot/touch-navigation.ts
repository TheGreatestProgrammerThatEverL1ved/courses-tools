import type { DocumentStore, Viewport } from '../state/index.ts';
import type { FrameClock } from './session.ts';
import type { ViewportLock } from './viewport-lock.ts';
import type { ViewportGesture, ViewportGestureCoordinator } from './viewport-gesture.ts';
import { clientToViewportAnchor, transformViewport } from './viewport-transform.ts';

const frameClock: FrameClock = { request: cb => requestAnimationFrame(cb), cancel: id => cancelAnimationFrame(id) };
type ContactGroup = { ids: Set<number>; detach: () => void };
type Drag = { token?: ViewportGesture; detach: () => void };

type Position = Readonly<{ x: number; y: number }>;

/** One or two captured touches. Cancelled groups drain globally; only a fresh down
 * after the last contact can reserve another gesture. No Touch Events fallback. */
export function mountTouchNavigation(host: HTMLDivElement, store: DocumentStore, report: (message: string) => void,
  lock: ViewportLock, gestures: ViewportGestureCoordinator, clock = frameClock) {
  const doc = host.ownerDocument, win = doc.defaultView!;
  let group: ContactGroup | undefined, drag: Drag | undefined, disposed = false;
  function cancel() { if (drag?.token) gestures.cancel(drag.token); }
  function reset() { cancel(); group?.detach(); }
  const interactive = (event: PointerEvent) =>
    !!(event.target as Element | null)?.closest('button:not(.plot-point-handle), input, select, textarea, a, [contenteditable], math-field');
  function down(event: PointerEvent) {
    if (disposed || group || event.pointerType !== 'touch' || lock.getSnapshot() || event.defaultPrevented
      || interactive(event)) return;
    const rect = host.getBoundingClientRect();
    const frozen = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
    const extent = { width: Math.floor(rect.width), height: Math.floor(rect.height) };
    let initial: ReturnType<typeof clientToViewportAnchor>;
    try {
      initial = clientToViewportAnchor({ x: event.clientX, y: event.clientY }, frozen, extent);
      transformViewport(store.getSnapshot().document.viewport, initial, initial, 1, extent);
    } catch (error) { report((error as Error).message); return; }
    const pointers = new Map<number, Position>([[event.pointerId, { x: event.clientX, y: event.clientY }]]);
    let baseline: Viewport = store.getSnapshot().document.viewport, distance: number | undefined;
    let frame: number | null = null, generation = 0;
    const current: Drag = { detach };
    const contacts: ContactGroup = { ids: new Set([event.pointerId]), detach: drainCleanup };
    const owned = () => !disposed && drag === current && group === contacts
      && !!current.token && gestures.owned(current.token);
    const sameRect = () => {
      const r = host.getBoundingClientRect();
      return r.left === frozen.left && r.top === frozen.top && r.width === frozen.width && r.height === frozen.height;
    };
    function stop() { if (drag === current) cancel(); }
    function fenceFrame() {
      if (frame !== null) clock.cancel(frame);
      frame = null; generation++;
    }
    function release(id: number) {
      if (host.hasPointerCapture(id)) host.releasePointerCapture(id);
    }
    function detach() {
      if (drag !== current) return;
      drag = undefined; // Fence before release can synchronously dispatch lost capture.
      fenceFrame();
      host.removeEventListener('lostpointercapture', lost);
      delete host.dataset.panning;
      const ids = [...pointers.keys()];
      pointers.clear();
      for (const id of ids) release(id);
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
      contacts.ids.add(e.pointerId);
      // Outside/controls are known for drain, never acquired as graph input.
      if (!owned() || pointers.size !== 1 || !e.composedPath().includes(host) || e.defaultPrevented || interactive(e)) {
        stop(); return;
      }
      fenceFrame(); apply(); // Flush the one-finger segment, without commit.
      if (!owned()) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!rebase()) return;
      try { host.setPointerCapture(e.pointerId); }
      catch { stop(); return; }
      if (!sameRect()) { stop(); return; }
      if (owned()) e.preventDefault();
    }
    function separation(p: Position, q: Position) {
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (!(d > 0) || !Number.isFinite(d)) throw new RangeError('Не вдалося перетворити вид: некоректна відстань між пальцями.');
      return d;
    }
    function geometry() {
      const [p, q] = [...pointers.values()];
      if (!q) return { anchor: clientToViewportAnchor(p, frozen, extent), distance: undefined };
      return { anchor: clientToViewportAnchor({ x: p.x / 2 + q.x / 2, y: p.y / 2 + q.y / 2 }, frozen, extent), distance: separation(p, q) };
    }
    function rebase() {
      if (!owned() || !sameRect()) { stop(); return false; }
      try {
        const g = geometry();
        baseline = store.getSnapshot().document.viewport;
        initial = g.anchor; distance = g.distance;
        return true;
      } catch (error) { stop(); report((error as Error).message); return false; }
    }
    function apply() {
      if (!owned()) return;
      if (!sameRect()) { stop(); return; }
      try {
        const g = geometry(), saved = generation;
        const candidate = transformViewport(baseline, initial, g.anchor, distance === undefined ? 1 : distance / g.distance!, extent);
        const inputCurrent = () => sameRect() && generation === saved;
        if (!gestures.preview(current.token!, candidate, inputCurrent) || !inputCurrent()) { stop(); return; }
        if (owned()) report('');
      } catch (error) {
        if (!owned()) return;
        stop(); report((error as Error).message);
      }
    }
    function move(e: PointerEvent) {
      if (!owned() || e.pointerType !== 'touch' || !pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      // Invalid separation is terminal even if another move arrives before rAF.
      const [p, q] = [...pointers.values()];
      try { if (q) separation(p, q); }
      catch (error) { stop(); report((error as Error).message); return; }
      if (frame !== null) return;
      const saved = ++generation;
      frame = clock.request(() => {
        if (!owned() || frame === null || saved !== generation) return;
        frame = null; apply();
      });
    }
    function end(e: PointerEvent) {
      if (group !== contacts || e.pointerType !== 'touch' || !contacts.ids.has(e.pointerId)) return;
      contacts.ids.delete(e.pointerId);
      if (owned() && pointers.has(e.pointerId)) {
        if (e.type === 'pointercancel') stop();
        else {
          fenceFrame();
          pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
          apply(); // Final up and the other's latest position participate before rebase.
          if (owned()) {
            if (pointers.size === 1) gestures.finish(current.token!);
            else {
              pointers.delete(e.pointerId);
              // Fence segment/capture identity BEFORE release dispatches lost capture.
              rebase(); release(e.pointerId);
            }
          }
        }
      }
      if (!contacts.ids.size) drainCleanup();
    }
    function lost(e: PointerEvent) { if (owned() && pointers.has(e.pointerId)) stop(); }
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
