import { withPrimary } from '../fixtures/document.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { wheelAxis, transformViewport } from '../../src/plot/viewport-transform.ts';
import { mountWheelZoom } from '../../src/plot/wheel-zoom.ts';
import { createViewportGesture } from '../../src/plot/viewport-gesture.ts';
import { createViewportLock } from '../../src/plot/viewport-lock.ts';
import { createDocumentStore, createEmptyDocument } from '../../src/state/index.ts';

const V = { xMin: 2, xMax: 14, yMin: -12, yMax: 4 };
const N1 = { xMin: 3.5, xMax: 9.5, yMin: -6, yMax: 2 };
function setup(viewport = V) {
  let time = 0, id = 0, fits = 0, forbidden = 0, hovering = true, onFit = () => {};
  const frames = new Map<number, () => void>(), timers = new Map<number, { cb: () => void; at: number }>();
  const wheelCallbacks: EventListener[] = [];
  const saved: (() => void)[] = [], listeners: (() => void)[] = [], deferred: (() => void)[] = [];
  function target() {
    const t = new EventTarget(), add = t.addEventListener.bind(t), remove = t.removeEventListener.bind(t);
    const live = new Map<string, Set<EventListenerOrEventListenerObject>>();
    t.addEventListener = (type, cb, options) => {
      if (type === 'wheel') wheelCallbacks.push(cb as EventListener);
      if (type !== 'wheel') listeners.push(() => (cb as EventListener)(Object.assign(new Event(type), type === 'keydown' ? { key: 'Escape' } : {})));
      if (cb) { const set = live.get(type) ?? new Set(); set.add(cb); live.set(type, set); }
      add(type, cb, options);
    };
    t.removeEventListener = (type, cb, options) => { if (cb) live.get(type)?.delete(cb); remove(type, cb, options); };
    return Object.assign(t, { listenerCount: (type: string) => live.get(type)?.size ?? 0 });
  }
  const outside = target();
  const win = target(), doc = Object.assign(target(), { defaultView: win, hidden: false });
  const rect = { left: 10, top: 20, width: 800, height: 600 };
  const host = Object.assign(target(), { ownerDocument: doc, getBoundingClientRect: () => rect,
    matches: (selector: string) => selector === ':hover' && hovering,contains:()=>true });
  Object.assign(doc,{elementFromPoint:()=>host});
  const store = createDocumentStore(withPrimary({ ...createEmptyDocument(), viewport }, { source: 'x' }));
  for (const key of ['beginTransaction', 'updateTransaction', 'commitTransaction', 'cancelTransaction'] as const) {
    const original = store[key];
    (store as any)[key] = (...args: any[]) => { if (store.isNotifying()) forbidden++; return (original as any)(...args); };
  }
  const lock = createViewportLock(), messages: string[] = [];
  const gestures = createViewportGesture(store, lock, () => { fits++; onFit(); }, cb => deferred.push(cb));
  const clock = {
    now: () => time,
    request(cb: () => void) { saved.push(cb); frames.set(++id, cb); return id; }, cancel(n: number) { frames.delete(n); },
    timeout(cb: () => void, delay: number) { saved.push(cb); timers.set(++id, { cb, at: time + delay }); return id; },
    clearTimeout(n: number) { timers.delete(n); },
  };
  let wheel = mountWheelZoom(host as any, store, m => messages.push(m), lock, gestures, clock);
  function createEvent(extra: Record<string, unknown> = {}, cancelable = true) {
    return Object.assign(new Event('wheel', { cancelable }), { clientX: 210, clientY: 170,
      deltaMode: 0, deltaY: -600, deltaX: 0, deltaZ: 0, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...extra });
  }
  function event(extra: Record<string, unknown> = {}, cancelable = true) {
    const e = createEvent(extra, cancelable);
    host.dispatchEvent(e); return e;
  }
  function frame() { const batch = [...frames.values()]; frames.clear(); batch.forEach(cb => cb()); }
  function tick(t: number, deliver = true) {
    time = t;
    if (deliver) for (const [n, v] of [...timers]) if (v.at <= time) { timers.delete(n); v.cb(); }
  }
  return { host, outside, win, doc, store, lock, gestures, event, createEvent, frame, tick, frames, timers, saved, listeners, wheelCallbacks, rect, messages,
    hover(value: boolean) { hovering = value; },
    fits: () => fits, forbidden: () => forbidden, onFit(fn: () => void) { onFit = fn; },
    cancel: () => wheel.cancel(), dispose: () => wheel.dispose(), drain: () => deferred.splice(0).forEach(cb => cb()),
    remount() { wheel.dispose(); wheel = mountWheelZoom(host as any, store, m => messages.push(m), lock, gestures, clock); } };
}

