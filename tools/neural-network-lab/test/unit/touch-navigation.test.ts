import { withPrimary } from '../fixtures/document.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mountTouchNavigation } from '../../src/plot/touch-navigation.ts';
import { mountMousePan } from '../../src/plot/pan.ts';
import { mountWheelZoom } from '../../src/plot/wheel-zoom.ts';
import { createViewportGesture } from '../../src/plot/viewport-gesture.ts';
import { createViewportLock } from '../../src/plot/viewport-lock.ts';
import { createDocumentStore, createEmptyDocument } from '../../src/state/index.ts';

const V = { xMin: 2, xMax: 14, yMin: -12, yMax: 4 };
const N4 = { xMin: -1, xMax: 11, yMin: -16, yMax: 0 };
// N4 rationals: normalized 1/6 and 13/12 round in Float64 before g.1.
// Bound the resulting error to four ulps of the 16-unit span.
function n4(actual: typeof V) {
  for (const key of ['xMin', 'xMax', 'yMin', 'yMax'] as const)
    assert.ok(Math.abs(actual[key] - N4[key]) <= 4 * Number.EPSILON * 16, `${key}: ${actual[key]}`);
}
class Surface extends EventTarget {
  listeners = new Set<EventListenerOrEventListenerObject>();
  saved: { type: string; listener: EventListenerOrEventListenerObject }[] = [];
  override addEventListener(type: string, listener: EventListenerOrEventListenerObject | null, options?: any) {
    if (listener) { this.listeners.add(listener); this.saved.push({ type, listener }); }
    super.addEventListener(type, listener, options);
  }
  override removeEventListener(type: string, listener: EventListenerOrEventListenerObject | null, options?: any) {
    if (listener) this.listeners.delete(listener);
    super.removeEventListener(type, listener, options);
  }
}
function harness(viewport = V) {
  const win = new Surface(), doc = Object.assign(new Surface(), { defaultView: win, hidden: false });
  const captures = new Set<number>(), pending = new Map<number, () => void>(), saved: (() => void)[] = [];
  const timers = new Map<number, { cb: () => void; at: number }>(); let now = 0;
  let mouse: ReturnType<typeof mountMousePan> | undefined, wheel: ReturnType<typeof mountWheelZoom> | undefined;
  const rect = { left: 0, top: 0, width: 800, height: 600 };
  let next = 0, captureAction = () => {}, fitAction = () => {}, releaseAction = () => {}, fits = 0, forbidden = 0;
  const host = Object.assign(new Surface(), { ownerDocument: doc, dataset: {} as Record<string, string>, closest: () => null,
    matches: (selector: string) => selector === ':hover',
    getBoundingClientRect: () => rect, hasPointerCapture: (id: number) => captures.has(id),
    setPointerCapture(id: number) { captures.add(id); captureAction(); },
    releasePointerCapture(id: number) { captures.delete(id); releaseAction(); },
  });
  const store = createDocumentStore(withPrimary({ ...createEmptyDocument(), viewport }, { source: 'x' }));
  for (const key of ['beginTransaction', 'updateTransaction', 'commitTransaction', 'cancelTransaction'] as const) {
    const original = store[key];
    (store as any)[key] = (...args: any[]) => { if (store.isNotifying()) forbidden++; return (original as any)(...args); };
  }
  const lock = createViewportLock(), deferred: (() => void)[] = [], messages: string[] = [];
  const gestures = createViewportGesture(store, lock, () => { fits++; fitAction(); }, cb => deferred.push(cb));
  const clock = {
    request(cb: () => void) { saved.push(cb); pending.set(++next, cb); return next; }, cancel(id: number) { pending.delete(id); },
  };
  const touch = mountTouchNavigation(host as unknown as HTMLDivElement, store, m => messages.push(m), lock, gestures, clock);
  function competitors() {
    mouse = mountMousePan(host as unknown as HTMLDivElement, store, m => messages.push(m), clock, lock, gestures);
    wheel = mountWheelZoom(host as unknown as HTMLDivElement, store, m => messages.push(m), lock, gestures, {
      ...clock, now: () => now,
      timeout(cb, delay) { saved.push(cb); timers.set(++next, { cb, at: now + delay }); return next; },
      clearTimeout(id) { timers.delete(id); },
    });
  }
  function wheelEvent() {
    const e = Object.assign(new Event('wheel', { cancelable: true }), { clientX: 100, clientY: 100,
      deltaMode: 0, deltaY: -120, deltaX: 0, deltaZ: 0, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false });
    host.dispatchEvent(e); return e;
  }
  function tick(time: number) {
    now = time;
    for (const [id, timer] of [...timers]) if (timer.at <= time) { timers.delete(id); timer.cb(); }
  }
  function event(type: string, x = 100, y = 100, pointerId = 1, extra = {}, outside = false) {
    const e = Object.assign(new Event(type, { cancelable: true }), {
      pointerType: 'touch', pointerId, clientX: x, clientY: y,
      composedPath: () => outside ? [win] : [host, win], ...extra,
    });
    Object.defineProperty(e, 'target', { value: outside ? win : host });
    // Model capture phase on window then host bubbling for a new down.
    if (type === 'pointerdown') { win.dispatchEvent(e); if (!outside) host.dispatchEvent(e); }
    else (type === 'lostpointercapture' ? host : win).dispatchEvent(e);
    return e;
  }
  function flush() { const batch = [...pending.values()]; pending.clear(); batch.forEach(cb => cb()); }
  function drain() { deferred.splice(0).forEach(cb => cb()); }
  function clean() {
    touch.dispose(); mouse?.dispose(); wheel?.dispose(); gestures.dispose(); drain();
    assert.equal(timers.size, 0);
    assert.equal(pending.size, 0); assert.equal(captures.size, 0); assert.equal(win.listeners.size, 0);
    assert.equal(doc.listeners.size, 0); assert.equal(host.listeners.size, 0); assert.equal(forbidden, 0);
  }
  return { store, lock, gestures, touch, event, flush, drain, clean, pending, captures, saved, host, win, doc, rect, messages,
    competitors, wheelEvent, tick, timers,
    fits: () => fits, onCapture(fn: () => void) { captureAction = fn; }, onFit(fn: () => void) { fitAction = fn; },
    onRelease(fn: () => void) { releaseAction = fn; } };
}

