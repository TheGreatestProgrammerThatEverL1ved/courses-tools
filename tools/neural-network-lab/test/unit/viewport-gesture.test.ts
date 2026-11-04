import { withPrimary } from '../fixtures/document.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createViewportGesture } from '../../src/plot/viewport-gesture.ts';
import { createViewportLock } from '../../src/plot/viewport-lock.ts';
import { createDocumentStore, createEmptyDocument, createNumericEntity } from '../../src/state/index.ts';

const V = { xMin: 2, xMax: 14, yMin: -12, yMax: 4 };
// Independent contract N1/N2 bounds, deliberately no input or transform helper.
const N1 = { xMin: 3.5, xMax: 9.5, yMin: -6, yMax: 2 };
const N2 = { xMin: -1, xMax: 23, yMin: -24, yMax: 8 };
function setup() {
  const entity = createNumericEntity({ kind: 'parameter', label: 'w', value: 7 });
  const store = createDocumentStore(withPrimary({ ...createEmptyDocument(), viewport: V, entities: [entity] }, { source: 'x' }));
  store.select(entity.id); store.setNumericDraft(entity.id, '-');
  const lock = createViewportLock(), deferred: (() => void)[] = [];
  let fits = 0, onFit = () => {}, cleanups = 0;
  const gesture = createViewportGesture(store, lock, () => { fits++; onFit(); }, cb => deferred.push(cb));
  const begin = () => gesture.begin(() => { cleanups++; });
  const drain = () => { const batch = deferred.splice(0); batch.forEach(cb => cb()); return batch; };
  // Any attempted store mutation from a subscription is a failure, even though
  // the real store catches listener exceptions. Keep an independent counter.
  let forbidden = 0;
  for (const key of ['beginTransaction', 'updateTransaction', 'commitTransaction', 'cancelTransaction'] as const) {
    const original = store[key];
    (store as any)[key] = (...args: any[]) => {
      if (store.isNotifying()) forbidden++;
      return (original as (...args: any[]) => any)(...args);
    };
  }
  return { store, lock, gesture, begin, drain, deferred, entity,
    onFit(fn: () => void) { onFit = fn; }, fits: () => fits, cleanups: () => cleanups, forbidden: () => forbidden };
}

test('g.2: controlled N1→N2 previews, one commit/Undo/Redo, current source/session and monotone revisions', () => {
  const h = setup(), start = h.store.getSnapshot(), versions: number[] = [];
  h.store.subscribe(s => versions.push(s.versions.viewportRevision));
  const token = h.begin()!; assert.ok(token); assert.equal(h.fits(), 1);
  assert.equal(h.gesture.preview(token, N1), true); assert.equal(h.gesture.preview(token, N2), true);
  assert.equal(h.fits(), 3); assert.equal(h.store.getSnapshot().history.undoDepth, 0);
  h.store.setExpressionSource('x+1'); assert.equal(h.gesture.finish(token), true);
  const committed = h.store.getSnapshot();
  assert.deepEqual(committed.document, withPrimary({ ...start.document, viewport: N2 }, { source: 'x+1' }));
  assert.deepEqual(committed.session, start.session);
  assert.deepEqual(committed.history, { undoDepth: 1, redoDepth: 0, transactionActive: false });
  h.store.undo(); assert.deepEqual(h.store.getSnapshot().document.viewport, V);
  assert.equal(h.store.getSnapshot().document.expressionSource, 'x+1');
  h.store.redo(); assert.deepEqual(h.store.getSnapshot().document.viewport, N2);
  assert.deepEqual(versions, [0, 1, 2, 2, 2, 3, 4]);
  assert.equal(h.cleanups(), 1); assert.equal(h.forbidden(), 0); h.gesture.dispose();
});

test('g.2: cancel restores selection/draft and viewport, keeps latest source/revisions/redo; click and round trip preserve redo', () => {
  const h = setup(); h.store.dispatch({ type: 'set-viewport', viewport: N2 }); h.store.undo();
  h.store.setNumericDraft(h.entity.id, '-');
  const before = h.store.getSnapshot();
  for (const action of ['click', 'return', 'cancel']) {
    const token = h.begin()!;
    if (action !== 'click') h.gesture.preview(token, N1);
    if (action === 'return') h.gesture.preview(token, V);
    if (action === 'cancel') {
      h.store.select(null); h.store.setNumericDraft(h.entity.id, '1e-'); h.store.setExpressionSource('x+2');
      h.gesture.cancel(token);
      assert.deepEqual(h.store.getSnapshot().session, before.session);
    } else assert.equal(h.gesture.finish(token), false);
    const after = h.store.getSnapshot();
    assert.deepEqual(after.document.viewport, V); assert.deepEqual(after.history, before.history);
    assert.ok(after.versions.viewportRevision >= before.versions.viewportRevision);
  }
  assert.equal(h.store.getSnapshot().versions.viewportRevision, 6);
  assert.equal(h.store.getSnapshot().document.expressionSource, 'x+2');
  assert.equal(h.forbidden(), 0); h.gesture.dispose();
});

