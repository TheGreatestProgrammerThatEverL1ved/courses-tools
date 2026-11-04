import { withPrimary } from '../fixtures/document.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { panViewport } from '../../src/plot/viewport.ts';
import { mountMousePan } from '../../src/plot/pan.ts';
import { createViewportLock } from '../../src/plot/viewport-lock.ts';
import { createDocumentStore, createEmptyDocument, createNumericEntity } from '../../src/state/index.ts';

const extent = { width: 800, height: 600 };
const viewport = { xMin: 2, xMax: 14, yMin: -12, yMax: 4 };
test('E2.9c.1: independent horizontal/vertical/diagonal bounds, direction, asymmetric range and no-op', () => {
  for (const [delta, expected] of [
    [{ x: 200, y: 0 }, { xMin: -1, xMax: 11, yMin: -12, yMax: 4 }],
    [{ x: 0, y: -150 }, { xMin: 2, xMax: 14, yMin: -16, yMax: 0 }],
    [{ x: -400, y: 300 }, { xMin: 8, xMax: 20, yMin: -4, yMax: 12 }],
    [{ x: 0, y: 0 }, viewport],
  ] as const) {
    const result = panViewport(Object.freeze(viewport), delta, extent);
    assert.deepEqual(result, expected);
    assert.equal(result.xMax - result.xMin, 12); assert.equal(result.yMax - result.yMin, 16);
  }
});
test('E2.9c.1: Float64 extremes, tiny displacement with huge span, finite endpoints despite overflowing offset', () => {
  const a = 2 ** 1023;
  assert.deepEqual(panViewport({ xMin: a, xMax: 1.5 * a, yMin: -1.5 * a, yMax: -a }, { x: 400, y: 300 }, extent),
    { xMin: 0.75 * a, xMax: 1.25 * a, yMin: -1.25 * a, yMax: -0.75 * a });
  const huge = { xMin: -1e308, xMax: 0, yMin: -1, yMax: 1 };
  const tiny = panViewport(huge, { x: -Number.MIN_VALUE, y: 0 }, { width: 100, height: 100 });
  assert.ok(tiny.xMax > 0 && tiny.xMax < 1e-16, 'pixel fraction must not underflow to zero');
  const translated = panViewport({ xMin: -1.7e308, xMax: -1.6e308, yMin: -1, yMax: 1 },
    { x: -1900, y: 0 }, { width: 100, height: 100 });
  assert.ok(Math.abs(translated.xMin / 2e307 - 1) < 1e-14);
  assert.ok(Math.abs(translated.xMax / 3e307 - 1) < 1e-14);
  const small = { xMin: -5e-306, xMax: 5e-306, yMin: -5e-306, yMax: 5e-306 };
  const shifted = panViewport(small, { x: 400, y: 300 }, extent);
  assert.ok(Math.abs(shifted.xMin / -1e-305 - 1) < 1e-14);
  assert.equal(shifted.xMax, 0); assert.equal(shifted.yMin, 0);
});
test('E2.9c.1: atomic rejection of overflow/collapse/span/px-per-unit and invalid displacement/extent', () => {
  for (const [v, delta, size] of [
    [viewport, { x: Infinity, y: 1 }, extent], [viewport, { x: NaN, y: 0 }, extent],
    [viewport, { x: 1, y: 1 }, { width: 0, height: 600 }],
    [{ xMin: -10, xMax: 10, yMin: 1.6e308, yMax: 1.7e308 }, { x: 10, y: 1e5 }, extent],
    [{ xMin: -10, xMax: 10, yMin: 0, yMax: 1 }, { x: 10, y: 1e20 }, extent],
    [{ xMin: -1e308, xMax: 1e308, yMin: -10, yMax: 10 }, { x: 1, y: 1 }, extent],
    [{ xMin: -10, xMax: 10, yMin: 0, yMax: Number.MIN_VALUE }, { x: 1, y: 1 }, extent],
  ] as const) {
    const store = createDocumentStore({ ...createEmptyDocument(), viewport: v });
    const before = store.getSnapshot();
    assert.throws(() => store.dispatch({ type: 'set-viewport', viewport: panViewport(v, delta, size) }), RangeError);
    assert.strictEqual(store.getSnapshot(), before);
  }
});

