import { withPrimary } from '../fixtures/document.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { zoomViewport } from '../../src/plot/viewport.ts';
import { createDocumentStore, createEmptyDocument, createNumericEntity, defaultViewport } from '../../src/state/index.ts';

const extent = { width: 800, height: 600 };
test('E2.9b: Home має спільні immutable defaults, одну history/revision й зберігає решту документа та актуальний source', () => {
  assert.deepEqual(defaultViewport, { xMin: -10, xMax: 10, yMin: -10, yMax: 10 });
  assert.deepEqual(createEmptyDocument().viewport, defaultViewport);
  assert.ok(Object.isFrozen(defaultViewport));
  const store = createDocumentStore(withPrimary({ ...createEmptyDocument(), viewport: { xMin: 2, xMax: 14, yMin: -12, yMax: 4 }, entities: [createNumericEntity({ kind: 'parameter', label: 'w', value: 3 }), createNumericEntity({ kind: 'input', label: 'x', value: 2 })] }, { source: '(3,5)', visible: false, curveStyle: { color: '#123456', width: 6, opacity: 0.5, line: 'dashed' }, pointStyle: { color: '#654321', size: 8, opacity: 0.7, marker: 'open' }, pointLabel: { text: 'Точка', visible: true }, curveLabel: { text: 'Крива', visible: false } }));
  const entity = store.getSnapshot().document.entities[0];
  store.select(entity.id); store.setNumericDraft(entity.id, '-');
  const before = store.getSnapshot(); let notifications = 0;
  store.subscribe(() => notifications++);
  assert.equal(store.dispatch({ type: 'set-viewport', viewport: defaultViewport }), true);
  const after = store.getSnapshot();
  assert.deepEqual(after.document, { ...before.document, viewport: defaultViewport });
  assert.deepEqual(after.versions, { ...before.versions, viewportRevision: 1 });
  assert.deepEqual(after.session, before.session);
  assert.deepEqual(after.history, { undoDepth: 1, redoDepth: 0, transactionActive: false });
  assert.equal(notifications, 1);
  store.setExpressionSource('x+1');
  assert.equal(store.undo(), true);
  assert.deepEqual(store.getSnapshot().document, withPrimary({ ...before.document }, { source: 'x+1' }));
  assert.equal(store.redo(), true);
  assert.deepEqual(store.getSnapshot().document, withPrimary({ ...after.document }, { source: 'x+1' }));
  assert.deepEqual(store.getSnapshot().versions, { ...before.versions, mathRevision: 1, viewportRevision: 3 });
});

test('E2.9b: стандартний Home — no-op зі стабільним snapshot/redo/revisions без повідомлень; transaction guard', () => {
  const store = createDocumentStore();
  store.dispatch({ type: 'set-viewport', viewport: { xMin: 2, xMax: 14, yMin: -12, yMax: 4 } });
  store.undo();
  const before = store.getSnapshot(); let notifications = 0;
  store.subscribe(() => notifications++);
  for (let i = 0; i < 3; i++) assert.equal(store.dispatch({ type: 'set-viewport', viewport: defaultViewport }), false);
  assert.strictEqual(store.getSnapshot(), before); assert.equal(notifications, 0);
  assert.equal(store.redo(), true);
  assert.deepEqual(store.getSnapshot().document.viewport, { xMin: 2, xMax: 14, yMin: -12, yMax: 4 });
  store.beginTransaction(); const locked = store.getSnapshot();
  assert.throws(() => store.dispatch({ type: 'set-viewport', viewport: defaultViewport }));
  assert.strictEqual(store.getSnapshot(), locked); store.cancelTransaction();
});

test('E2.9a: незалежні bounds обох осей, центр і зворотний крок', () => {
  const fixtures = [
    { before: [-10, 10, -10, 10], inside: [-5, 5, -5, 5], outside: [-20, 20, -20, 20], center: [0, 0] },
    { before: [2, 14, -12, 4], inside: [5, 11, -8, 0], outside: [-4, 20, -20, 12], center: [8, -4] },
    { before: [-14, -2, 4, 12], inside: [-11, -5, 6, 10], outside: [-20, 4, 0, 16], center: [-8, 8] },
  ];
  const bounds = ([xMin, xMax, yMin, yMax]: number[]) => ({ xMin, xMax, yMin, yMax });
  for (const f of fixtures) for (const direction of ['in', 'out'] as const) {
    const original = Object.freeze(bounds(f.before));
    const actual = zoomViewport(original, direction, extent);
    assert.deepEqual(actual, bounds(direction === 'in' ? f.inside : f.outside));
    assert.deepEqual([(actual.xMin + actual.xMax) / 2, (actual.yMin + actual.yMax) / 2], f.center);
    assert.deepEqual(zoomViewport(actual, direction === 'in' ? 'out' : 'in', extent), original);
  }
});