test('g.2: reserve before fit-cancel; competing input cannot steal or queue; reentrant fit lock/dispose/foreign transaction', () => {
  for (const action of ['lock', 'dispose', 'foreign', 'nested', 'replace']) {
    const h = setup(), before = h.store.getSnapshot(); let nested: unknown;
    h.onFit(() => {
      if (action === 'lock') { h.lock.setLocked(true); h.lock.setLocked(false); }
      if (action === 'dispose') h.gesture.dispose();
      if (action === 'foreign') h.store.beginTransaction();
      if (action === 'nested') nested = h.begin();
      if (action === 'replace') h.store.replaceDocument(createEmptyDocument());
    });
    const token = h.begin();
    if (action === 'nested') {
      assert.equal(nested, undefined); assert.ok(token); h.gesture.cancel(token);
    } else {
      assert.equal(token, undefined);
      assert.equal(h.store.getSnapshot().history.transactionActive, action === 'foreign');
      if (action !== 'replace') assert.deepEqual(h.store.getSnapshot().document, before.document);
      if (action === 'foreign') h.store.cancelTransaction();
    }
    assert.equal(h.fits(), 1); assert.equal(h.cleanups(), 1); assert.equal(h.forbidden(), 0); h.gesture.dispose();
  }
});

test('g.2: reentrant lock/dispose during begin and update fences immediately and defers only owned rollback', () => {
  for (const operation of ['begin', 'update']) for (const action of ['lock', 'dispose']) {
    const h = setup(); let fire = false;
    const off = h.store.subscribe(s => {
      if (!fire && s.history.transactionActive && (operation === 'begin' || s.versions.viewportRevision === 1)) {
        fire = true;
        if (action === 'lock') h.lock.setLocked(true); else h.gesture.dispose();
      }
    });
    const token = h.begin();
    if (operation === 'begin') assert.equal(token, undefined);
    else { assert.ok(token); assert.equal(h.gesture.preview(token!, N1), false); assert.equal(h.gesture.owned(token!), false); }
    assert.equal(h.cleanups(), 1); assert.equal(h.deferred.length, 1); assert.equal(h.forbidden(), 0);
    off(); h.lock.setLocked(false);
    assert.equal(h.begin(), undefined, 'no new owner while revoked rollback is pending');
    const stale = h.drain();
    assert.deepEqual(h.store.getSnapshot().document.viewport, V);
    assert.equal(h.store.getSnapshot().history.transactionActive, false);
    assert.equal(h.store.getSnapshot().history.undoDepth, 0);
    h.store.beginTransaction(); h.store.updateTransaction({ type: 'set-viewport', viewport: N2 });
    const foreign = h.store.getSnapshot(); stale.forEach(cb => cb());
    assert.strictEqual(h.store.getSnapshot(), foreign); h.gesture.dispose(); h.store.cancelTransaction();
  }
});

test('g.2: reentrant fit-cancel before update cannot publish preview or resurrect after unlock/dispose', () => {
  for (const action of ['lock', 'dispose']) {
    const h = setup(), token = h.begin()!;
    h.onFit(() => { if (action === 'lock') { h.lock.setLocked(true); h.lock.setLocked(false); } else h.gesture.dispose(); });
    assert.equal(h.gesture.preview(token, N1), false);
    assert.deepEqual(h.store.getSnapshot().document.viewport, V);
    assert.equal(h.store.getSnapshot().versions.viewportRevision, 0);
    assert.equal(h.store.getSnapshot().history.transactionActive, false);
    assert.equal(h.gesture.finish(token), false); assert.equal(h.cleanups(), 1); h.gesture.dispose();
  }
});

test('g.2: deferred rollback cannot touch a new foreign transaction in same epoch or replacement epoch', () => {
  for (const external of ['commit', 'cancel', 'replace']) for (const dispose of [false, true]) {
    const h = setup(), token = h.begin()!;
    const off = h.store.subscribe(s => {
      if (s.versions.viewportRevision === 1) {
        if (dispose) h.gesture.dispose(); else h.lock.setLocked(true);
      }
    });
    h.gesture.preview(token, N1); off(); assert.equal(h.deferred.length, 1);
    if (external === 'commit') h.store.commitTransaction();
    else if (external === 'cancel') h.store.cancelTransaction();
    else h.store.replaceDocument(createEmptyDocument());
    h.store.beginTransaction(); h.store.updateTransaction({ type: 'set-viewport', viewport: N2 });
    const foreign = h.store.getSnapshot(), stale = h.drain();
    stale.forEach(cb => cb()); h.gesture.cancel(token); h.gesture.preview(token, V); h.gesture.finish(token); h.gesture.dispose();
    assert.strictEqual(h.store.getSnapshot(), foreign); assert.equal(h.forbidden(), 0); h.store.cancelTransaction();
  }
});