test('g.3 N1/N3: all deltas accumulated, fixed anchor despite moving cursor, one frame/Undo, all modes/frequencies', () => {
  for (const [mode, count, delta] of [[0, 6, -100], [0, 60, -10], [0, 600, -1], [1, 1, -37.5], [2, 1, -1]]) {
    const h = setup(), before = h.store.getSnapshot();
    for (let i = 0; i < count; i++) assert.equal(h.event({ deltaMode: mode, deltaY: delta,
      clientX: i === 0 ? 210 : 400, clientY: i === 0 ? 170 : 400 }).defaultPrevented, true);
    assert.equal(h.frames.size, 1); assert.equal(h.timers.size, 1);
    assert.deepEqual(h.store.getSnapshot().document.viewport, V);
    h.frame(); assert.deepEqual(h.store.getSnapshot().document.viewport, N1);
    assert.equal(h.fits(), 2); h.tick(180);
    assert.deepEqual(h.store.getSnapshot().history, { undoDepth: 1, redoDepth: 0, transactionActive: false });
    h.store.undo(); assert.deepEqual(h.store.getSnapshot().document, before.document);
    h.store.redo(); assert.deepEqual(h.store.getSnapshot().document.viewport, N1); h.dispose();
  }
});

test('g.3 N2: literal out/center/edge bounds, mixed deltas, and final timer flush before rAF', () => {
  for (const [extra, expected] of [
    [{ deltaY: 600 }, { xMin: -1, xMax: 23, yMin: -24, yMax: 8 }],
    [{ clientX: 410, clientY: 320 }, { xMin: 5, xMax: 11, yMin: -8, yMax: 0 }],
    [{ clientX: 10, clientY: 20, deltaX: 30, deltaZ: -9 }, { xMin: 2, xMax: 8, yMin: -4, yMax: 4 }],
  ] as const) {
    const h = setup(); h.event(extra); h.tick(180);
    assert.deepEqual(h.store.getSnapshot().document.viewport, expected);
    assert.equal(h.frames.size, 0); assert.equal(h.store.getSnapshot().history.undoDepth, 1); h.dispose();
  }
});

test('g.3: exact deadline t=0/100/279/280, early and overdue timers, new event on either side', () => {
  for (const next of [279, 280, 400]) {
    const h = setup(); h.event({ deltaY: -300 });
    const old = h.saved.at(-2)!; h.tick(100, false); h.event({ deltaY: -300 });
    old(); assert.equal(h.store.getSnapshot().history.transactionActive, true);
    h.tick(279); assert.equal(h.store.getSnapshot().history.undoDepth, 0);
    h.tick(next, false); h.event({ deltaY: -600 }); h.tick(next + 180);
    assert.equal(h.store.getSnapshot().history.undoDepth, next < 280 ? 1 : 2);
    h.store.undo(); assert.deepEqual(h.store.getSnapshot().document.viewport, next < 280 ? V : N1); h.dispose();
  }
  const h = setup(); h.event(); h.tick(100, false); h.event(); h.tick(279);
  assert.equal(h.store.getSnapshot().history.transactionActive, true); h.tick(280);
  assert.equal(h.store.getSnapshot().history.transactionActive, false); h.dispose();
});

test('g.3: zero/horizontal neither begin nor extend; modifiers/actual rect/excluded targets/default prevented/foreign pass through', () => {
  const h = setup(), start = h.store.getSnapshot();
  for (const extra of [{ deltaY: 0 }, { deltaY: 0, deltaX: 20 }, { deltaY: 0, deltaZ: 20 },
    { metaKey: true }, { altKey: true }, { shiftKey: true, clientY: 200 }, { clientX: 9 }, { clientY: 621 },
    { composedPath: () => [{ matches: () => true }] }]) assert.equal(h.event(extra).defaultPrevented, false);
  assert.strictEqual(h.store.getSnapshot(), start);
  const blocked = new Event('wheel', { cancelable: true }); blocked.preventDefault(); h.host.dispatchEvent(blocked);
  assert.strictEqual(h.store.getSnapshot(), start);
  h.store.beginTransaction(); const foreign = h.store.getSnapshot(); h.event(); h.tick(300);
  assert.strictEqual(h.store.getSnapshot(), foreign); h.store.cancelTransaction();
  h.tick(400); h.event(); h.tick(500, false); h.event({ deltaY: 0 }); h.tick(580);
  assert.equal(h.store.getSnapshot().history.transactionActive, false); h.dispose();
});

test('g.3: plain↔Ctrl and outside/excluded modifiers finish previous series; hover never focuses', () => {
  for (const extra of [{ ctrlKey: true }, { clientX: 0 }, { altKey: true }, { metaKey: true }, { shiftKey: true, clientY: 300 },
    { composedPath: () => [{ matches: () => true }] }]) {
    const h = setup(); h.event(); const e = h.event(extra);
    assert.equal(h.store.getSnapshot().history.undoDepth, 1);
    assert.equal(e.defaultPrevented, 'ctrlKey' in extra);
    h.tick(180); assert.equal(h.store.getSnapshot().history.undoDepth, 'ctrlKey' in extra ? 2 : 1); h.dispose();
  }
});