test('E2.9a: великі однознакові bounds без переповнення центру, широкий span без проміжного Infinity', () => {
  const a = 2 ** 1023;
  const viewport = { xMin: a, xMax: 1.5 * a, yMin: -1.5 * a, yMax: -a };
  assert.equal(viewport.xMin + viewport.xMax, Infinity);
  assert.deepEqual(zoomViewport(viewport, 'in', extent), { xMin: 1.125 * a, xMax: 1.375 * a, yMin: -1.375 * a, yMax: -1.125 * a });
  assert.deepEqual(zoomViewport(viewport, 'out', extent), { xMin: 0.75 * a, xMax: 1.75 * a, yMin: -1.75 * a, yMax: -0.75 * a });
  const m = Number.MAX_VALUE;
  assert.deepEqual(zoomViewport({ xMin: -m, xMax: m, yMin: -m, yMax: m }, 'in', extent),
    { xMin: -m / 2, xMax: m / 2, yMin: -m / 2, yMax: m / 2 });
});

test('E2.9a: малі допустимі ranges без довільного minimum zoom', () => {
  const viewport = { xMin: -5e-306, xMax: 5e-306, yMin: -5e-306, yMax: 5e-306 };
  assert.deepEqual(zoomViewport(viewport, 'in', extent), { xMin: -2.5e-306, xMax: 2.5e-306, yMin: -2.5e-306, yMax: 2.5e-306 });
  // Existing px/unit constraint depends on actual extent, not a new fixed cap.
  assert.throws(() => zoomViewport(viewport, 'in', { width: 16384, height: 16384 }), RangeError);
});

test('E2.9a: collapse, unchanged axis, overflow bounds/span/scale відхилені до dispatch атомарно', () => {
  for (const [viewport, direction] of [
    [{ xMin: -10, xMax: 10, yMin: 1, yMax: 1 + Number.EPSILON }, 'in'],
    [{ xMin: -10, xMax: 10, yMin: 2 ** 53, yMax: 2 ** 53 + 2 }, 'in'],
    [{ xMin: 1.2e308, xMax: 1.7e308, yMin: -10, yMax: 10 }, 'out'],
    [{ xMin: -8e307, xMax: 8e307, yMin: -10, yMax: 10 }, 'out'],
    [{ xMin: -10, xMax: 10, yMin: 0, yMax: 1e-306 }, 'in'],
    [{ xMin: -10, xMax: 10, yMin: 0, yMax: Number.MIN_VALUE }, 'in'],
  ] as const) {
    const store = createDocumentStore({ ...createEmptyDocument(), viewport });
    const before = store.getSnapshot(); let notifications = 0;
    store.subscribe(() => notifications++);
    assert.throws(() => store.dispatch({ type: 'set-viewport', viewport: zoomViewport(before.document.viewport, direction, extent) }), RangeError);
    assert.strictEqual(store.getSnapshot(), before); assert.equal(notifications, 0);
  }
});

test('E2.9a: burst читає останні bounds; одна дія/history/revision на крок, source збережений на undo/redo', () => {
  const store = createDocumentStore(withPrimary({ ...createEmptyDocument(), entities: [createNumericEntity({ kind: 'parameter', label: 'w', value: 3 }), createNumericEntity({ kind: 'input', label: 'x', value: 2 })] }, { source: 'x', pointLabel: { text: 'P', visible: true }, curveLabel: { text: 'C', visible: true } }));
  const before = store.getSnapshot(); let notifications = 0;
  store.subscribe(() => notifications++);
  for (let i = 0; i < 3; i++) {
    assert.equal(store.dispatch({ type: 'set-viewport', viewport: zoomViewport(store.getSnapshot().document.viewport, 'in', extent) }), true);
  }
  const after = store.getSnapshot();
  assert.deepEqual(after.document, { ...before.document, viewport: { xMin: -1.25, xMax: 1.25, yMin: -1.25, yMax: 1.25 } });
  assert.deepEqual(after.versions, { ...before.versions, viewportRevision: 3 });
  assert.deepEqual(after.history, { undoDepth: 3, redoDepth: 0, transactionActive: false });
  assert.equal(notifications, 3);
  store.setExpressionSource('x+1');
  for (const expected of [2.5, 5, 10]) {
    assert.equal(store.undo(), true);
    assert.deepEqual(store.getSnapshot().document.viewport, { xMin: -expected, xMax: expected, yMin: -expected, yMax: expected });
    assert.equal(store.getSnapshot().document.expressionSource, 'x+1');
  }
  for (const expected of [5, 2.5, 1.25]) {
    assert.equal(store.redo(), true);
    assert.deepEqual(store.getSnapshot().document.viewport, { xMin: -expected, xMax: expected, yMin: -expected, yMax: expected });
  }
  assert.deepEqual(store.getSnapshot().versions, { ...before.versions, mathRevision: 1, viewportRevision: 9 });
  store.beginTransaction(); const locked = store.getSnapshot();
  assert.throws(() => store.dispatch({ type: 'set-viewport', viewport: zoomViewport(locked.document.viewport, 'in', extent) }));
  assert.strictEqual(store.getSnapshot(), locked); store.cancelTransaction();
});