test('h.1 N4: delayed begin, one latest frame, final up before frame, Undo/Redo and current source', () => {
  const h = harness(), start = h.store.getSnapshot();
  h.event('pointerdown'); assert.strictEqual(h.store.getSnapshot(), start); assert.equal(h.captures.size, 1);
  assert.equal(h.fits(), 0);
  for (let i = 1; i <= 100; i++) h.event('pointermove', 100 + i, 100);
  assert.equal(h.pending.size, 1); assert.strictEqual(h.store.getSnapshot(), start);
  h.event('pointerup', 300, -50);
  n4(h.store.getSnapshot().document.viewport);
  assert.deepEqual(h.store.getSnapshot().history, { undoDepth: 1, redoDepth: 0, transactionActive: false });
  assert.equal(h.fits(), 2); assert.equal(h.pending.size, 0); assert.equal(h.captures.size, 0);
  h.store.undo(); assert.deepEqual(h.store.getSnapshot().document.viewport, V);
  h.store.redo(); n4(h.store.getSnapshot().document.viewport);
  const after = h.store.getSnapshot(); h.saved.forEach(cb => cb()); assert.strictEqual(h.store.getSnapshot(), after);
  h.clean();
});

test('h.1: tap and changed-preview round trip preserve redo; unchanged frames never begin', () => {
  const h = harness(); h.store.dispatch({ type: 'set-viewport', viewport: N4 }); h.store.undo();
  const before = h.store.getSnapshot();
  h.event('pointerdown'); h.event('pointermove'); h.flush(); h.event('pointerup');
  assert.strictEqual(h.store.getSnapshot(), before); assert.equal(h.fits(), 0);
  h.event('pointerdown'); h.event('pointermove', 300, -50); h.flush();
  h.event('pointerup');
  assert.deepEqual(h.store.getSnapshot().document.viewport, V);
  assert.deepEqual(h.store.getSnapshot().history, before.history); h.clean();
});

test('h.1 N8: first invalid candidate leaves snapshot/revisions/redo intact; later failure rolls back with current source', () => {
  for (const preview of [false, true]) {
    const h = harness(); h.store.dispatch({ type: 'set-viewport', viewport: N4 }); h.store.undo();
    const before = h.store.getSnapshot(); h.event('pointerdown');
    if (preview) { h.event('pointermove', 300, -50); h.flush(); h.store.setExpressionSource('x+9'); }
    h.event('pointermove', 1e308, 1e308); h.flush();
    const after = h.store.getSnapshot(); assert.deepEqual(after.document.viewport, V);
    assert.deepEqual(after.history, before.history); assert.match(h.messages.at(-1)!, /Не вдалося/);
    if (preview) { assert.equal(after.document.expressionSource, 'x+9'); assert.ok(after.versions.viewportRevision > before.versions.viewportRevision); }
    else { assert.strictEqual(after, before); assert.equal(h.fits(), 0); }
    h.event('pointermove', 300, -50); h.flush(); h.event('pointerup', 300, -50);
    assert.strictEqual(h.store.getSnapshot(), after); h.clean();
  }
  // Finite endpoints with an unrenderable px/unit ratio fail on down, before capture.
  const h = harness({ ...V, xMin: 0, xMax: Number.MIN_VALUE }), s = h.store.getSnapshot();
  h.event('pointerdown'); assert.strictEqual(h.store.getSnapshot(), s); assert.equal(h.captures.size, 0); h.clean();
});

test('h.1: capture failure/reentrant lock/dispose reserve before observers without store transaction or leaked listeners', () => {
  for (const action of ['throw', 'lock', 'dispose', 'foreign']) {
    const h = harness(), before = h.store.getSnapshot();
    h.onCapture(() => {
      if (action === 'throw') throw new Error('capture failure');
      if (action === 'lock') h.lock.setLocked(true);
      if (action === 'dispose') h.touch.dispose();
      if (action === 'foreign') h.store.beginTransaction();
    });
    h.event('pointerdown'); assert.deepEqual(h.store.getSnapshot().document, before.document);
    assert.equal(h.store.getSnapshot().versions.viewportRevision, 0); assert.equal(h.captures.size, 0);
    if (action === 'throw' || action === 'dispose') assert.equal(h.win.listeners.size, 0);
    h.event('pointerup'); if (action === 'foreign') h.store.cancelTransaction(); h.clean();
  }
});

