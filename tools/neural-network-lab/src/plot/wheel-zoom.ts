import type { DocumentStore, Viewport } from '../state/index.ts';
import type { ViewportLock } from './viewport-lock.ts';
import type { ViewportGesture, ViewportGestureCoordinator } from './viewport-gesture.ts';
import { clientToViewportAnchor, normalizeWheelDelta, transformViewport, wheelAxis, wheelScale } from './viewport-transform.ts';
import type { ClientRect, RendererExtent, ViewportAnchor } from './viewport-transform.ts';

export interface WheelClock {
  now(): number;
  request(callback: () => void): number;
  cancel(id: number): void;
  timeout(callback: () => void, delay: number): number;
  clearTimeout(id: number): void;
}
const browserClock: WheelClock = {
  now: () => performance.now(), request: cb => requestAnimationFrame(cb), cancel: id => cancelAnimationFrame(id),
  timeout: (cb, delay) => window.setTimeout(cb, delay), clearTimeout: id => window.clearTimeout(id),
};
const idle = 180;
type Mode = 'plain'|'ctrl'|'x'|'y';
type Cursor = { x: number; y: number; motion: number };
type Tail = { mode: Mode; last: number; cursor: Cursor };
type Burst = Tail & {
  token?: ViewportGesture; rect: ClientRect; extent: RendererExtent; anchor: ViewportAnchor;
  total: number; candidate: Viewport; frame: number | null; frameGeneration: number;
  normal: boolean; detach: () => void;
};