test('g.3 N8: first candidate failure preserves snapshot/redo and never opens transaction; invalid modes/deltas/sum/factor', () => {
  for (const extra of [{ deltaMode: 3 }, { deltaY: NaN }, { deltaX: Infinity }, { deltaZ: NaN },
    { deltaY: Infinity }, { deltaY: 1e308 }, { deltaY: -1e308 }, { deltaY: Number.MIN_VALUE }]) {
    const h = setup(); h.store.dispatch({ type: 'set-viewport', viewport: N1 }); h.store.undo();
    const start = h.store.getSnapshot(); assert.equal(h.event(extra).defaultPrevented, true);
    assert.strictEqual(h.store.getSnapshot(), start); assert.equal(h.fits(), 0);
    assert.ok(h.messages.at(-1)); assert.equal(h.frames.size, 0);
    h.event(); assert.strictEqual(h.store.getSnapshot(), start); h.tick(180); h.event(); h.tick(360);
    assert.deepEqual(h.store.getSnapshot().document.viewport, N1); h.dispose();
  }
  const h = setup({ xMin: 1, xMax: 1 + Number.EPSILON, yMin: -1, yMax: 1 });
  const before = h.store.getSnapshot(); h.event(); assert.strictEqual(h.store.getSnapshot(), before); h.dispose();
});

test('g.3: numeric failure after preview rolls whole viewport back, keeps source/redo and suppresses tail until quiet', () => {
  const h = setup(); h.store.dispatch({ type: 'set-viewport', viewport: N1 }); h.store.undo();
  const before = h.store.getSnapshot(); h.event(); h.frame(); h.store.setExpressionSource('x+2');
  h.tick(100, false); h.event({ deltaMode: 99 });
  const cancelled = h.store.getSnapshot();
  assert.deepEqual(cancelled.document.viewport, V); assert.equal(cancelled.document.expressionSource, 'x+2');
  assert.deepEqual(cancelled.history, before.history); assert.ok(cancelled.versions.viewportRevision > before.versions.viewportRevision);
  h.tick(279, false); assert.equal(h.event().defaultPrevented, true); h.tick(458);
  assert.strictEqual(h.store.getSnapshot(), cancelled); h.tick(459); h.event(); h.tick(639);
  assert.deepEqual(h.store.getSnapshot().document.viewport, N1); h.dispose();
});

test('g.3: roundtrip D=0 retains redo and current source; noncancelable cancels rather than previews', () => {
  const h = setup(); h.store.dispatch({ type: 'set-viewport', viewport: N1 }); h.store.undo();
  h.event(); h.frame(); h.event({ deltaY: 600 }); h.tick(180);
  assert.deepEqual(h.store.getSnapshot().document.viewport, V); assert.equal(h.store.getSnapshot().history.redoDepth, 1);
  h.event(); h.frame(); assert.equal(h.event({}, false).defaultPrevented, false);
  assert.deepEqual(h.store.getSnapshot().document.viewport, V); assert.equal(h.store.getSnapshot().history.redoDepth, 1); h.dispose();
});

test('g.3: all cancellation paths and saved frames/timers/listeners cannot affect a new same-epoch owner', () => {
  for (const action of ['lock', 'cancel', 'resize', 'rect', 'blur', 'hidden', 'Escape', 'replace', 'external', 'remount']) {
    const h = setup(); h.event(); h.frame(); const old = [...h.saved, ...h.listeners];
    if (action === 'lock') { h.lock.setLocked(true); assert.equal(h.event().defaultPrevented, false); h.lock.setLocked(false); }
    if (action === 'cancel') h.cancel();
    if (action === 'resize') h.win.dispatchEvent(new Event('resize'));
    if (action === 'rect') { h.rect.left++; h.tick(180); }
    if (action === 'blur') h.win.dispatchEvent(new Event('blur'));
    if (action === 'hidden') { h.doc.hidden = true; h.doc.dispatchEvent(new Event('visibilitychange')); }
    if (action === 'Escape') h.win.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }));
    if (action === 'replace') h.store.replaceDocument(createEmptyDocument());
    if (action === 'external') h.store.commitTransaction();
    if (action === 'remount') {
      const previous = [...h.wheelCallbacks]; h.remount();
      old.push(() => previous.forEach(cb => cb(Object.assign(new Event('wheel', { cancelable: true }), { deltaMode: 0, deltaY: -600,
        deltaX: 0, deltaZ: 0, clientX: 210, clientY: 170, ctrlKey: false }))));
    }
    h.store.beginTransaction(); h.store.updateTransaction({ type: 'set-viewport', viewport: N1 });
    const foreign = h.store.getSnapshot(); old.forEach(cb => cb()); h.drain();
    assert.strictEqual(h.store.getSnapshot(), foreign); assert.equal(h.forbidden(), 0);
    h.store.cancelTransaction(); h.tick(500); h.event(); h.tick(680);
    assert.equal(h.store.getSnapshot().history.transactionActive, false); h.dispose();
  }
});