test('h.1: second/third touch outside cancel and drain in either up order; tail cannot start another gesture', () => {
  for (const first of [1, 2]) {
    const h = harness(); h.event('pointerdown'); h.event('pointermove', 300, -50); h.flush();
    h.event('pointerdown', 400, 400, 2, {}, true);
    assert.deepEqual(h.store.getSnapshot().document.viewport, V); assert.equal(h.captures.size, 0);
    h.event('pointerup', 0, 0, first); h.event('pointermove', 500, 500, 3 - first); h.flush();
    const before = h.store.getSnapshot(); h.event('pointerdown', 0, 0, 3); h.event('pointerup', 0, 0, 3 - first);
    h.event('pointermove', 300, -50, 3); h.flush(); assert.strictEqual(h.store.getSnapshot(), before);
    h.event('pointercancel', 0, 0, 3); assert.equal(h.win.listeners.size, 0);
    h.event('pointerdown'); h.event('pointerup', 300, -50); n4(h.store.getSnapshot().document.viewport); h.clean();
  }
});

test('h.1: every terminal path fences frames/capture, rolls back with current source and allows a fresh explicit contact', () => {
  for (const reason of ['pointercancel', 'lostpointercapture', 'lock', 'Escape', 'blur', 'hidden', 'resize', 'left', 'top', 'width', 'scroll', 'dispose']) {
    const h = harness(); h.event('pointerdown'); h.event('pointermove', 300, -50); h.flush();
    h.store.setExpressionSource('x+2'); h.event('pointermove', 400, 200);
    if (reason === 'lock') h.lock.setLocked(true);
    else if (reason === 'Escape') h.event('keydown', 0, 0, 1, { key: 'Escape' });
    else if (reason === 'hidden') { h.doc.hidden = true; h.doc.dispatchEvent(new Event('visibilitychange')); }
    else if (reason === 'dispose') h.touch.dispose();
    else if (['left', 'top', 'width', 'scroll'].includes(reason)) {
      h.rect[reason === 'scroll' ? 'top' : reason as 'left' | 'top' | 'width']++;
      if (reason === 'scroll') h.event('scroll'); else h.flush();
    } else h.event(reason);
    const after = h.store.getSnapshot(); assert.deepEqual(after.document.viewport, V, reason);
    assert.equal(after.document.expressionSource, 'x+2'); assert.equal(after.history.undoDepth, 0);
    assert.equal(after.history.transactionActive, false); assert.equal(h.pending.size, 0); assert.equal(h.captures.size, 0);
    h.saved.forEach(cb => cb()); assert.strictEqual(h.store.getSnapshot(), after);
    h.lock.setLocked(false); h.doc.hidden = false;
    if (!['blur', 'hidden', 'dispose'].includes(reason)) h.event('pointerup');
    if (reason !== 'dispose') { h.event('pointerdown'); h.event('pointerup', 300, -50); assert.equal(h.store.getSnapshot().history.undoDepth, 1, reason); }
    h.clean();
  }
});

test('h.1: fit cancellation before begin and update rechecks ownership/rect after observers', () => {
  for (const stage of ['begin', 'update']) for (const action of ['lock', 'dispose', 'rect', 'foreign']) {
    const h = harness(); h.event('pointerdown');
    if (stage === 'update') { h.event('pointermove', 300, -50); h.flush(); }
    h.onFit(() => {
      if (action === 'lock') { h.lock.setLocked(true); h.lock.setLocked(false); }
      if (action === 'dispose') h.touch.dispose();
      if (action === 'rect') h.rect.left++;
      if (action === 'foreign') { if (h.store.getSnapshot().history.transactionActive) h.store.cancelTransaction(); h.store.beginTransaction(); }
    });
    h.event('pointermove', 400, 200); h.flush();
    assert.deepEqual(h.store.getSnapshot().document.viewport, V, `${stage}/${action}`);
    assert.equal(h.store.getSnapshot().history.transactionActive, action === 'foreign');
    if (action === 'foreign') h.store.cancelTransaction(); h.clean();
  }
});

test('h.1: lock/dispose from begin/update notification defers rollback; stale callbacks cannot touch a foreign transaction', () => {
  for (const stage of ['begin', 'update']) for (const action of ['lock', 'dispose']) {
    const h = harness(); let fired = false;
    const off = h.store.subscribe(s => {
      if (!fired && s.history.transactionActive && (stage === 'begin' || s.versions.viewportRevision > 0)) {
        fired = true; if (action === 'lock') h.lock.setLocked(true); else h.touch.dispose();
      }
    });
    h.event('pointerdown'); h.event('pointermove', 300, -50); h.flush(); off();
    assert.equal(h.captures.size, 0); h.drain(); assert.deepEqual(h.store.getSnapshot().document.viewport, V);
    h.store.beginTransaction(); h.store.updateTransaction({ type: 'set-viewport', viewport: N4 }); const foreign = h.store.getSnapshot();
    h.saved.forEach(cb => cb()); h.event('pointerup', 500, 500); h.clean();
    assert.strictEqual(h.store.getSnapshot(), foreign); h.store.cancelTransaction();
  }
});

