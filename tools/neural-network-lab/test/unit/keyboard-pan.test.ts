import { withPrimary } from '../fixtures/document.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mountKeyboardPan } from '../../src/plot/keyboard-pan.ts';
import { createViewportLock } from '../../src/plot/viewport-lock.ts';
import { createDocumentStore, createEmptyDocument, createNumericEntity } from '../../src/state/index.ts';

const viewport = { xMin: 2, xMax: 18, yMin: -12, yMax: 12 };
function harness(v = viewport) {
  const doc = { activeElement: null as EventTarget | null };
  const rect = { width: 800.9, height: 600.9 };
  const host = Object.assign(new EventTarget(), { ownerDocument: doc, getBoundingClientRect: () => rect });
  doc.activeElement = host;
  const entity = createNumericEntity({ kind: 'parameter', label: 'w', value: 7 });
  const store = createDocumentStore(withPrimary({ ...createEmptyDocument(), viewport: v, entities: [entity] }, { source: 'x+1', curveStyle: { color: '#123456', width: 3, opacity: 0.5, line: 'dashed' }, pointLabel: { text: 'P', visible: true }, curveLabel: { text: 'C', visible: true } }));
  store.select(entity.id); store.setNumericDraft(entity.id, '-');
  const messages: string[] = [], commands: unknown[] = [];
  const dispatch = store.dispatch;
  store.dispatch = command => { commands.push(command); return dispatch(command); };
  const viewportLock = createViewportLock();
  const pan = mountKeyboardPan(host as unknown as HTMLDivElement, store, m => messages.push(m), viewportLock);
  function key(key: string, extra: Record<string, unknown> = {}, prevented = false) {
    const event = Object.assign(new Event('keydown', { cancelable: true }), { key, ...extra });
    if (prevented) event.preventDefault();
    host.dispatchEvent(event); return event;
  }
  return { doc, rect, host, store, messages, commands, pan, key, viewportLock };
}

test('E2.9e: Arrow/Shift+Arrow/autorepeat check live lock; unlock alone is inert and new keydown works', () => {
  const h = harness(), before = h.store.getSnapshot();
  h.viewportLock.setLocked(true);
  for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) for (const shiftKey of [false, true]) {
    h.key(key, { shiftKey, repeat: true });
  }
  assert.strictEqual(h.store.getSnapshot(), before);
  assert.deepEqual(h.commands, []); assert.deepEqual(h.messages, []);
  h.viewportLock.setLocked(false); assert.strictEqual(h.store.getSnapshot(), before);
  h.key('ArrowRight', { shiftKey: true });
  assert.deepEqual(h.store.getSnapshot().document.viewport, { xMin: 1.2, xMax: 17.2, yMin: -12, yMax: 12 });
  h.pan.dispose();
});

test('E2.9c.2: independent bounds for all four directions and Shift, integer renderer extent, atomic command/history', () => {
  for (const [key, normal, shifted] of [
    ['ArrowLeft', { xMin: 2.2, xMax: 18.2, yMin: -12, yMax: 12 }, { xMin: 2.8, xMax: 18.8, yMin: -12, yMax: 12 }],
    ['ArrowRight', { xMin: 1.8, xMax: 17.8, yMin: -12, yMax: 12 }, { xMin: 1.2, xMax: 17.2, yMin: -12, yMax: 12 }],
    ['ArrowUp', { xMin: 2, xMax: 18, yMin: -12.4, yMax: 11.6 }, { xMin: 2, xMax: 18, yMin: -13.6, yMax: 10.4 }],
    ['ArrowDown', { xMin: 2, xMax: 18, yMin: -11.6, yMax: 12.4 }, { xMin: 2, xMax: 18, yMin: -10.4, yMax: 13.6 }],
  ] as const) for (const shiftKey of [false, true]) {
    const h = harness(), before = h.store.getSnapshot(), expected = shiftKey ? shifted : normal;
    assert.equal(h.key(key, { shiftKey }).defaultPrevented, true);
    const after = h.store.getSnapshot();
    assert.deepEqual(h.commands, [{ type: 'set-viewport', viewport: expected }]);
    assert.deepEqual(after.document, { ...before.document, viewport: expected });
    assert.deepEqual(after.session, before.session);
    assert.deepEqual(after.versions, { ...before.versions, viewportRevision: before.versions.viewportRevision + 1 });
    assert.deepEqual(after.history, { undoDepth: 1, redoDepth: 0, transactionActive: false });
    h.store.setExpressionSource('x+2');
    h.store.undo(); assert.deepEqual(h.store.getSnapshot().document.viewport, viewport);
    h.store.redo(); assert.deepEqual(h.store.getSnapshot().document.viewport, expected);
    assert.equal(h.store.getSnapshot().document.expressionSource, 'x+2');
    h.pan.dispose();
  }
});