test('g.3: reentrant begin/preview lock or dispose fences before writing and defers rollback outside notifications', () => {
  for (const stage of ['fit-begin', 'fit-update', 'begin', 'update']) for (const action of ['lock', 'dispose']) {
    const h = setup(); let fired = false;
    const act = () => { if (fired) return; fired = true; if (action === 'lock') { h.lock.setLocked(true); h.lock.setLocked(false); } else h.dispose(); };
    if (stage.startsWith('fit')) h.onFit(() => { if (h.fits() === (stage === 'fit-begin' ? 1 : 2)) act(); });
    else h.store.subscribe(s => { if (s.history.transactionActive && (stage === 'begin' || s.versions.viewportRevision > 0)) act(); });
    h.event(); h.frame(); h.drain(); const saved = h.store.getSnapshot();
    h.saved.forEach(cb => cb());
    assert.strictEqual(h.store.getSnapshot(), saved); assert.deepEqual(saved.document.viewport, V);
    assert.equal(saved.history.transactionActive, false); assert.equal(h.forbidden(), 0); h.dispose();
  }
});


test('g.3: locked/outside tail extends suppression without taking default; stale callbacks cannot cancel fresh wheel', () => {
  const h = setup(); h.event(); h.frame(); const old = [...h.saved, ...h.listeners];
  h.lock.setLocked(true); h.tick(100, false); assert.equal(h.event().defaultPrevented, false);
  h.lock.setLocked(false); h.tick(200, false); assert.equal(h.event({ clientX: 0 }).defaultPrevented, false);
  h.tick(379, false); assert.equal(h.event().defaultPrevented, true);
  assert.deepEqual(h.store.getSnapshot().document.viewport, V);
  h.tick(559); h.event(); const fresh = h.store.getSnapshot(); old.forEach(cb => cb());
  assert.strictEqual(h.store.getSnapshot(), fresh); h.frame(); h.tick(739);
  assert.deepEqual(h.store.getSnapshot().document.viewport, N1); h.dispose();
});

test('g.3: mode is read before delta, invalid rect/extent atomic, synchronous preventDefault before begin', () => {
  for (const rect of [{ width: 0 }, { height: .5 }, { width: Infinity }, { width: 100001 }]) {
    const h = setup(); Object.assign(h.rect, rect); const s = h.store.getSnapshot(); h.event({ clientX: 10, clientY: 20 });
    assert.strictEqual(h.store.getSnapshot(), s); assert.ok(h.messages.at(-1)); h.dispose();
  }
  const h = setup(); const order: string[] = []; let prevented = false;
  const event = Object.assign(new Event('wheel', { cancelable: true }), { clientX: 210, clientY: 170,
    deltaX: 0, deltaZ: 0, ctrlKey: false });
  Object.defineProperties(event, { deltaMode: { get() { order.push('mode'); return 0; } },
    deltaY: { get() { order.push('delta'); return -600; } } });
  h.onFit(() => { prevented = event.defaultPrevented; }); h.host.dispatchEvent(event);
  assert.deepEqual(order, ['mode', 'delta']); assert.equal(prevented, true); h.dispose();
});

test('g.3: geometry is rechecked after fit-cancel and update observers before committing', () => {
  for (const stage of ['fit', 'store']) {
    const h = setup();
    if (stage === 'fit') h.onFit(() => { if (h.fits() === 2) h.rect.left++; });
    else h.store.subscribe(s => { if (s.versions.viewportRevision === 1) h.rect.left++; });
    h.event(); h.tick(180); h.drain();
    assert.deepEqual(h.store.getSnapshot().document.viewport, V);
    assert.equal(h.store.getSnapshot().history.undoDepth, 0);
    assert.equal(h.store.getSnapshot().history.transactionActive, false); assert.equal(h.forbidden(), 0); h.dispose();
  }
});


test('g.3: events between delivered frames still use frozen bounds, and every modifier combination', () => {
  const h = setup(); h.event({ deltaY: -300 }); h.frame();
  h.event({ deltaY: -300, clientX: 600, clientY: 500 }); h.frame(); h.tick(180);
  assert.deepEqual(h.store.getSnapshot().document.viewport, N1); assert.equal(h.store.getSnapshot().history.undoDepth, 1); h.dispose();
  for (let mask = 0; mask < 16; mask++) {
    const h = setup(); const e = h.event({ ctrlKey: !!(mask & 1), altKey: !!(mask & 2), metaKey: !!(mask & 4), shiftKey: !!(mask & 8) });
    assert.equal(e.defaultPrevented, (mask < 2 || mask === 8)); h.tick(180);
    assert.equal(h.store.getSnapshot().history.undoDepth, (mask < 2 || mask === 8) ? 1 : 0); h.dispose();
  }
});

test('g.3: noncancelable signal cancels pending preview even across modifier/outside boundaries', () => {
  for (const extra of [{}, { ctrlKey: true }, { shiftKey: true }, { clientX: 0 }]) {
    const h = setup(); h.event(); assert.equal(h.event(extra, false).defaultPrevented, false);
    h.tick(180); assert.deepEqual(h.store.getSnapshot().document.viewport, V);
    assert.equal(h.store.getSnapshot().history.undoDepth, 0); assert.equal(h.frames.size, 0); h.dispose();
  }
});


