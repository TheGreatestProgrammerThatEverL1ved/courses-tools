import { withPrimary } from '../fixtures/document.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDocumentStore, createEmptyDocument, createNumericEntity } from '../../src/state/index.ts';
import { copyPointStyle, defaultCurveStyle, defaultPointStyle } from '../../src/plot/styles.ts';
import type { PointStyle } from '../../src/plot/styles.ts';
import { createNumericRenderer } from '../../src/plot/adapter.ts';

const custom: PointStyle = { color: '#C74440', size: 7.5, opacity: 0.35, marker: 'open' };
test('E2.8c: валідовані окремі дані, atomic rejection, freeze/no-op й межі', () => {
  const store = createDocumentStore(); let notifications = 0;
  store.subscribe(() => notifications++);
  for (const style of [null, undefined, {}, { ...custom, extra: true },
    ...['red', '#fff', '#gg0000', 'var(--color-focus)', 'url(javascript:alert(1))', '<svg onload=alert(1)>'].map(color => ({ ...custom, color })),
    ...[NaN, Infinity, 0, 21, '4'].map(size => ({ ...custom, size })),
    ...[NaN, Infinity, -0.1, 1.01, '0.5'].map(opacity => ({ ...custom, opacity })),
    { ...custom, marker: 'square' }, { ...custom, marker: () => 'open' },
  ]) {
    const before = store.getSnapshot();
    assert.throws(() => store.dispatch({ type: 'set-point-style', style: style as PointStyle }));
    assert.strictEqual(store.getSnapshot(), before);
    assert.throws(() => store.replaceDocument(withPrimary({ ...before.document }, { pointStyle: style as PointStyle })));
    assert.strictEqual(store.getSnapshot(), before);
  }
  assert.equal(notifications, 0);
  const mutable = { ...custom };
  store.dispatch({ type: 'set-point-style', style: mutable });
  const accepted = store.getSnapshot(); mutable.size = 19;
  assert.deepEqual(accepted.document.pointStyle, { ...custom, color: '#c74440' });
  assert.ok(Object.isFrozen(accepted.document.pointStyle));
  assert.deepEqual(structuredClone(accepted.document), accepted.document);
  assert.equal(store.dispatch({ type: 'set-point-style', style: custom }), false);
  assert.strictEqual(store.getSnapshot(), accepted); assert.equal(notifications, 1);
  for (const size of [1, 20]) for (const opacity of [0, 1]) for (const marker of ['filled', 'open'] as const)
    assert.deepEqual(copyPointStyle({ color: 'theme', size, opacity, marker }), { color: 'theme', size, opacity, marker });
});

test('E2.8c: незалежні стилі, source transitions, numeric history й транзакції', () => {
  const parameter = createNumericEntity({ kind: 'parameter', label: 'w', value: 2 });
  const store = createDocumentStore({ ...createEmptyDocument(), entities: [parameter] });
  store.setExpressionSource('x');
  store.select(parameter.id); store.setNumericDraft(parameter.id, '3.');
  const session = store.getSnapshot().session;
  store.dispatch({ type: 'set-values', values: [{ id: parameter.id, value: 5 }] });
  store.setNumericDraft(parameter.id, '6.');
  const numerical = store.getSnapshot();
  store.dispatch({ type: 'set-point-style', style: custom });
  assert.strictEqual(store.getSnapshot().versions, numerical.versions);
  assert.deepEqual(store.getSnapshot().session, numerical.session);
  assert.equal(store.getSnapshot().session.selectedEntityId, session.selectedEntityId);
  assert.deepEqual(store.getSnapshot().document.curveStyle, defaultCurveStyle);
  store.dispatch({ type: 'set-curve-style', style: { ...defaultCurveStyle, width: 8 } });
  for (const source of ['1+', '(2,4)', 'x^2']) {
    store.setExpressionSource(source); assert.equal(store.getSnapshot().document.pointStyle.size, 7.5);
    assert.equal(store.getSnapshot().document.curveStyle.width, 8);
  }
  const versions = store.getSnapshot().versions;
  store.undo(); assert.equal(store.getSnapshot().document.curveStyle.width, 2);
  store.undo(); assert.deepEqual(store.getSnapshot().document.pointStyle, defaultPointStyle);
  assert.equal(store.getSnapshot().document.expressionSource, 'x^2'); assert.strictEqual(store.getSnapshot().versions, versions);
  store.redo(); store.redo(); assert.equal(store.getSnapshot().document.pointStyle.size, 7.5);
  store.undo(); store.undo(); store.undo(); assert.equal(store.getSnapshot().document.entities[0].value, 2);
  store.redo(); store.redo(); store.redo(); assert.equal(store.getSnapshot().document.entities[0].value, 5);
  store.setNumericDraft(parameter.id, '6'); store.commitNumericDraft();
  assert.equal(store.getSnapshot().document.entities[0].value, 6);
  store.beginTransaction(); const active = store.getSnapshot();
  assert.throws(() => store.dispatch({ type: 'set-point-style', style: defaultPointStyle }));
  assert.strictEqual(store.getSnapshot(), active);
  store.updateTransaction({ type: 'set-values', values: [{ id: parameter.id, value: 7 }] });
  store.setExpressionSource('(2,4)'); store.cancelTransaction();
  assert.equal(store.getSnapshot().document.entities[0].value, 6);
  assert.equal(store.getSnapshot().document.pointStyle.size, 7.5);
  assert.equal(store.getSnapshot().document.expressionSource, '(2,4)');
  store.beginTransaction(); store.updateTransaction({ type: 'set-point-style', style: defaultPointStyle });
  store.updateTransaction({ type: 'set-values', values: [{ id: parameter.id, value: 8 }] });
  store.commitTransaction(); store.undo();
  assert.equal(store.getSnapshot().document.pointStyle.size, 7.5);
  assert.equal(store.getSnapshot().document.entities[0].value, 6);
  store.redo(); assert.deepEqual(store.getSnapshot().document.pointStyle, defaultPointStyle);
});