test('h.1: replacement/external end and reuse of pointerId cannot revive saved frames or listeners', () => {
  for (const action of ['replace', 'commit', 'cancel', 'reserved-foreign']) {
    const h = harness(); h.event('pointerdown');
    if (action !== 'reserved-foreign') { h.event('pointermove', 300, -50); h.flush(); h.event('pointermove', 400, 200); }
    if (action === 'replace') h.store.replaceDocument({ ...createEmptyDocument(), viewport: V });
    else if (action === 'commit') h.store.commitTransaction();
    else if (action === 'cancel') h.store.cancelTransaction();
    else h.store.beginTransaction();
    const stale = h.win.saved.slice(); h.event('pointerup');
    if (action === 'reserved-foreign') h.store.cancelTransaction();
    h.event('pointerdown'); h.event('pointermove', 200, 200); const fresh = h.store.getSnapshot();
    for (const { type, listener } of stale) {
      const e = Object.assign(new Event(type), { pointerId: 1, pointerType: 'touch', clientX: 500, clientY: 500, key: 'Escape' });
      if (typeof listener === 'function') listener(e); else listener.handleEvent(e);
    }
    h.saved.slice(0, -1).forEach(cb => cb()); assert.strictEqual(h.store.getSnapshot(), fresh);
    h.event('pointerup', 300, -50); assert.equal(h.captures.size, 0); h.clean();
  }
});

test('h.1: locked, pen, mouse and foreign transactions leave default/capture untouched; release cannot commit after lock', () => {
  const h = harness(); h.lock.setLocked(true); const before = h.store.getSnapshot();
  assert.equal(h.event('pointerdown').defaultPrevented, false);
  h.lock.setLocked(false);
  for (const pointerType of ['pen', 'mouse']) assert.equal(h.event('pointerdown', 100, 100, 1, { pointerType }).defaultPrevented, false);
  h.store.beginTransaction(); assert.equal(h.event('pointerdown').defaultPrevented, false); h.store.cancelTransaction();
  assert.deepEqual(h.store.getSnapshot().document, before.document); assert.equal(h.captures.size, 0);
  h.event('pointerdown'); h.event('pointermove', 300, -50); h.flush();
  h.onRelease(() => { h.lock.setLocked(true); h.lock.setLocked(false); }); h.event('pointerup', 300, -50);
  assert.deepEqual(h.store.getSnapshot().document.viewport, V); assert.equal(h.store.getSnapshot().history.undoDepth, 0); h.clean();
});

test('h.1: reserved contact excludes mouse/wheel begin; source-only edits survive delayed begin, foreign bounds revoke it', () => {
  for (const action of ['source', 'viewport', 'transaction']) {
    const h = harness(); h.event('pointerdown');
    assert.equal(h.gestures.begin(() => assert.fail('competing gesture must not acquire cleanup')), undefined);
    if (action === 'source') h.store.setExpressionSource('x+7');
    if (action === 'viewport') h.store.dispatch({ type: 'set-viewport', viewport: N4 });
    if (action === 'transaction') { h.store.beginTransaction(); h.store.cancelTransaction(); }
    const before = h.store.getSnapshot();
    h.event('pointermove', 300, -50); h.event('pointerup', 300, -50);
    if (action === 'source') {
      n4(h.store.getSnapshot().document.viewport); assert.equal(h.store.getSnapshot().document.expressionSource, 'x+7');
      h.store.undo(); assert.deepEqual(h.store.getSnapshot().document.viewport, V);
      assert.equal(h.store.getSnapshot().document.expressionSource, 'x+7');
    } else assert.strictEqual(h.store.getSnapshot(), before);
    h.clean();
  }
});

test('h.1: begin/update store observers changing rect cancel before commit, without any notification writes', () => {
  for (const stage of ['begin', 'update']) {
    const h = harness(); let changed = false;
    const off = h.store.subscribe(s => {
      if (!changed && s.history.transactionActive && (stage === 'begin' || s.versions.viewportRevision > 0)) {
        changed = true; h.rect.left++;
      }
    });
    h.event('pointerdown'); h.event('pointermove', 300, -50); h.flush(); off();
    assert.deepEqual(h.store.getSnapshot().document.viewport, V);
    assert.equal(h.store.getSnapshot().history.transactionActive, false);
    assert.equal(h.store.getSnapshot().history.undoDepth, 0); assert.equal(h.captures.size, 0); h.clean();
  }
});

test('h.1: rejected touch cannot clean up another controller\'s marker, capture or transaction', () => {
  const h = harness(), mouse = h.gestures.begin(() => {})!;
  h.host.dataset.panning = 'true'; h.captures.add(1);
  const before = h.store.getSnapshot();
  assert.equal(h.event('pointerdown', 100, 100, 2).defaultPrevented, false);
  assert.equal(h.host.dataset.panning, 'true'); assert.equal(h.captures.has(1), true);
  assert.strictEqual(h.store.getSnapshot(), before); assert.equal(h.gestures.owned(mouse), true);
  assert.equal(h.win.listeners.size, 0); assert.equal(h.doc.listeners.size, 0);
  h.gestures.cancel(mouse); h.captures.clear(); delete h.host.dataset.panning; h.clean();
});


const mousePointer = { pointerType: 'mouse', isPrimary: true, button: 0, buttons: 1 };
function resources(h: ReturnType<typeof harness>) {
  return { frames: h.pending.size, timers: h.timers.size, callbacks: h.saved.length,
    listeners: [h.win.saved.length, h.doc.saved.length, h.host.saved.length],
    capture: [...h.captures], marker: h.host.dataset.panning };
}