test('g.3 outside regression: genuine leave boundary flushes pending/applied preview before unrelated native input', () => {
  for (const applied of [false, true]) {
    const h = setup(); h.store.dispatch({ type: 'set-viewport', viewport: N1 }); h.store.undo();
    assert.equal(h.host.listenerCount('mouseleave'), 0);
    h.event(); if (applied) h.frame();
    assert.equal(h.host.listenerCount('mouseleave'), 1);
    assert.equal(h.store.getSnapshot().history.transactionActive, true);
    h.store.setExpressionSource('x+8'); h.tick(40, false);
    // mouseleave naturally targets the old host with a different relatedTarget.
    // The following wheel is delivered ONLY to that unrelated element.
    h.host.dispatchEvent(Object.assign(new Event('mouseleave'), { relatedTarget: h.outside, clientX: 0, clientY: 170 }));
    const after = h.store.getSnapshot();
    assert.deepEqual(after.document.viewport, N1); assert.equal(after.document.expressionSource, 'x+8');
    assert.deepEqual(after.history, { undoDepth: 1, redoDepth: 0, transactionActive: false });
    assert.equal(h.host.listenerCount('mouseleave'), 0); assert.equal(h.frames.size, 0); assert.equal(h.timers.size, 0);
    const native = Object.assign(new Event('wheel', { cancelable: true }), { deltaY: 100, clientX: 0, clientY: 170 });
    h.outside.dispatchEvent(native); assert.equal(native.defaultPrevented, false);
    h.rect.top -= 100; // Simulate default scroll only after the outside delivery.
    h.tick(180); h.saved.forEach(cb => cb()); h.listeners.forEach(cb => cb());
    assert.strictEqual(h.store.getSnapshot(), after);
    h.store.undo(); assert.deepEqual(h.store.getSnapshot().document.viewport, V); assert.equal(h.store.getSnapshot().document.expressionSource, 'x+8');
    h.store.redo(); assert.deepEqual(h.store.getSnapshot().document.viewport, N1); assert.equal(h.forbidden(), 0); h.dispose();
  }
});

test('g.3 outside boundary preserves roundtrip redo, and its saved listener cannot finish a new owner', () => {
  const h = setup(); h.store.dispatch({ type: 'set-viewport', viewport: N1 }); h.store.undo();
  h.event(); h.frame(); h.event({ deltaY: 600 }); const old = [...h.listeners, ...h.saved];
  h.tick(40, false); h.hover(false);
  h.host.dispatchEvent(Object.assign(new Event('mouseleave'), { relatedTarget: h.outside }));
  assert.deepEqual(h.store.getSnapshot().document.viewport, V); assert.equal(h.store.getSnapshot().history.redoDepth, 1);
  // Real re-entry may begin immediately; leaving is a normal finish, not cancel suppression.
  h.hover(true); h.host.dispatchEvent(new Event('mouseenter'));
  h.event(); const fresh = h.store.getSnapshot(); old.forEach(cb => cb());
  assert.strictEqual(h.store.getSnapshot(), fresh); assert.equal(h.host.listenerCount('mouseleave'), 1);
  h.cancel(); assert.equal(h.host.listenerCount('mouseleave'), 0);
  h.store.beginTransaction(); h.store.updateTransaction({ type: 'set-viewport', viewport: N1 });
  const foreign = h.store.getSnapshot(); old.forEach(cb => cb()); assert.strictEqual(h.store.getSnapshot(), foreign);
  h.store.cancelTransaction(); h.dispose(); assert.equal(h.host.listenerCount('mouseleave'), 0);
});