// A deterministic event/capture/frame harness runs the production controller.
// Saved callbacks are deliberately invoked after cancellation to prove fencing.
function harness() {
  const win = new EventTarget(), captures = new Set<number>(), pending = new Map<number, () => void>();
  const all: (() => void)[] = []; let next = 0;
  const rect = { left: 10, top: 20, width: 800, height: 600 };
  const doc = Object.assign(new EventTarget(), { defaultView: win, hidden: false });
  const host = Object.assign(new EventTarget(), {
    ownerDocument: doc, dataset: {} as Record<string, string>, closest: () => null,
    getBoundingClientRect: () => rect,
    setPointerCapture: (id: number) => { captures.add(id); }, hasPointerCapture: (id: number) => captures.has(id),
    releasePointerCapture: (id: number) => { captures.delete(id); },
  });
  const entity = createNumericEntity({ kind: 'parameter', label: 'w', value: 7 });
  const store = createDocumentStore(withPrimary({ ...createEmptyDocument(), viewport, entities: [entity] }, { source: 'x', pointLabel: { text: 'P', visible: true }, curveLabel: { text: 'C', visible: true } }));
  store.select(entity.id); store.setNumericDraft(entity.id, '-');
  const messages: string[] = [];
  const viewportLock = createViewportLock();
  const pan = mountMousePan(host as unknown as HTMLDivElement, store, m => messages.push(m), {
    request(cb) { all.push(cb); pending.set(++next, cb); return next; }, cancel(id) { pending.delete(id); },
  }, viewportLock);
  function event(type: string, x = 0, y = 0, extra: Record<string, unknown> = {}) {
    const ev = Object.assign(new Event(type, { cancelable: true }), {
      pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons: 1, clientX: x, clientY: y, ...extra,
    });
    (type === 'pointerdown' || type === 'lostpointercapture' ? host : win).dispatchEvent(ev);
  }
  function flush() { const callbacks = [...pending.values()]; pending.clear(); callbacks.forEach(cb => cb()); }
  return { store, pan, host, win, doc, rect, event, flush, pending, captures, all, messages, viewportLock };
}
test('E2.9c.1: latest move per frame, final pointerup, one history entry, source/session/data preserved and undo/redo', () => {
  const h = harness(), before = h.store.getSnapshot();
  h.event('pointerdown', 10, 20);
  for (let i = 1; i <= 100; i++) h.event('pointermove', 10 + i, 20);
  assert.equal(h.pending.size, 1); assert.deepEqual(h.store.getSnapshot().document.viewport, viewport);
  h.flush(); assert.deepEqual(h.store.getSnapshot().document.viewport, { xMin: 0.5, xMax: 12.5, yMin: -12, yMax: 4 });
  h.store.setExpressionSource('x+1');
  h.event('pointermove', 100, 100); h.event('pointerup', 210, 170);
  const expected = { xMin: -1, xMax: 11, yMin: -8, yMax: 8 }, after = h.store.getSnapshot();
  assert.deepEqual(after.document, withPrimary({ ...before.document, viewport: expected }, { source: 'x+1' }));
  assert.deepEqual(after.session, before.session);
  assert.deepEqual(after.history, { undoDepth: 1, redoDepth: 0, transactionActive: false });
  assert.deepEqual(after.versions, { ...before.versions, mathRevision: 1, viewportRevision: 2 });
  assert.equal(h.pending.size, 0); assert.equal(h.captures.size, 0);
  h.store.undo(); assert.deepEqual(h.store.getSnapshot().document.viewport, viewport);
  h.store.redo(); assert.deepEqual(h.store.getSnapshot().document.viewport, expected);
  h.all.forEach(cb => cb()); assert.strictEqual(h.store.getSnapshot().document, after.document);
  h.pan.dispose();
});
test('E2.9c.1: click/return to origin preserve redo; rejected candidate does not partially apply', () => {
  const h = harness();
  h.store.dispatch({ type: 'set-viewport', viewport: { ...viewport, xMin: 0 } }); h.store.undo();
  h.event('pointerdown'); h.event('pointerup');
  assert.equal(h.store.getSnapshot().history.redoDepth, 1);
  h.event('pointerdown'); h.event('pointermove', 200, 150); h.flush(); h.event('pointerup', 0, 0);
  assert.deepEqual(h.store.getSnapshot().document.viewport, viewport);
  assert.equal(h.store.getSnapshot().history.redoDepth, 1);
  h.event('pointerdown'); h.event('pointermove', 1e308, 1e308); h.flush();
  assert.deepEqual(h.store.getSnapshot().document.viewport, viewport); assert.match(h.messages.at(-1)!, /Не вдалося/);
  h.event('pointerup'); assert.equal(h.store.getSnapshot().history.redoDepth, 1);
  h.pan.dispose();
});
test('E2.9c.1: Escape/cancel/lost capture/resize/blur/dispose restore start without history; stale callbacks are inert', () => {
  for (const reason of ['Escape', 'pointercancel', 'lostpointercapture', 'resize', 'geometry', 'blur', 'dispose', 'lock']) {
    const h = harness(), before = h.store.getSnapshot();
    h.event('pointerdown'); h.event('pointermove', 200, 150); h.flush(); h.store.setExpressionSource('x+2');
    h.event('pointermove', 400, 300);
    if (reason === 'Escape') h.event('keydown', 0, 0, { key: 'Escape' });
    else if (reason === 'dispose') h.pan.dispose();
    else if (reason === 'lock') h.viewportLock.setLocked(true);
    else if (reason === 'geometry') { h.rect.width = 700; h.flush(); }
    else h.event(reason);
    assert.deepEqual(h.store.getSnapshot().document, withPrimary({ ...before.document }, { source: 'x+2' }), reason);
    assert.deepEqual(h.store.getSnapshot().history, before.history, reason);
    assert.equal(h.pending.size, 0); assert.equal(h.captures.size, 0);
    h.store.beginTransaction(); const foreign = h.store.getSnapshot();
    h.all.forEach(cb => cb()); h.event('pointerup', 600, 400); h.event('keydown', 0, 0, { key: 'Escape' });
    assert.strictEqual(h.store.getSnapshot(), foreign, reason);
    h.pan.dispose(); assert.strictEqual(h.store.getSnapshot(), foreign); h.store.cancelTransaction();
  }
});