test('h.1 isolation A/B: deferred touch rejects real wheel/mouse controllers without default/resource/fit changes; tap/commit/rollback and reuse', () => {
  for (const terminal of ['tap', 'commit', 'cancel']) {
    const h = harness(); h.competitors();
    h.store.dispatch({ type: 'set-viewport', viewport: N4 }); h.store.undo();
    let pendingFit = true; h.onFit(() => { pendingFit = false; });
    const before = h.store.getSnapshot(); h.event('pointerdown', 100, 100, 2);
    assert.strictEqual(h.store.getSnapshot(), before); assert.equal(before.history.transactionActive, false);
    const ownedResources = resources(h);
    assert.deepEqual(ownedResources.capture, [2]); assert.equal(ownedResources.marker, 'true');
    for (let i = 0; i < 5; i++) {
      assert.equal(h.wheelEvent().defaultPrevented, false);
      assert.equal(h.event('pointerdown', 100, 100, 1, mousePointer).defaultPrevented, false);
      h.event('pointerup', 110, 100, 1, mousePointer);
    }
    assert.strictEqual(h.store.getSnapshot(), before); assert.equal(h.fits(), 0); assert.equal(pendingFit, true);
    assert.deepEqual(resources(h), ownedResources, 'rejection registers no callback/listener/frame/timer and preserves marker/capture');
    if (terminal !== 'tap') { h.event('pointermove', 300, -50, 2); h.flush(); n4(h.store.getSnapshot().document.viewport); }
    h.event(terminal === 'cancel' ? 'pointercancel' : 'pointerup', terminal === 'tap' ? 100 : 300, terminal === 'tap' ? 100 : -50, 2);
    const after = h.store.getSnapshot();
    if (terminal === 'tap') { assert.strictEqual(after, before); assert.equal(pendingFit, true); }
    else {
      assert.equal(pendingFit, false); assert.equal(after.history.undoDepth, terminal === 'commit' ? 1 : 0);
      if (terminal === 'cancel') { assert.deepEqual(after.document.viewport, V); assert.equal(after.history.redoDepth, 1); }
    }
    assert.equal(h.captures.size, 0); assert.equal(h.host.dataset.panning, undefined);
    assert.equal(h.event('pointerdown', 100, 100, 1, mousePointer).defaultPrevented, true);
    assert.equal(h.store.getSnapshot().history.transactionActive, true); assert.equal(h.captures.has(1), true);
    h.event('pointerup', 120, 100, 1, mousePointer);
    assert.equal(h.store.getSnapshot().history.undoDepth, after.history.undoDepth + 1);
    assert.equal(h.wheelEvent().defaultPrevented, true); assert.equal(h.store.getSnapshot().history.transactionActive, true);
    h.tick(180); assert.equal(h.store.getSnapshot().history.undoDepth, after.history.undoDepth + 2); h.clean();
  }
});

test('h.1 isolation reverse: active mouse/wheel retain resources and fit intent when touch and the other controller are rejected', () => {
  for (const owner of ['mouse', 'wheel']) {
    const h = harness(); h.competitors();
    if (owner === 'mouse') h.event('pointerdown', 100, 100, 1, mousePointer); else h.wheelEvent();
    const before = h.store.getSnapshot(), ownedResources = resources(h), fits = h.fits();
    assert.equal(before.history.transactionActive, true);
    assert.equal(h.event('pointerdown', 100, 100, 2).defaultPrevented, false);
    if (owner === 'mouse') assert.equal(h.wheelEvent().defaultPrevented, false);
    else assert.equal(h.event('pointerdown', 100, 100, 1, mousePointer).defaultPrevented, false);
    assert.strictEqual(h.store.getSnapshot(), before); assert.equal(h.fits(), fits);
    assert.deepEqual(resources(h), ownedResources);
    if (owner === 'mouse') h.event('pointerup', 120, 100, 1, mousePointer); else h.tick(180);
    assert.equal(h.store.getSnapshot().history.undoDepth, 1);
    assert.equal(h.event('pointerdown', 100, 100, 2).defaultPrevented, true);
    h.event('pointerup', 120, 100, 2); assert.equal(h.store.getSnapshot().history.undoDepth, 2); h.clean();
  }
});

const N5 = { xMin: 2.75, xMax: 8.75, yMin: -6, yMax: 2 };
function bounds(actual: typeof V, expected: typeof V) {
  // Independent rational expectations; account for normalized Float64 anchors.
  for (const k of ['xMin', 'xMax', 'yMin', 'yMax'] as const)
    assert.ok(Math.abs(actual[k] - expected[k]) <= 32 * Number.EPSILON * 16, `${k}: ${actual[k]} ≠ ${expected[k]}`);
}
function pair(h: ReturnType<typeof harness>) {
  h.event('pointerdown', 100, 150, 7); h.event('pointerdown', 300, 150, 42);
}
function n6Pinch(h: ReturnType<typeof harness>) {
  h.event('pointerdown'); h.event('pointermove', 300, -50);
  h.event('pointerdown', 100, 350, 2); // Flush N4 before its frame.
  h.event('pointermove', 400, -250); h.event('pointermove', 0, 550, 2);
}