test('g.3 queued outside regression: leave retires pending/applied burst; old host coordinates cannot reclaim input', () => {
  for (const applied of [false, true]) for (const ctrlKey of [false, true]) {
    const h = setup(); h.store.dispatch({ type: 'set-viewport', viewport: N1 }); h.store.undo();
    h.event({ ctrlKey }); if (applied) h.frame();
    const queued = h.createEvent({ ctrlKey }); // Created before leave, delivered afterwards to the OLD host.
    const old = [...h.saved, ...h.listeners];
    h.store.setExpressionSource('x+8'); h.tick(40, false); h.hover(false);
    h.host.dispatchEvent(Object.assign(new Event('mouseleave'), { relatedTarget: h.outside, clientX: 0, clientY: 170 }));
    const after = h.store.getSnapshot(), fits = h.fits();
    assert.deepEqual(after.document.viewport, N1);
    assert.deepEqual(after.history, { undoDepth: 1, redoDepth: 0, transactionActive: false });
    h.host.dispatchEvent(queued); h.frame();
    const late = h.store.getSnapshot(), lateFits = h.fits();
    const pending = { frames: h.frames.size, timers: h.timers.size };
    const native = h.createEvent({ clientX: 0, deltaY: 100 });
    h.outside.dispatchEvent(native); assert.equal(native.defaultPrevented, false);
    h.rect.top -= 100; h.tick(220); old.forEach(cb => cb());
    assert.equal(queued.defaultPrevented, false, JSON.stringify({ applied, ctrlKey,
      committed: after.document.viewport, late: { viewport: late.document.viewport, history: late.history },
      afterScroll: { viewport: h.store.getSnapshot().document.viewport, history: h.store.getSnapshot().history } }));
    assert.strictEqual(late, after); assert.equal(lateFits, fits);
    assert.deepEqual(pending, { frames: 0, timers: 0 });
    assert.strictEqual(h.store.getSnapshot(), after); // No hidden begin/late rect rollback.
    h.hover(true); h.host.dispatchEvent(new Event('mouseenter'));
    assert.equal(h.event({ ctrlKey, clientY: 70, deltaY: 600 }).defaultPrevented, true);
    const fresh = h.store.getSnapshot(); old.forEach(cb => cb());
    assert.strictEqual(h.store.getSnapshot(), fresh); h.frame(); h.tick(400);
    assert.deepEqual(h.store.getSnapshot().document.viewport, V);
    assert.deepEqual(h.store.getSnapshot().history, { undoDepth: 2, redoDepth: 0, transactionActive: false });
    for (const wanted of [N1, V]) { h.store.undo(); assert.deepEqual(h.store.getSnapshot().document.viewport, wanted); }
    for (const wanted of [N1, V]) { h.store.redo(); assert.deepEqual(h.store.getSnapshot().document.viewport, wanted); }
    assert.equal(h.store.getSnapshot().document.expressionSource, 'x+8');
    assert.equal(h.forbidden(), 0); h.dispose();
  }
});

test('g.3 queued outside regression: no-op/redo survives late delivery and outside input beyond idle', () => {
  for (const applied of [false, true]) {
    const h = setup(); h.store.dispatch({ type: 'set-viewport', viewport: N1 }); h.store.undo();
    h.event(); if (applied) h.frame();
    const queued = h.createEvent({ ctrlKey: true }); h.event({ deltaY: 600 });
    h.tick(40, false); h.hover(false);
    h.host.dispatchEvent(Object.assign(new Event('mouseleave'), { relatedTarget: h.outside }));
    const after = h.store.getSnapshot();
    assert.deepEqual(after.document.viewport, V);
    assert.deepEqual(after.history, { undoDepth: 0, redoDepth: 1, transactionActive: false });
    h.host.dispatchEvent(queued); assert.equal(queued.defaultPrevented, false);
    h.tick(240); assert.equal(h.event().defaultPrevented, false);
    h.saved.forEach(cb => cb()); assert.strictEqual(h.store.getSnapshot(), after);
    h.hover(true); h.host.dispatchEvent(new Event('mouseenter'));
    assert.equal(h.event().defaultPrevented, true); h.tick(420);
    assert.deepEqual(h.store.getSnapshot().document.viewport, N1);
    assert.deepEqual(h.store.getSnapshot().history, { undoDepth: 1, redoDepth: 0, transactionActive: false });
    assert.equal(h.forbidden(), 0); h.dispose();
  }
});

test('g.3: layout/lifecycle interruption still rolls back; leave cleanup and reentrant observers keep ownership', () => {
  for (const applied of [false, true]) for (const action of ['rect', 'resize', 'lock', 'blur', 'hidden', 'Escape', 'dispose', 'fit-rect', 'fit-lock']) {
    const h = setup(); h.event(); if (applied) h.frame();
    const old = [...h.listeners, ...h.saved];
    if (action === 'rect') h.rect.top++;
    if (action === 'resize') h.win.dispatchEvent(new Event('resize'));
    if (action === 'lock') h.lock.setLocked(true);
    if (action === 'blur') h.win.dispatchEvent(new Event('blur'));
    if (action === 'hidden') { h.doc.hidden = true; h.doc.dispatchEvent(new Event('visibilitychange')); }
    if (action === 'Escape') h.win.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }));
    if (action === 'dispose') h.dispose();
    if (action === 'fit-rect') h.onFit(() => { h.rect.width++; });
    if (action === 'fit-lock') h.onFit(() => h.lock.setLocked(true));
    h.host.dispatchEvent(Object.assign(new Event('mouseleave'), { relatedTarget: h.outside })); h.drain();
    assert.deepEqual(h.store.getSnapshot().document.viewport, V); assert.equal(h.store.getSnapshot().history.undoDepth, 0);
    assert.equal(h.store.getSnapshot().history.transactionActive, false); assert.equal(h.host.listenerCount('mouseleave'), 0);
    h.store.beginTransaction(); h.store.updateTransaction({ type: 'set-viewport', viewport: N1 });
    const foreign = h.store.getSnapshot(); old.forEach(cb => cb()); assert.strictEqual(h.store.getSnapshot(), foreign);
    assert.equal(h.forbidden(), 0); h.store.cancelTransaction(); h.dispose();
  }
});