test('E2.9e: lock rejects mouse down without transaction; lock/unlock revokes queued drag and never revives it', () => {
  const h = harness();
  h.store.dispatch({ type: 'set-viewport', viewport: { ...viewport, xMin: 0 } }); h.store.undo();
  const before = h.store.getSnapshot();
  let writes = 0; const unsubscribe = h.store.subscribe(() => writes++);
  h.viewportLock.setLocked(true);
  h.event('pointerdown'); h.event('pointermove', 200, 150); h.event('pointerup', 200, 150);
  assert.strictEqual(h.store.getSnapshot(), before); assert.equal(writes, 0);
  assert.equal(h.captures.size, 0); assert.equal(h.pending.size, 0);
  h.viewportLock.setLocked(false);
  h.event('pointerdown'); h.event('pointermove', 200, 150); h.flush();
  h.event('pointermove', 400, 300); assert.equal(h.pending.size, 1);
  h.viewportLock.setLocked(true);
  assert.deepEqual(h.store.getSnapshot().document, before.document);
  assert.deepEqual(h.store.getSnapshot().history, before.history);
  assert.equal(h.captures.size, 0); assert.equal(h.pending.size, 0);
  h.viewportLock.setLocked(false); const cancelled = h.store.getSnapshot();
  h.all.forEach(cb => cb()); h.event('pointerup', 600, 400);
  assert.strictEqual(h.store.getSnapshot(), cancelled);
  h.event('pointerdown'); h.event('pointerup', 200, 150);
  assert.deepEqual(h.store.getSnapshot().document.viewport, { xMin: -1, xMax: 11, yMin: -8, yMax: 8 });
  assert.equal(h.store.getSnapshot().history.undoDepth, 1);
  h.pan.dispose(); unsubscribe();
  h.store.beginTransaction(); const foreign = h.store.getSnapshot();
  h.viewportLock.setLocked(true); assert.strictEqual(h.store.getSnapshot(), foreign);
  h.store.cancelTransaction();
});
test('E2.9c.1: replacement or external transaction end revokes ownership before another transaction; foreign/unsupported down ignored', () => {
  for (const replace of [true, false]) {
    const h = harness();
    h.store.beginTransaction(); const locked = h.store.getSnapshot(); h.event('pointerdown');
    assert.strictEqual(h.store.getSnapshot(), locked); h.store.cancelTransaction();
    for (const extra of [{ pointerType: 'touch' }, { pointerType: 'pen' }, { button: 1 }, { isPrimary: false }]) {
      const before = h.store.getSnapshot(); h.event('pointerdown', 0, 0, extra); assert.strictEqual(h.store.getSnapshot(), before);
    }
    h.event('pointerdown'); h.event('pointermove', 200, 150);
    if (replace) h.store.replaceDocument(withPrimary({ ...createEmptyDocument() }, { source: '(3,5)' }));
    else h.store.commitTransaction();
    h.store.beginTransaction(); const foreign = h.store.getSnapshot();
    h.all.forEach(cb => cb()); h.event('pointerup', 400, 300); h.event('pointercancel'); h.pan.dispose();
    assert.strictEqual(h.store.getSnapshot(), foreign); assert.equal(h.pending.size, 0); assert.equal(h.captures.size, 0);
    h.store.cancelTransaction();
    const disposed = h.store.getSnapshot();
    h.event('pointerdown'); h.event('pointermove', 200, 150); h.flush(); h.event('pointerup', 300, 200);
    assert.strictEqual(h.store.getSnapshot(), disposed, 'disposed host cannot start another gesture');
  }
});