test('E2.8c: marker identity/coordinates, style-only без geometry/extent changes, незалежність кривої', () => {
  const live: { kind: string; parents: unknown; attributes: Record<string, unknown>; setAttribute(a: Record<string, unknown>): void }[] = [];
  let creates = 0, updates = 0, extents = 0, freed = 0;
  const renderer = createNumericRenderer({
    create(kind, parents, attributes) {
      const object = { kind, parents, attributes, setAttribute(a: Record<string, unknown>) { assert.equal(Object.hasOwn(a, 'face'), false); this.attributes = { ...this.attributes, ...a }; updates++; } };
      creates++; live.push(object); return object;
    },
    removeObject(object) { live.splice(live.indexOf(object), 1); },
    suspendUpdate() {}, unsuspendUpdate() {}, resizeContainer() { extents++; }, setBoundingBox() {},
  }, () => freed++);
  const point = Object.freeze({ kind: 'point', coordinates: Object.freeze([2, 4] as const) } as const);
  const viewport = { xMin: -10, xMax: 10, yMin: -10, yMax: 10, width: 800, height: 600 };
  renderer.render(point, viewport);
  const marker = live[0], parents = marker.parents;
  for (const style of [custom, { ...custom, marker: 'filled' } as const, { ...custom, opacity: 0 }, defaultPointStyle]) {
    renderer.render(point, viewport, defaultCurveStyle, style);
    assert.strictEqual(live[0], marker); assert.strictEqual(marker.parents, parents);
    assert.deepEqual(marker.parents, [2, 4]); assert.equal(creates, 1); assert.equal(extents, 1);
    assert.equal(marker.attributes.size, style.size); assert.equal(marker.attributes.strokeOpacity, style.opacity);
    assert.equal(marker.attributes.fillOpacity, style.marker === 'open' ? 0 : style.opacity);
    assert.equal(marker.attributes.strokeColor, style.color === 'theme' ? 'var(--color-focus)' : '#c74440');
  }
  const count = updates;
  renderer.render(point, viewport, { ...defaultCurveStyle, width: 12 }); assert.equal(updates, count);
  assert.throws(() => renderer.render(point, viewport, defaultCurveStyle, { ...custom, size: NaN }));
  assert.equal(updates, count); assert.strictEqual(live[0], marker);
  const geometry = [[[-1, -1], [1, 1]]] as const;
  renderer.render(geometry, viewport, { ...defaultCurveStyle, width: 6 }, custom);
  const curve = live[0], curveCount = updates;
  renderer.render(geometry, viewport, { ...defaultCurveStyle, width: 6 }, defaultPointStyle);
  assert.strictEqual(live[0], curve); assert.equal(updates, curveCount);
  assert.equal(curve.attributes.strokeWidth, 6);
  renderer.render(point, viewport, defaultCurveStyle, custom);
  assert.equal(live.length, 1); assert.equal(live[0].attributes.fillOpacity, 0);
  renderer.dispose(); renderer.dispose(); assert.equal(live.length, 0); assert.equal(freed, 1);
});