/** Host-local wheel input. Arithmetic is g.1; transaction authority is session-owned g.2. */
export function mountWheelZoom(host: HTMLDivElement, store: DocumentStore, report: (message: string) => void,
  lock: ViewportLock, gestures: ViewportGestureCoordinator, clock = browserClock) {
  const doc = host.ownerDocument, win = doc.defaultView!;
  let burst: Burst | undefined, tail: Tail | undefined, disposed = false;
  let mousePosition: {x:number;y:number}|undefined;
  let mouseMotion = 0;
  // Replacing an accepted SVG point can clear CSS :hover without a physical
  // mouse leave. Remember actual mouse motion, then re-hit-test its CURRENT
  // position; an old queued wheel must still fail after the pointer leaves.
  const rememberMouse=(event:PointerEvent)=>{if(!disposed&&event.pointerType==='mouse'&&Number.isFinite(event.clientX)&&Number.isFinite(event.clientY)){
    if(!mousePosition||mousePosition.x!==event.clientX||mousePosition.y!==event.clientY)mouseMotion++;
    mousePosition={x:event.clientX,y:event.clientY};
  }};
  const forgetMouse=()=>{mousePosition=undefined;};
  let timer: number | null = null, timerGeneration = 0;
  function clearTimer() {
    if (timer !== null) clock.clearTimeout(timer);
    timer = null; timerGeneration++;
  }
  function arm(state: Tail) {
    clearTimer();
    const generation = timerGeneration;
    timer = clock.timeout(() => {
      if (disposed || generation !== timerGeneration || (burst !== state && tail !== state)) return;
      timer = null;
      if (clock.now() - state.last < idle) { arm(state); return; }
      if (burst === state) finish(burst);
      else { tail = undefined; clearTimer(); }
    }, Math.max(0, idle - (clock.now() - state.last)));
  }
  const owned = (b: Burst) => !disposed && burst === b && !!b.token && gestures.owned(b.token);
  const sameRect = (b: Burst) => {
    const r = host.getBoundingClientRect();
    return r.left === b.rect.left && r.top === b.rect.top && r.width === b.rect.width && r.height === b.rect.height;
  };
  function cancel() { if (burst) gestures.cancel(burst.token); }
  function apply(b: Burst) {
    if (!owned(b)) return;
    if (!sameRect(b)) { cancel(); return; }
    gestures.preview(b.token!, b.candidate, () => sameRect(b));
    // Fit-cancel and store observers can synchronously change layout.
    if (owned(b) && !sameRect(b)) cancel();
  }
  function finish(b: Burst) {
    if (!owned(b)) return;
    apply(b); // Flush even when the last frame has not been delivered.
    if (!owned(b)) return;
    b.normal = true;
    gestures.finish(b.token!);
  }
  function fail(mode: Mode, now: number, cursor: Cursor, error: unknown) {
    cancel();
    if (disposed) return;
    tail = { mode, last: now, cursor }; arm(tail);
    report((error as Error).message);
  }
  function wheel(event: WheelEvent) {
    if (disposed) return;
    const now = clock.now();
    // A delayed timer does not merge events across the deadline.
    if (burst && now - burst.last >= idle) finish(burst);
    if (tail && now - tail.last >= idle) { tail = undefined; clearTimer(); }
    if (disposed) return;
    if (burst && !sameRect(burst)) cancel();
    const rect = host.getBoundingClientRect();
    // A queued wheel can still target this host with old inside coordinates
    // after mouseleave committed its burst. Current hover, not that delivery,
    // determines whether the pointer still belongs to the plane.
    const actualInside=mousePosition?mousePosition.x>=rect.left&&mousePosition.x<=rect.left+rect.width&&mousePosition.y>=rect.top&&mousePosition.y<=rect.top+rect.height&&host.contains(doc.elementFromPoint(mousePosition.x,mousePosition.y)):host.matches(':hover');
    const outside = !actualInside || event.clientX < rect.left || event.clientX > rect.left + rect.width
      || event.clientY < rect.top || event.clientY > rect.top + rect.height;
    const excluded = event.composedPath().some(node =>
      typeof (node as Element)?.matches === 'function'
      && (node as Element).matches('button:not(.plot-point-handle), input, select, textarea, a, [contenteditable], math-field'));
    const cursor: Cursor = { x: event.clientX, y: event.clientY, motion: mouseMotion };
    const previous = burst ?? tail;
    // A preview moves the axis lines, not the physical cursor. Keep this
    // classification (also during cancelled momentum) until actual motion.
    const stationary = previous && previous.cursor.x === cursor.x && previous.cursor.y === cursor.y
      && previous.cursor.motion === cursor.motion;
    const selectedAxis=event.shiftKey&&!event.ctrlKey&&!event.altKey&&!event.metaKey
      ? stationary && (previous.mode==='x'||previous.mode==='y') ? previous.mode
        : wheelAxis(store.getSnapshot().document.viewport,cursor,rect) : undefined;
    const inputMode:Mode=selectedAxis??(event.ctrlKey?'ctrl':'plain');
    const unsupported=event.metaKey||event.altKey||(event.shiftKey&&!selectedAxis);
    // Read mode BEFORE delta (some UAs adapt the delta units on access).
    const mode = event.deltaMode, dy = event.deltaY, dx = event.deltaX, dz = event.deltaZ;
    // Observe the cancelled class even while leaving its native default alone.
    // Unlock/return inside must not revive momentum that never became quiet.
    if (tail && tail.mode === inputMode && dy !== 0) { tail.last = now; arm(tail); }
    // An uncancellable signal must never flush a pending zoom into a commit,
    // including at a modifier/inside boundary.
    if (!event.cancelable) { cancel(); return; }
    if (burst && (outside || excluded || unsupported || inputMode !== burst.mode)) finish(burst);
    if (disposed || lock.getSnapshot() || outside || excluded || unsupported
      || event.defaultPrevented || (burst ? !owned(burst) : !gestures.canBegin())) return;
    const valid = [0, 1, 2].includes(mode) && [dx, dy, dz].every(Number.isFinite);
    if (valid && dy === 0) return; // Neither starts nor extends an idle deadline.
    event.preventDefault();
    if (!event.defaultPrevented) { cancel(); return; }
    if (tail && tail.mode === inputMode) { tail.last = now; arm(tail); return; }
    if (tail) { tail = undefined; clearTimer(); }
    try {
      if (!valid) throw new RangeError('Не вдалося масштабувати вид: некоректні дані коліщатка.');
      const extent = burst?.extent ?? { width: Math.floor(rect.width), height: Math.floor(rect.height) };
      const anchor = burst?.anchor ?? clientToViewportAnchor({ x: event.clientX, y: event.clientY }, rect, extent);
      const total = (burst?.total ?? 0) + normalizeWheelDelta(mode, dy, extent.height);
      const candidate = transformViewport(burst?.token?.viewport ?? store.getSnapshot().document.viewport,
        anchor, anchor, wheelScale(total), extent, selectedAxis);
      if (!burst) {
        const b: Burst = { mode: inputMode, last: now, cursor, rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
          extent, anchor, total, candidate, frame: null, frameGeneration: 0, normal: false, detach };
        burst = b; // Reserve before begin can notify reentrant observers.
        function stop() { if (burst === b) cancel(); }
        function key(e: KeyboardEvent) {
          if (owned(b) && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); stop(); }
        }
        function hidden() { if (doc.hidden) stop(); }
        function leave(event:MouseEvent) {
          if(!owned(b))return;
          mousePosition=Number.isFinite(event.clientX)&&Number.isFinite(event.clientY)?{x:event.clientX,y:event.clientY}:undefined;
          // The next native wheel can target an unrelated element. Finish
          // before its scroll changes the rect; finish still rejects a rect
          // already changed by resize/layout and keeps all ownership guards.
          finish(b);
        }
        function detach() {
          if (burst !== b) return;
          burst = undefined; clearTimer();
          if (b.frame !== null) clock.cancel(b.frame);
          b.frame = null; b.frameGeneration++;
          win.removeEventListener('blur', stop); win.removeEventListener('resize', stop);
          win.removeEventListener('keydown', key, true); doc.removeEventListener('visibilitychange', hidden);
          host.removeEventListener('mouseleave', leave);
          // Cleanup may run inside store notification: no store writes here.
          if (!b.normal && !disposed) { tail = { mode: b.mode, last: b.last, cursor: b.cursor }; arm(tail); }
        }
        b.token = gestures.begin(detach);
        if (!b.token || !owned(b)) { detach(); return; }
        win.addEventListener('blur', stop); win.addEventListener('resize', stop);
        win.addEventListener('keydown', key, true); doc.addEventListener('visibilitychange', hidden);
        host.addEventListener('mouseleave', leave, { passive: true });
      }
      const b = burst!;
      if (!owned(b)) return;
      b.total = total; b.candidate = candidate; b.last = now; b.cursor = cursor;
      arm(b); report('');
      if (!owned(b)) return;
      if (b.frame !== null) return;
      const generation = ++b.frameGeneration;
      b.frame = clock.request(() => {
        if (!owned(b) || b.frame === null || generation !== b.frameGeneration) return;
        b.frame = null; apply(b);
      });
    } catch (error) { fail(inputMode, now, cursor, error); }
  }
  host.addEventListener('wheel', wheel, { passive: false });
  win.addEventListener('pointermove',rememberMouse,{capture:true,passive:true});
  win.addEventListener('pointerout',rememberMouse,{capture:true,passive:true});
  win.addEventListener('blur',forgetMouse);
  return {
    cancel,
    dispose() {
      if (disposed) return;
      disposed = true; cancel(); tail = undefined; clearTimer();
      host.removeEventListener('wheel', wheel);
      win.removeEventListener('pointermove',rememberMouse,true);win.removeEventListener('pointerout',rememberMouse,true);win.removeEventListener('blur',forgetMouse);mousePosition=undefined;
    },
  };
}