test('h.2 N5: stable non-primary IDs, baseline (no recursive drift), latest frame, final up and one Undo/Redo', () => {
  for (const frames of [false, true]) for (const first of [7, 42]) {
    const h = harness(), start = h.store.getSnapshot(); pair(h);
    assert.strictEqual(h.store.getSnapshot(), start); assert.equal(h.fits(), 0); assert.deepEqual([...h.captures], [7, 42]);
    for (let x = 302; x <= 500; x += 2) { h.event('pointermove', x, 150, 42); if (frames) h.flush(); }
    assert.equal(h.pending.size, frames ? 0 : 1);
    h.event('pointerup', first === 7 ? 100 : 500, 150, first);
    assert.deepEqual(h.store.getSnapshot().document.viewport, N5);
    assert.equal(h.store.getSnapshot().history.transactionActive, true);
    assert.equal(h.store.getSnapshot().history.undoDepth, 0);
    h.event('pointerup', first === 7 ? 500 : 100, 150, first === 7 ? 42 : 7);
    assert.deepEqual(h.store.getSnapshot().document.viewport, N5);
    assert.deepEqual(h.store.getSnapshot().history, { undoDepth: 1, redoDepth: 0, transactionActive: false });
    h.store.undo(); assert.deepEqual(h.store.getSnapshot().document.viewport, V);
    h.store.redo(); assert.deepEqual(h.store.getSnapshot().document.viewport, N5); h.clean();
  }
});

test('h.2 N6: pan → pinch → either survivor pan; both up coordinates and latest other position before rAF', () => {
  for (const lifted of [1, 2]) {
    const h = harness(); n6Pinch(h); n4(h.store.getSnapshot().document.viewport); assert.equal(h.pending.size, 1);
    h.event('pointerup', lifted === 1 ? 400 : 0, lifted === 1 ? -250 : 550, lifted);
    bounds(h.store.getSnapshot().document.viewport, { xMin: .5, xMax: 6.5, yMin: -10, yMax: -2 });
    const survivor = 3 - lifted, x = survivor === 1 ? 400 : 0, y = survivor === 1 ? -250 : 550;
    h.event('pointerup', x + 80, y, survivor);
    bounds(h.store.getSnapshot().document.viewport, { xMin: -1 / 10, xMax: 59 / 10, yMin: -10, yMax: -2 });
    assert.equal(h.store.getSnapshot().history.undoDepth, 1);
    h.store.undo(); assert.deepEqual(h.store.getSnapshot().document.viewport, V); h.clean();
  }
  const h = harness(); pair(h);
  h.event('pointermove', 120, 150, 7); // Other pointer's latest, not yet flushed.
  h.event('pointerup', 520, 150, 42); // Final position changes centroid AND distance.
  bounds(h.store.getSnapshot().document.viewport, { xMin: 2.6, xMax: 8.6, yMin: -6, yMax: 2 });
  h.event('pointerup', 120, 150, 7); h.clean();
});

test('h.2: equal distance pans centroid, stationary centroid zooms; rotation does not rotate axes', () => {
  for (const [p, q, expected] of [
    [[120, 120], [320, 120], { xMin: 1.7, xMax: 13.7, yMin: -12.8, yMax: 3.2 }],
    [[0, 150], [400, 150], { xMin: 3.5, xMax: 9.5, yMin: -6, yMax: 2 }],
    [[200, 50], [200, 250], V],
  ] as const) {
    const h = harness(); pair(h); h.event('pointermove', ...p, 7); h.event('pointermove', ...q, 42); h.flush();
    bounds(h.store.getSnapshot().document.viewport, expected);
    h.event('pointerup', ...p, 7); h.event('pointerup', ...q, 42); h.clean();
  }
});

test('h.2: repeated rebases/reused ID fence old frames and expected lost capture before continuing one transaction', () => {
  const h = harness(); pair(h); h.event('pointermove', 500, 150, 42);
  const stale = h.saved.at(-1)!;
  h.event('pointerup', 500, 150, 42); assert.deepEqual(h.store.getSnapshot().document.viewport, N5);
  h.onRelease(() => h.event('lostpointercapture', 0, 0, 42));
  h.event('pointerdown', 500, 150, 42);
  h.event('pointermove', 700, 150, 42); const before = h.store.getSnapshot(); stale();
  assert.strictEqual(h.store.getSnapshot(), before); h.flush();
  bounds(h.store.getSnapshot().document.viewport, { xMin: 3, xMax: 7, yMin: -4, yMax: 4 / 3 });
  h.event('pointerup', 700, 150, 42); assert.equal(h.captures.has(7), true);
  h.event('pointerdown', 700, 150, 42); h.event('pointerup', 700, 150, 42); h.event('pointerup', 100, 150, 7);
  assert.equal(h.store.getSnapshot().history.undoDepth, 1); h.store.undo(); assert.deepEqual(h.store.getSnapshot().document.viewport, V); h.clean();
});

test('h.2: deferred pair tap and exact pinch roundtrip keep redo and fit until changed valid preview', () => {
  const h = harness(); h.store.dispatch({ type: 'set-viewport', viewport: N5 }); h.store.undo(); const start = h.store.getSnapshot();
  pair(h); h.event('pointerup', 300, 150, 42); h.event('pointerup', 100, 150, 7);
  assert.strictEqual(h.store.getSnapshot(), start); assert.equal(h.fits(), 0);
  pair(h); h.event('pointermove', 500, 150, 42); h.flush(); h.event('pointermove', 300, 150, 42); h.flush();
  h.event('pointerup', 300, 150, 42); h.event('pointerup', 100, 150, 7);
  assert.deepEqual(h.store.getSnapshot().document.viewport, V); assert.deepEqual(h.store.getSnapshot().history, start.history); h.clean();
});