test('P3 integration: CSS hover loss after renderer replacement keeps physical mouse inside; queued inside wheel after actual outside motion is rejected',()=>{
 const h=setup();h.hover(false);
 h.win.dispatchEvent(Object.assign(new Event('pointermove'),{pointerType:'mouse',clientX:210,clientY:170}));
 assert.equal(h.event().defaultPrevented,true);h.frame();h.tick(180);const current=h.store.getSnapshot();
 h.win.dispatchEvent(Object.assign(new Event('pointermove'),{pointerType:'mouse',clientX:0,clientY:0}));
 assert.equal(h.event().defaultPrevented,false);assert.equal(h.store.getSnapshot(),current);h.dispose();assert.equal(h.win.listenerCount('pointermove'),0);
});


test('P3 physical mouseleave updates current coordinates before a synchronously queued old wheel',()=>{
 const h=setup();h.win.dispatchEvent(Object.assign(new Event('pointermove'),{pointerType:'mouse',clientX:210,clientY:170}));
 h.event();h.host.dispatchEvent(Object.assign(new Event('mouseleave'),{clientX:0,clientY:170,relatedTarget:h.outside}));
 const committed=h.store.getSnapshot();assert.equal(committed.history.transactionActive,false);
 assert.equal(h.event().defaultPrevented,false);assert.equal(h.store.getSnapshot(),committed);h.dispose();assert.equal(h.win.listenerCount('pointerout'),0);
});

// Independent affine oracle uses direct arithmetic on small exact binary fixtures.
test('C1 Shift+wheel: each axis, fixed cursor anchor, numeric direction, history and isolated bounds',()=>{
 for(const [axis,position,expected] of [
  ['x',{clientX:210,clientY:170},{xMin:3.5,xMax:9.5,yMin:-12,yMax:4}],
  ['y',{clientX:210,clientY:470},{xMin:-4,xMax:12,yMin:-10,yMax:-2}],
 ] as const){
  const initial=axis==='x'?V:{xMin:-4,xMax:12,yMin:-12,yMax:4},h=setup(initial);
  assert.equal(h.event({shiftKey:true,...position}).defaultPrevented,true);h.frame();
  assert.deepEqual(h.store.getSnapshot().document.viewport,expected);
  // Same axis but moved cursor: still the first anchor and total -600.
  h.event({shiftKey:true,...position,deltaY:300});h.frame();h.tick(180);
  const actual=h.store.getSnapshot().document.viewport,factor=2**(-.5);
  const anchor=axis==='x'?5:-8;
  for(const key of axis==='x'?['xMin','xMax'] as const:['yMin','yMax'] as const)
   assert.ok(Math.abs(actual[key]-(anchor+factor*(initial[key]-anchor)))<1e-12);
  assert.equal(h.store.getSnapshot().history.undoDepth,1);h.store.undo();assert.deepEqual(h.store.getSnapshot().document.viewport,initial);
  h.store.redo();assert.deepEqual(h.store.getSnapshot().document.viewport,actual);h.dispose();
 }
});
test('C1 Shift axis mode boundaries, intersection tie, outside zone, lock/cancel/source and tails',()=>{
 const initial={xMin:-4,xMax:12,yMin:-12,yMax:4},h=setup(initial);
 // Intersection x=210,y=170: tie chooses X.
 h.event({shiftKey:true,clientX:210,clientY:170});h.frame();
 assert.deepEqual(h.store.getSnapshot().document.viewport,{xMin:-2,xMax:6,yMin:-12,yMax:4});
 // Now vertical axis is x=210; switch to Y commits X and opens a distinct owner.
 h.event({shiftKey:true,clientX:210,clientY:470});h.frame();assert.equal(h.store.getSnapshot().history.undoDepth,1);
 h.store.setExpressionSource('x+3');h.lock.setLocked(true);h.drain();
 assert.deepEqual(h.store.getSnapshot().document.viewport,{xMin:-2,xMax:6,yMin:-12,yMax:4});assert.equal(h.store.getSnapshot().document.items.find(i=>i.kind==='math')!.source,'x+3');
 h.lock.setLocked(false);h.event({shiftKey:true,clientX:210,clientY:470});h.tick(180);
 assert.equal(h.store.getSnapshot().history.transactionActive,false); // cancelled Y momentum stays drained
 assert.equal(h.event({shiftKey:true,clientX:600,clientY:500}).defaultPrevented,false);
 h.tick(400);h.event({shiftKey:true,clientX:210,clientY:470});h.frame();h.win.dispatchEvent(Object.assign(new Event('keydown'),{key:'Escape'}));h.drain();
 assert.equal(h.store.getSnapshot().history.transactionActive,false);
 assert.deepEqual(h.store.getSnapshot().document.viewport,{xMin:-2,xMax:6,yMin:-12,yMax:4});
 h.tick(600);h.event({shiftKey:true,clientX:210,clientY:170});h.event({clientX:500,clientY:400});h.tick(800);
 assert.equal(h.store.getSnapshot().history.transactionActive,false);h.dispose();
});