test('g.2: stale tokens after external end, cancel, dispose/remount cannot change another owner', () => {
  const h = setup(), old = h.begin()!; h.gesture.preview(old, N1); h.store.commitTransaction();
  const fresh = h.begin()!; assert.ok(fresh); assert.notEqual(old.generation, fresh.generation);
  const snapshot = h.store.getSnapshot();
  h.gesture.cancel(old); assert.equal(h.gesture.preview(old, N2), false); assert.equal(h.gesture.finish(old), false);
  assert.strictEqual(h.store.getSnapshot(), snapshot); h.gesture.cancel(fresh); h.gesture.dispose();
  const remount = createViewportGesture(h.store, h.lock, () => {}), next = remount.begin(() => {})!;
  remount.preview(next, N2); const newer = h.store.getSnapshot();
  h.gesture.cancel(); h.gesture.dispose(); h.gesture.preview(old, V); h.gesture.finish(old);
  assert.strictEqual(h.store.getSnapshot(), newer); remount.dispose();
});

test('g.2: cleanup lock→unlock and dispose revoke before release side effects, including during finish', () => {
  for (const action of ['lock', 'dispose', 'external']) {
    const h = setup();
    const token = h.gesture.begin(() => {
      if (action === 'lock') { h.lock.setLocked(true); h.lock.setLocked(false); }
      else if (action === 'dispose') h.gesture.dispose();
      else { h.store.commitTransaction(); h.store.beginTransaction(); }
    })!;
    h.gesture.preview(token, N1);
    assert.equal(h.gesture.finish(token), false);
    if (action === 'external') {
      assert.equal(h.store.getSnapshot().history.transactionActive, true);
      assert.deepEqual(h.store.getSnapshot().document.viewport, N1); h.store.cancelTransaction();
    } else {
      assert.equal(h.store.getSnapshot().history.transactionActive, false);
      assert.deepEqual(h.store.getSnapshot().document.viewport, V);
      assert.equal(h.store.getSnapshot().history.undoDepth, 0);
    }
    h.gesture.dispose();
  }
});

test('g.2: fit-cancel observer viewport edit invalidates reserved baseline before begin; source-only edit survives', () => {
  for (const viewportEdit of [false, true]) {
    const h = setup();
    h.onFit(() => {
      if (viewportEdit) h.store.dispatch({ type: 'set-viewport', viewport: N2 });
      else h.store.setExpressionSource('x+4');
    });
    const token = h.begin();
    if (viewportEdit) {
      assert.equal(token, undefined); assert.deepEqual(h.store.getSnapshot().document.viewport, N2);
      assert.equal(h.store.getSnapshot().history.undoDepth, 1);
      assert.equal(h.store.getSnapshot().history.transactionActive, false);
    } else {
      assert.ok(token); h.gesture.cancel(token);
      assert.equal(h.store.getSnapshot().document.expressionSource, 'x+4');
      assert.deepEqual(h.store.getSnapshot().document.viewport, V);
    }
    h.gesture.dispose();
  }
});

test('h.1: canBegin is read-only and includes deferred reservations, notifications, retiring rollback, foreign transactions, lock/dispose', () => {
  const h = setup(), before = h.store.getSnapshot();
  assert.equal(h.gesture.canBegin(), true);
  const token = h.gesture.reserve(() => {})!;
  for (let i = 0; i < 20; i++) assert.equal(h.gesture.canBegin(), false);
  assert.strictEqual(h.store.getSnapshot(), before); assert.equal(h.fits(), 0);
  assert.equal(h.begin(), undefined); h.gesture.cancel(token); assert.equal(h.gesture.canBegin(), true);
  h.store.beginTransaction(); assert.equal(h.gesture.canBegin(), false); h.store.cancelTransaction();
  h.lock.setLocked(true); assert.equal(h.gesture.canBegin(), false); h.lock.setLocked(false);
  const live = h.begin()!, duringNotification: boolean[] = [];
  const off = h.store.subscribe(s => {
    duringNotification.push(h.gesture.canBegin());
    if (s.versions.viewportRevision === 1) h.lock.setLocked(true);
  });
  h.gesture.preview(live, N1); off(); h.lock.setLocked(false);
  assert.ok(duringNotification.length > 0); assert.ok(duringNotification.every(value => !value));
  h.store.cancelTransaction(); const retired = h.store.getSnapshot();
  assert.equal(h.gesture.canBegin(), false, 'retiring reservation fences the gap after an external end');
  assert.strictEqual(h.store.getSnapshot(), retired); h.drain(); assert.equal(h.gesture.canBegin(), true);
  assert.equal(h.forbidden(), 0); h.gesture.dispose(); assert.equal(h.gesture.canBegin(), false);
});