test('h.2 N8: zero baseline/current distance, invalid positions/scale/precision atomically refuse and drain', () => {
  for (const preview of [false, true]) for (const reason of ['baseline-zero', 'current-zero', 'infinite', 'nan', 'overflow']) {
    const h = harness(); h.store.dispatch({ type: 'set-viewport', viewport: N5 }); h.store.undo();
    const before = h.store.getSnapshot();
    if (reason === 'baseline-zero') {
      h.event('pointerdown', 100, 150, 7);
      if (preview) { h.event('pointermove', 120, 150, 7); h.flush(); }
      h.event('pointerdown', preview ? 120 : 100, 150, 42);
    } else {
      pair(h);
      if (preview) { h.event('pointermove', 500, 150, 42); h.flush(); h.store.setExpressionSource('x+9'); }
      const x = reason === 'current-zero' ? 100 : reason === 'infinite' ? Infinity : reason === 'nan' ? NaN : 1e308;
      h.event('pointermove', x, 150, 42); h.flush();
    }
    const after = h.store.getSnapshot(); assert.deepEqual(after.document.viewport, V, reason); assert.deepEqual(after.history, before.history);
    if (!preview) { assert.strictEqual(after, before); assert.equal(h.fits(), 0); }
    assert.equal(h.captures.size, 0); assert.match(h.messages.at(-1)!, /Не вдалося/);
    h.event('pointerup', 0, 0, 7); h.event('pointercancel', 0, 0, 42); assert.equal(h.win.listeners.size, 0); h.clean();
  }
  for (const v of [{ ...V, xMin: 1, xMax: 1 + 2 ** -52 },
    { xMin: 2 ** 1023, xMax: 1.5 * 2 ** 1023, yMin: -1.5 * 2 ** 1023, yMax: -(2 ** 1023) }]) {
    const h = harness(v), before = h.store.getSnapshot(); pair(h);
    h.event('pointermove', v.xMin === 1 ? 500 : 150, 150, 42); h.flush();
    assert.strictEqual(h.store.getSnapshot(), before); assert.equal(h.fits(), 0); assert.equal(h.captures.size, 0); h.clean();
  }
});

test('h.2: third contact inside/outside rolls back all segments and drains all IDs in arbitrary order', () => {
  for (const outside of [false, true]) for (const order of [[1, 2, 3], [3, 1, 2], [2, 3, 1]]) {
    const h = harness(); n6Pinch(h); h.event('pointerup', 0, 550, 2);
    h.event('pointerup', 480, -250); // Complete N6; next gesture has multiple rebases before cancellation.
    const start = h.store.getSnapshot(); n6Pinch(h); h.event('pointerup', 0, 550, 2);
    h.event('pointerdown', 100, 350, 2); h.event('pointermove', 500, -250); h.flush();
    h.store.setExpressionSource('x+8'); h.event('pointerdown', 200, 200, 3, {}, outside);
    assert.deepEqual(h.store.getSnapshot().document.viewport, start.document.viewport);
    assert.equal(h.store.getSnapshot().document.expressionSource, 'x+8');
    assert.deepEqual(h.store.getSnapshot().history, start.history); assert.equal(h.captures.size, 0);
    for (const id of order) { h.event('pointermove', 600, 600, id); h.event('pointerup', 600, 600, id, {}, true); }
    assert.equal(h.win.listeners.size, 0); h.clean();
  }
});

test('h.2: every terminal path in pinch and rebased pan restores entire contact with current source; stale callbacks/listeners cannot revive IDs', () => {
  for (const phase of ['pinch', 'remaining']) for (const reason of ['pointercancel', 'lostpointercapture', 'lock', 'Escape', 'blur', 'hidden', 'resize', 'rect', 'dispose']) {
    const h = harness(); n6Pinch(h); h.flush();
    if (phase === 'remaining') h.event('pointerup', 0, 550, 2);
    h.event('pointermove', 480, -250); h.store.setExpressionSource('x+4');
    if (reason === 'lock') h.lock.setLocked(true);
    else if (reason === 'Escape') h.event('keydown', 0, 0, 1, { key: 'Escape' });
    else if (reason === 'hidden') { h.doc.hidden = true; h.doc.dispatchEvent(new Event('visibilitychange')); }
    else if (reason === 'dispose') h.touch.dispose();
    else if (reason === 'rect') { h.rect.left++; h.flush(); }
    else h.event(reason);
    h.drain(); const after = h.store.getSnapshot();
    assert.deepEqual(after.document.viewport, V, `${phase}/${reason}`); assert.equal(after.document.expressionSource, 'x+4');
    assert.equal(after.history.undoDepth, 0); assert.equal(after.history.transactionActive, false);
    assert.equal(h.captures.size, 0); assert.equal(h.pending.size, 0);
    const stale = h.win.saved.slice(); h.saved.forEach(cb => cb());
    h.event('pointerup'); h.event('pointerup', 0, 0, 2); h.lock.setLocked(false); h.doc.hidden = false;
    if (reason !== 'dispose') {
      pair(h); h.event('pointermove', 500, 150, 42); const fresh = h.store.getSnapshot();
      for (const { type, listener } of stale) {
        const e = Object.assign(new Event(type), { pointerId: 7, pointerType: 'touch', clientX: 500, clientY: 500, key: 'Escape' });
        if (typeof listener === 'function') listener(e); else listener.handleEvent(e);
      }
      assert.strictEqual(h.store.getSnapshot(), fresh); h.event('pointerup', 500, 150, 42); h.event('pointerup', 100, 150, 7);
    }
    h.clean();
  }
});