test('g.2 mouse: hidden and full rect changes cancel, invalid preview keeps last valid bounds and final up commits them', () => {
  for (const reason of ['hidden', 'left', 'top']) {
    const h = harness(); h.event('pointerdown'); h.event('pointermove', 200, 150); h.flush();
    if (reason === 'hidden') { h.doc.hidden = true; h.doc.dispatchEvent(new Event('visibilitychange')); }
    else { h.rect[reason as 'left' | 'top']++; h.event('pointerup', 300, 200); }
    assert.deepEqual(h.store.getSnapshot().document.viewport, viewport, reason);
    assert.equal(h.store.getSnapshot().history.transactionActive, false);
    assert.equal(h.captures.size, 0); assert.equal(h.pending.size, 0); h.pan.dispose();
  }
  const h = harness(); h.event('pointerdown'); h.event('pointermove', 200, 150); h.flush();
  const valid = h.store.getSnapshot().document.viewport;
  h.event('pointermove', 1e308, 1e308); h.flush();
  assert.deepEqual(h.store.getSnapshot().document.viewport, valid);
  h.event('pointerup', 1e308, 1e308);
  assert.deepEqual(h.store.getSnapshot().document.viewport, valid);
  assert.equal(h.store.getSnapshot().history.undoDepth, 1); h.pan.dispose();
});

test('g.2 mouse: dispose/lock reentrancy during begin/update leaves no capture/listeners/frame or orphan transaction', async () => {
  for (const operation of ['begin', 'update']) for (const action of ['dispose', 'lock']) {
    const h = harness(); let once = false;
    const off = h.store.subscribe(s => {
      if (!once && s.history.transactionActive && (operation === 'begin' || s.versions.viewportRevision > 0)) {
        once = true;
        if (action === 'dispose') h.pan.dispose(); else { h.viewportLock.setLocked(true); h.viewportLock.setLocked(false); }
      }
    });
    h.event('pointerdown');
    if (operation === 'update') { h.event('pointermove', 200, 150); h.flush(); }
    assert.equal(h.captures.size, 0); assert.equal(h.pending.size, 0);
    assert.equal(h.host.dataset.panning, undefined);
    await Promise.resolve(); off();
    assert.deepEqual(h.store.getSnapshot().document.viewport, viewport);
    assert.equal(h.store.getSnapshot().history.transactionActive, false);
    const after = h.store.getSnapshot(); h.all.forEach(cb => cb()); h.event('pointerup', 500, 300);
    assert.strictEqual(h.store.getSnapshot(), after); h.pan.dispose();
  }
});

test('g.2 mouse: 600 events keep one frame; saved event/frame callbacks cannot affect a new generation or remount', () => {
  const h = harness(), saved: { type: string; callback: EventListenerOrEventListenerObject }[] = [];
  const add = h.win.addEventListener.bind(h.win);
  h.win.addEventListener = (type, callback, options) => { if (callback) saved.push({ type, callback }); add(type, callback, options); };
  h.event('pointerdown');
  for (let i = 1; i <= 600; i++) h.event('pointermove', i, i / 2);
  assert.equal(h.pending.size, 1); assert.equal(h.all.length, 1);
  h.flush(); const oldFrame = h.all[0];
  h.event('pointermove', 610, 305); assert.equal(h.pending.size, 1);
  const beforeDuplicate = h.store.getSnapshot(); oldFrame();
  assert.strictEqual(h.store.getSnapshot(), beforeDuplicate); assert.equal(h.pending.size, 1);
  h.event('pointercancel'); h.pan.dispose(); assert.equal(h.captures.size, 0);
  const oldListeners = saved.splice(0);
  const remount = mountMousePan(h.host as unknown as HTMLDivElement, h.store, () => {}, {
    request(cb) { h.pending.set(999, cb); return 999; }, cancel(id) { h.pending.delete(id); },
  }, h.viewportLock);
  h.event('pointerdown'); h.event('pointermove', 20, 10);
  const current = h.store.getSnapshot();
  for (const { type, callback } of oldListeners) {
    const e = Object.assign(new Event(type), { pointerId: 1, buttons: 1, button: 0, clientX: 700, clientY: 500, key: 'Escape' });
    if (typeof callback === 'function') callback(e); else callback.handleEvent(e);
  }
  h.all.forEach(cb => cb());
  assert.strictEqual(h.store.getSnapshot(), current); assert.equal(h.pending.size, 1); assert.equal(h.captures.size, 1);
  remount.cancel(); remount.dispose(); assert.equal(h.pending.size, 0); assert.equal(h.captures.size, 0);
});
