import { withPrimary } from '../fixtures/document.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDocumentStore, createEmptyDocument, createNumericEntity } from '../../src/state/index.ts';
import { copyCurveStyle, defaultCurveStyle } from '../../src/plot/styles.ts';
import type { CurveStyle } from '../../src/plot/styles.ts';
import { createNumericRenderer } from '../../src/plot/adapter.ts';

const custom: CurveStyle = { color: '#C74440', width: 4.5, opacity: 0.35, line: 'dashed' };
test('E2.8b: стиль копіюється/freeze; небезпечні й некоректні значення відхиляються атомарно', () => {
  const store = createDocumentStore(); let notifications = 0;
  store.subscribe(() => notifications++);
  for (const style of [null, undefined, {}, { ...custom, extra: true },
    ...['red', '#fff', '#gg0000', 'var(--color-focus)', 'url(javascript:alert(1))', '<svg onload=alert(1)>'].map(color => ({ ...custom, color })),
    ...[NaN, Infinity, 0, 13, '2'].map(width => ({ ...custom, width })),
    ...[NaN, Infinity, -0.1, 1.01, '0.5'].map(opacity => ({ ...custom, opacity })),
    { ...custom, line: 'javascript' }, { ...custom, line: () => 'solid' },
  ]) {
    const before = store.getSnapshot();
    assert.throws(() => store.dispatch({ type: 'set-curve-style', style: style as CurveStyle }));
    assert.strictEqual(store.getSnapshot(), before);
    assert.throws(() => store.replaceDocument(withPrimary({ ...before.document }, { curveStyle: style as CurveStyle })));
    assert.strictEqual(store.getSnapshot(), before);
  }
  assert.equal(notifications, 0);
  const mutable = { ...custom };
  store.dispatch({ type: 'set-curve-style', style: mutable });
  const accepted = store.getSnapshot(); mutable.width = 9;
  assert.deepEqual(accepted.document.curveStyle, { ...custom, color: '#c74440' });
  assert.ok(Object.isFrozen(accepted.document.curveStyle));
  assert.deepEqual(structuredClone(accepted.document), accepted.document);
  assert.equal(store.dispatch({ type: 'set-curve-style', style: custom }), false);
  assert.strictEqual(store.getSnapshot(), accepted); assert.equal(notifications, 1);
  for (const width of [1, 12]) for (const opacity of [0, 1]) for (const line of ['solid', 'dashed', 'dotted'] as const)
    assert.deepEqual(copyCurveStyle({ color: 'theme', width, opacity, line }), { color: 'theme', width, opacity, line });
});

test('E2.8b: style history незалежна від source/ревізій, числові undo/redo й транзакції збережені', () => {
  const parameter = createNumericEntity({ kind: 'parameter', label: 'w', value: 2 });
  const store = createDocumentStore({ ...createEmptyDocument(), entities: [parameter] });
  store.setExpressionSource('x');
  store.dispatch({ type: 'set-values', values: [{ id: parameter.id, value: 5 }] });
  const numerical = store.getSnapshot();
  store.dispatch({ type: 'set-curve-style', style: custom });
  assert.strictEqual(store.getSnapshot().versions, numerical.versions);
  store.setExpressionSource('1+'); store.setExpressionSource('(2,4)'); store.setExpressionSource('x^2');
  const versions = store.getSnapshot().versions;
  store.undo(); assert.deepEqual(store.getSnapshot().document.curveStyle, defaultCurveStyle);
  assert.equal(store.getSnapshot().document.expressionSource, 'x^2');
  assert.strictEqual(store.getSnapshot().versions, versions);
  store.redo(); assert.equal(store.getSnapshot().document.curveStyle.width, 4.5);
  assert.strictEqual(store.getSnapshot().versions, versions);
  store.undo(); store.undo(); assert.equal(store.getSnapshot().document.entities[0].value, 2);
  assert.equal(store.getSnapshot().document.expressionSource, 'x^2');
  store.redo(); store.redo(); assert.equal(store.getSnapshot().document.entities[0].value, 5);
  const before = store.getSnapshot().document;
  store.beginTransaction();
  const active = store.getSnapshot();
  assert.throws(() => store.dispatch({ type: 'set-curve-style', style: defaultCurveStyle }));
  assert.strictEqual(store.getSnapshot(), active);
  store.updateTransaction({ type: 'set-values', values: [{ id: parameter.id, value: 7 }] });
  store.setExpressionSource('2x'); store.cancelTransaction();
  assert.equal(store.getSnapshot().document.entities[0].value, 5);
  assert.deepEqual(store.getSnapshot().document.curveStyle, before.curveStyle);
  assert.equal(store.getSnapshot().document.expressionSource, '2x');
  store.beginTransaction();
  store.updateTransaction({ type: 'set-values', values: [{ id: parameter.id, value: 8 }] });
  store.commitTransaction(); store.undo(); assert.equal(store.getSnapshot().document.entities[0].value, 5);
  assert.deepEqual(store.getSnapshot().document.curveStyle, before.curveStyle);
});