test('E2.9c.2: repeat reads latest viewport/extent, one undo per keydown without keyup transaction', () => {
  const h = harness();
  h.key('ArrowRight');
  h.rect.width = 400;
  h.key('ArrowRight', { repeat: true }); h.key('ArrowRight', { repeat: true });
  assert.equal(h.commands.length, 3);
  assert.equal(h.store.getSnapshot().history.undoDepth, 3);
  assert.equal(h.store.getSnapshot().history.transactionActive, false);
  const xs = [2, 1.8, 1.4, 1];
  assert.ok(Math.abs(h.store.getSnapshot().document.viewport.xMin - xs[3]) < 1e-14);
  for (let i = 2; i >= 0; i--) {
    h.store.undo(); assert.ok(Math.abs(h.store.getSnapshot().document.viewport.xMin - xs[i]) < 1e-14);
  }
  for (let i = 1; i <= 3; i++) {
    h.store.redo(); assert.ok(Math.abs(h.store.getSnapshot().document.viewport.xMin - xs[i]) < 1e-14);
  }
  h.pan.dispose();
});

test('E2.9c.2: focus, modifiers, composition, handled keys, Tab and active transaction are untouched; dispose removes listener', () => {
  const h = harness(), before = h.store.getSnapshot();
  for (const extra of [{ ctrlKey: true }, { altKey: true }, { metaKey: true }, { isComposing: true }]) {
    assert.equal(h.key('ArrowLeft', extra).defaultPrevented, false);
  }
  for (const key of ['Tab', 'Home', 'End', 'Escape', 'a']) assert.equal(h.key(key).defaultPrevented, false);
  h.key('ArrowLeft', {}, true);
  h.doc.activeElement = new EventTarget(); assert.equal(h.key('ArrowLeft').defaultPrevented, false);
  assert.strictEqual(h.store.getSnapshot(), before);
  h.doc.activeElement = h.host;
  h.store.beginTransaction(); const locked = h.store.getSnapshot();
  assert.equal(h.key('ArrowDown').defaultPrevented, false); assert.strictEqual(h.store.getSnapshot(), locked);
  h.store.cancelTransaction(); h.pan.dispose();
  const disposed = h.store.getSnapshot(); h.key('ArrowLeft'); assert.strictEqual(h.store.getSnapshot(), disposed);
  assert.deepEqual(h.commands, []); assert.deepEqual(h.messages, []);
});

test('E2.9c.2: rounded no-op preserves snapshot and redo; invalid extent/overflow reject atomically with diagnostic', () => {
  const h = harness({ xMin: 1e100, xMax: 1e100 + 2e84, yMin: -12, yMax: 12 });
  h.store.dispatch({ type: 'set-viewport', viewport }); h.store.undo();
  const before = h.store.getSnapshot();
  h.key('ArrowLeft'); assert.strictEqual(h.store.getSnapshot(), before); assert.equal(before.history.redoDepth, 1);
  for (const size of [0, 16385, NaN]) {
    h.rect.width = size; h.key('ArrowDown');
    assert.strictEqual(h.store.getSnapshot(), before); assert.match(h.messages.at(-1)!, /Не вдалося зсунути графік/);
  }
  h.rect.width = 800;
  h.store.replaceDocument({ ...before.document, viewport: { xMin: -10, xMax: 10, yMin: 1.6e308, yMax: 1.7e308 } });
  h.rect.height = 1;
  const extreme = h.store.getSnapshot(); h.key('ArrowDown', { shiftKey: true });
  assert.strictEqual(h.store.getSnapshot(), extreme); assert.match(h.messages.at(-1)!, /Не вдалося зсунути графік/);
  h.key('ArrowLeft'); assert.equal(h.messages.at(-1), '');
  assert.equal(h.store.getSnapshot().history.undoDepth, 1);
  h.pan.dispose();
});