test('C1 axis zone: visible only, exact 12px boundary, nearest and tie; isolated numeric refusal',()=>{
 const rect={left:10,top:20,width:800,height:600},v={xMin:-4,xMax:12,yMin:-12,yMax:4};
 assert.equal(wheelAxis(v,{x:213,y:180},rect),'y');assert.equal(wheelAxis(v,{x:216,y:176},rect),'x');
 assert.equal(wheelAxis(V,{x:400,y:182},rect),'x');assert.equal(wheelAxis(V,{x:400,y:182.0001},rect),undefined);
 assert.equal(wheelAxis(V,{x:9,y:170},rect),undefined);assert.equal(wheelAxis({...V,yMin:1,yMax:17},{x:400,y:20},rect),undefined);
 const extreme={xMin:-2,xMax:2,yMin:1e12,yMax:1e12+1};
 const next=transformViewport(extreme,{u:.5,v:.5},{u:.5,v:.5},1e-6,{width:800,height:600},'x');
 assert.equal(next.yMin,extreme.yMin);assert.equal(next.yMax,extreme.yMax);assert.deepEqual([next.xMin,next.xMax],[-.000002,.000002]);
 const h=setup();h.event({shiftKey:true,deltaY:-300});h.frame();h.event({shiftKey:true,deltaY:-1e308});h.drain();
 assert.deepEqual(h.store.getSnapshot().document.viewport,V);assert.equal(h.store.getSnapshot().history.undoDepth,0);assert.ok(h.messages.at(-1));h.dispose();
});

test('C1 own preview cannot reclassify a stationary Shift cursor on either axis',()=>{
 for(const [initial,position,axis] of [
  [{xMin:-4,xMax:12,yMin:-12,yMax:4},{clientX:218,clientY:176},'x'],
  [{xMin:-4,xMax:12,yMin:-12,yMax:4},{clientX:218,clientY:181},'y'],
 ] as const){
  const h=setup(initial);
  h.event({shiftKey:true,deltaY:600,...position});h.frame();
  h.tick(50,false);h.event({shiftKey:true,deltaY:600,...position});h.frame();h.tick(230);
  const actual=h.store.getSnapshot().document.viewport;
  if(axis==='x'){assert.equal(actual.yMin,initial.yMin);assert.equal(actual.yMax,initial.yMax);assert.equal(actual.xMax-actual.xMin,64);}
  else{assert.equal(actual.xMin,initial.xMin);assert.equal(actual.xMax,initial.xMax);assert.equal(actual.yMax-actual.yMin,64);}
  assert.equal(h.store.getSnapshot().history.undoDepth,1);
  h.store.undo();assert.deepEqual(h.store.getSnapshot().document.viewport,initial);h.dispose();
 }
});

test('C1 axis latch ends on physical motion, zone exit or idle; cancelled stationary tail stays drained',()=>{
 const initial={xMin:-4,xMax:12,yMin:-12,yMax:4},position={clientX:218,clientY:176};
 const move=(h:ReturnType<typeof setup>,x:number,y:number)=>h.win.dispatchEvent(Object.assign(new Event('pointermove'),{pointerType:'mouse',clientX:x,clientY:y}));
 for(const action of ['motion','zone','idle','cancel'] as const){
  const h=setup(initial);move(h,218,176);h.event({shiftKey:true,deltaY:600,...position});h.frame();
  const first=h.store.getSnapshot().document.viewport;
  if(action==='motion'){
   // Even away-and-back between wheel events is real movement: nearest Y
   // under the current preview is now selected, opening a second gesture.
   move(h,219,176);move(h,218,176);h.event({shiftKey:true,deltaY:600,...position});h.frame();
   assert.equal(h.store.getSnapshot().history.undoDepth,1);assert.notEqual(h.store.getSnapshot().document.viewport.yMin,first.yMin);
  }else if(action==='zone'){
   move(h,500,400);assert.equal(h.event({shiftKey:true,clientX:500,clientY:400}).defaultPrevented,false);
   assert.equal(h.store.getSnapshot().history.undoDepth,1);assert.equal(h.store.getSnapshot().history.transactionActive,false);
  }else if(action==='idle'){
   h.tick(180);h.event({shiftKey:true,deltaY:600,...position});h.frame();
   assert.equal(h.store.getSnapshot().history.undoDepth,1);assert.notEqual(h.store.getSnapshot().document.viewport.yMin,first.yMin);
  }else{
   h.cancel();h.drain();h.event({shiftKey:true,deltaY:600,...position});h.frame();
   assert.deepEqual(h.store.getSnapshot().document.viewport,initial);assert.equal(h.store.getSnapshot().history.undoDepth,0);
   h.tick(180);h.event({shiftKey:true,deltaY:600,...position});h.frame();assert.deepEqual(h.store.getSnapshot().document.viewport,first);
  }
  h.dispose();
 }
});