test('h.2: second capture failure/reentrant lock/dispose/foreign transaction cancel entire gesture without notification writes', () => {
  for (const action of ['throw', 'lock', 'dispose', 'foreign']) for (const preview of [false, true]) {
    const h = harness(); h.event('pointerdown');
    if (preview) { h.event('pointermove', 300, -50); h.flush(); }
    h.onCapture(() => {
      if (action === 'throw') throw new Error('second capture failed');
      if (action === 'lock') h.lock.setLocked(true);
      if (action === 'dispose') h.touch.dispose();
      if (action === 'foreign') { if (h.store.getSnapshot().history.transactionActive) h.store.cancelTransaction(); h.store.beginTransaction(); }
    });
    h.event('pointerdown', 100, 350, 2); assert.deepEqual(h.store.getSnapshot().document.viewport, V);
    assert.equal(h.captures.size, 0); assert.equal(h.store.getSnapshot().history.transactionActive, action === 'foreign');
    if (action === 'foreign') h.store.cancelTransaction(); h.event('pointerup'); h.event('pointerup', 100, 350, 2); h.clean();
  }
});

test('h.2: pinch fit/begin/update observers recheck rect/ownership; external end/replacement cannot touch same-epoch foreign transaction', () => {
  for (const stage of ['fit', 'begin', 'update']) for (const action of (stage === 'fit' ? ['lock', 'dispose', 'rect', 'foreign', 'replace'] : ['lock', 'dispose', 'rect'])) {
    const h = harness(); pair(h); let fired = false;
    function act() {
      if (fired) return; fired = true;
      if (action === 'lock') { h.lock.setLocked(true); h.lock.setLocked(false); }
      if (action === 'dispose') h.touch.dispose();
      if (action === 'rect') h.rect.top++;
      if (action === 'foreign') { if (h.store.getSnapshot().history.transactionActive) h.store.cancelTransaction(); h.store.beginTransaction(); }
      if (action === 'replace') h.store.replaceDocument({ ...createEmptyDocument(), viewport: N4 });
    }
    // Store mutations from notification are prohibited: foreign/replace occur
    // in fit observer; store observers exercise synchronous lock/rect/dispose.
    const off = h.store.subscribe(s => {
      if (stage !== 'fit' && s.history.transactionActive && (stage === 'begin' || s.versions.viewportRevision > 0)) act();
    });
    if (stage === 'fit') h.onFit(act);
    h.event('pointermove', 500, 150, 42); h.flush(); off(); h.drain();
    assert.deepEqual(h.store.getSnapshot().document.viewport, action === 'replace' ? N4 : V, `${stage}/${action}`);
    assert.equal(h.captures.size, 0); assert.equal(h.store.getSnapshot().history.transactionActive, action === 'foreign');
    if (action === 'foreign') {
      h.store.updateTransaction({ type: 'set-viewport', viewport: N5 }); const foreign = h.store.getSnapshot();
      h.saved.forEach(cb => cb()); h.event('pointerup', 500, 150, 42); h.event('pointerup', 100, 150, 7);
      assert.strictEqual(h.store.getSnapshot(), foreign); h.store.cancelTransaction();
    }
    h.clean();
  }
  for (const terminal of ['commit', 'cancel', 'replace']) {
    const h = harness(); n6Pinch(h); h.flush();
    if (terminal === 'replace') h.store.replaceDocument({ ...createEmptyDocument(), viewport: V });
    else if (terminal === 'commit') h.store.commitTransaction(); else h.store.cancelTransaction();
    h.store.beginTransaction(); const foreign = h.store.getSnapshot(); h.saved.forEach(cb => cb());
    h.event('pointerup', 400, -250); h.event('pointerup', 0, 550, 2); h.clean(); assert.strictEqual(h.store.getSnapshot(), foreign);
    h.store.cancelTransaction();
  }
});


test('h.2: transient zero separation cancels before rAF; multi-segment exact roundtrip preserves redo', () => {
  const h = harness(); h.store.dispatch({ type: 'set-viewport', viewport: N5 }); h.store.undo();
  const before = h.store.getSnapshot(); pair(h);
  h.event('pointermove', 100, 150, 42); h.event('pointermove', 500, 150, 42); h.flush();
  assert.strictEqual(h.store.getSnapshot(), before); assert.equal(h.fits(), 0); assert.equal(h.captures.size, 0);
  h.event('pointerup', 500, 150, 42); h.event('pointerup', 100, 150, 7);
  pair(h); h.event('pointermove', 500, 150, 42); h.event('pointerup', 500, 150, 42);
  h.event('pointerdown', 500, 150, 42); h.event('pointerup', 300, 150, 42); h.event('pointerup', 100, 150, 7);
  assert.deepEqual(h.store.getSnapshot().document.viewport, V); assert.deepEqual(h.store.getSnapshot().history, before.history); h.clean();
});
