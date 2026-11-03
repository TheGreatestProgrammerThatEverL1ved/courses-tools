import { withPrimary } from '../fixtures/document.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDocumentStore, createEmptyDocument, createNumericEntity } from '../../src/state/index.ts';
import { createNumericRenderer } from '../../src/plot/adapter.ts';
import { defaultCurveStyle, defaultPointStyle } from '../../src/plot/styles.ts';

test('E2.8d: boolean validation атомарна для command/initial/replace, no-op зберігає snapshot і redo', () => {
  const store = createDocumentStore(); let notifications = 0;
  store.subscribe(() => notifications++);
  assert.equal(store.getSnapshot().document.expressionVisible, true);
  for (const visible of [undefined, null, 0, 1, 'true', 'false', {}, [], () => false]) {
    const before = store.getSnapshot(), document = withPrimary({ ...before.document }, { visible: visible as boolean });
    assert.throws(() => store.dispatch({ type: 'set-expression-visible', visible: visible as boolean }));
    assert.throws(() => store.replaceDocument(document));
    assert.throws(() => createDocumentStore(document));
    assert.strictEqual(store.getSnapshot(), before);
  }
  assert.equal(notifications, 0);
  store.dispatch({ type: 'set-expression-visible', visible: false }); store.undo();
  const before = store.getSnapshot();
  assert.equal(before.history.redoDepth, 1);
  assert.equal(store.dispatch({ type: 'set-expression-visible', visible: true }), false);
  assert.strictEqual(store.getSnapshot(), before); assert.equal(notifications, 2);
  store.redo(); assert.equal(store.getSnapshot().document.expressionVisible, false);
  assert.ok(Object.isFrozen(store.getSnapshot().document));
  assert.deepEqual(structuredClone(store.getSnapshot().document), store.getSnapshot().document);
});

test('E2.8d: visibility history зберігає source, незалежні стилі, NumericEntity і числові транзакції', () => {
  const entity = createNumericEntity({ kind: 'parameter', label: 'w', value: 2 });
  const curveStyle = { ...defaultCurveStyle, width: 7, opacity: 0 };
  const pointStyle = { ...defaultPointStyle, size: 10, opacity: 0.4, marker: 'open' as const };
  const store = createDocumentStore(withPrimary({ ...createEmptyDocument(), entities: [entity] }, { curveStyle: curveStyle, pointStyle: pointStyle }));
  store.select(entity.id); store.setNumericDraft(entity.id, '3.'); store.setExpressionSource('x^2');
  const before = store.getSnapshot();
  store.dispatch({ type: 'set-expression-visible', visible: false });
  let now = store.getSnapshot();
  assert.strictEqual(now.versions, before.versions); assert.deepEqual(now.session, before.session);
  assert.deepEqual(now.document, withPrimary({ ...before.document }, { visible: false }));
  assert.equal(now.history.undoDepth, 1);
  for (const source of ['(2,4)', '1+', '1/x']) store.setExpressionSource(source);
  const versions = store.getSnapshot().versions;
  store.undo(); assert.equal(store.getSnapshot().document.expressionVisible, true);
  store.redo(); now = store.getSnapshot();
  assert.strictEqual(now.versions, versions); assert.equal(now.document.expressionSource, '1/x');
  assert.deepEqual(now.document.curveStyle, curveStyle); assert.deepEqual(now.document.pointStyle, pointStyle);
  assert.equal(now.document.entities[0].visible, true);
  store.dispatch({ type: 'set-visible', id: entity.id, visible: false });
  store.dispatch({ type: 'set-expression-visible', visible: true });
  assert.equal(store.getSnapshot().document.entities[0].visible, false);
  store.undo();
  store.beginTransaction(); const active = store.getSnapshot();
  assert.throws(() => store.dispatch({ type: 'set-expression-visible', visible: true }));
  assert.throws(() => store.undo()); assert.throws(() => store.redo()); assert.strictEqual(store.getSnapshot(), active);
  store.updateTransaction({ type: 'set-values', values: [{ id: entity.id, value: 4 }] });
  store.setExpressionSource('(3,5)'); store.cancelTransaction();
  assert.equal(store.getSnapshot().document.entities[0].value, 2);
  assert.equal(store.getSnapshot().document.expressionVisible, false);
  store.beginTransaction(); store.updateTransaction({ type: 'set-values', values: [{ id: entity.id, value: 6 }] });
  store.commitTransaction(); store.undo(); store.redo();
  assert.equal(store.getSnapshot().document.entities[0].value, 6);
  assert.equal(store.getSnapshot().document.expressionVisible, false);
  assert.equal(store.getSnapshot().document.expressionSource, '(3,5)');
});

test('E2.8d: renderer перемикає всі objects на місці без координат/opacity/extent changes', () => {
  const objects: { parents: unknown; attributes: Record<string, unknown>; setAttribute(a: Record<string, unknown>): void }[] = [];
  let creates = 0, removes = 0, extents = 0, freed = 0;
  const renderer = createNumericRenderer({
    create(_kind, parents, attributes) {
      creates++; const item = { parents, attributes, setAttribute(a: Record<string, unknown>) { this.attributes = { ...this.attributes, ...a }; } };
      objects.push(item); return item;
    },
    removeObject(item) { objects.splice(objects.indexOf(item), 1); removes++; },
    suspendUpdate() {}, unsuspendUpdate() {}, resizeContainer() { extents++; }, setBoundingBox() {},
  }, () => freed++);
  const viewport = { xMin: -10, xMax: 10, yMin: -10, yMax: 10, width: 800, height: 600 };
  const segments = [[[-2, -0.5], [-1, -1]], [[1, 1], [2, 0.5]]] as const;
  const point = { kind: 'point', coordinates: [200, 400] } as const;
  for (const geometry of [segments, point]) {
    renderer.render(geometry, viewport, { ...defaultCurveStyle, opacity: 0 }, { ...defaultPointStyle, opacity: 0 });
    const accepted = [...objects], parents = objects.map(o => o.parents);
    const count = { creates, removes, extents };
    for (const visible of [false, true, false, true]) {
      renderer.render(geometry, viewport, { ...defaultCurveStyle, opacity: 0 }, { ...defaultPointStyle, opacity: 0 }, visible);
      assert.deepEqual({ creates, removes, extents }, count);
      objects.forEach((o, i) => {
        assert.strictEqual(o, accepted[i]); assert.strictEqual(o.parents, parents[i]);
        assert.equal(o.attributes.visible, visible); assert.equal(o.attributes.strokeOpacity, 0);
      });
    }
    assert.throws(() => renderer.render(geometry, viewport, defaultCurveStyle, defaultPointStyle, 'false' as unknown as boolean));
    assert.deepEqual({ creates, removes, extents }, count);
  }
  renderer.render(segments, viewport, defaultCurveStyle, defaultPointStyle, false);
  assert.equal(objects.length, 2); objects.forEach(o => assert.equal(o.attributes.visible, false));
  renderer.render(point, viewport, defaultCurveStyle, { ...defaultPointStyle, size: 9 }, false);
  assert.equal(objects.length, 1); assert.equal(objects[0].attributes.visible, false); assert.equal(objects[0].attributes.size, 9);
  renderer.dispose(); renderer.dispose(); assert.equal(objects.length, 0); assert.equal(freed, 1);
});