test('E2.8b: усі сегменти стилізуються на місці без координат/gaps/створення objects; point типовий', () => {
  const geometry = Object.freeze([Object.freeze([[-2, -0.5] as const, [-1, -1] as const]), Object.freeze([[1, 1] as const, [2, 0.5] as const])]);
  const viewport = { xMin: -2, xMax: 2, yMin: -2, yMax: 2, width: 800, height: 600 };
  const live: { kind: string; parents: unknown; attributes: Record<string, unknown>; setAttribute(a: Record<string, unknown>): void }[] = [];
  let creates = 0, updates = 0, extents = 0;
  const renderer = createNumericRenderer({
    create(kind, parents, attributes) {
      const object = { kind, parents, attributes, setAttribute(a: Record<string, unknown>) { this.attributes = { ...this.attributes, ...a }; updates++; } };
      creates++; live.push(object); return object;
    },
    removeObject(object) { live.splice(live.indexOf(object), 1); },
    suspendUpdate() {}, unsuspendUpdate() {}, resizeContainer() { extents++; }, setBoundingBox() {},
  }, () => {});
  renderer.render(geometry, viewport);
  const coordinates = structuredClone(live.map(o => o.parents)); const identities = [...live];
  renderer.render(geometry, viewport, custom);
  assert.equal(creates, 2); assert.equal(extents, 1); assert.equal(updates, 2);
  assert.deepEqual(live.map(o => o.parents), coordinates); assert.deepEqual(live, identities);
  for (const object of live) {
    assert.equal(object.attributes.strokeColor, '#c74440'); assert.equal(object.attributes.strokeWidth, 4.5);
    assert.equal(object.attributes.strokeOpacity, 0.35); assert.equal(object.attributes.dash, 3);
    assert.equal(object.attributes.doAdvancedPlot, false);
  }
  assert.throws(() => renderer.render(geometry, viewport, { ...custom, color: 'url(bad)' } as unknown as CurveStyle));
  assert.equal(updates, 2); assert.equal(creates, 2);
  renderer.render(geometry, viewport, { ...custom, line: 'dotted' });
  for (const object of live) { assert.equal(object.attributes.dash, 7); assert.equal(object.attributes.lineCap, 'round'); }
  const point = { kind: 'point', coordinates: [2, 4] } as const;
  renderer.render(point, viewport, custom);
  assert.equal(live[0].attributes.strokeColor, 'var(--color-focus)'); assert.equal(live[0].attributes.size, 4);
  const beforePoint = updates;
  renderer.render(point, viewport, { ...custom, width: 12, opacity: 0 }); assert.equal(updates, beforePoint);
  renderer.render(geometry, viewport, custom); assert.equal(live.length, 2);
  for (const object of live) assert.equal(object.attributes.strokeColor, '#c74440');
});
