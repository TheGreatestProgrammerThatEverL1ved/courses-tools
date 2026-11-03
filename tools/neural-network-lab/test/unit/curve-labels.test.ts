import { withPrimary } from '../fixtures/document.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDocumentStore, createEmptyDocument, createNumericEntity } from '../../src/state/index.ts';
import { defaultCurveLabel, CURVE_LABEL_MAX_LENGTH } from '../../src/plot/curve-label.ts';
import type { CurveLabel } from '../../src/plot/curve-label.ts';

test('E2.8f: atomic label validation/create/replace, literal Unicode, copy/freeze, length та no-op/redo', () => {
  const store = createDocumentStore(); let notifications = 0;
  store.subscribe(() => notifications++);
  assert.deepEqual(store.getSnapshot().document.curveLabel, defaultCurveLabel);
  const invalid: unknown[] = [undefined, null, '', [], {}, { text: 'x' }, { visible: true },
    { text: 12, visible: true }, { text: 'x', visible: 'false' }, { text: 'x', visible: 0 },
    { text: 'x', visible: true, html: true }, { text: 'x'.repeat(CURVE_LABEL_MAX_LENGTH + 1), visible: false }];
  for (const label of invalid) {
    const before = store.getSnapshot();
    const document = withPrimary({ ...before.document }, { curveLabel: label as CurveLabel });
    assert.throws(() => store.dispatch({ type: 'set-curve-label', label: label as CurveLabel }));
    assert.throws(() => store.replaceDocument(document)); assert.throws(() => createDocumentStore(document));
    assert.strictEqual(store.getSnapshot(), before);
  }
  assert.equal(notifications, 0);
  const label = { text: '  Точка 🧠 e\u0301 <img src=x onerror="alert(1)"> & $x$ \\(x\\)  ', visible: true };
  store.dispatch({ type: 'set-curve-label', label });
  const snapshot = store.getSnapshot();
  assert.deepEqual(snapshot.document.curveLabel, label);
  assert.notStrictEqual(snapshot.document.curveLabel, label);
  assert.ok(Object.isFrozen(snapshot.document.curveLabel)); assert.ok(!Object.isFrozen(label));
  label.text = 'mutated'; assert.notEqual(snapshot.document.curveLabel.text, label.text);
  assert.throws(() => { (snapshot.document.curveLabel as { text: string }).text = 'mutated'; });
  assert.deepEqual(structuredClone(snapshot.document), snapshot.document);
  store.undo(); const before = store.getSnapshot();
  assert.equal(before.history.redoDepth, 1);
  assert.equal(store.dispatch({ type: 'set-curve-label', label: { ...defaultCurveLabel } }), false);
  assert.strictEqual(store.getSnapshot(), before); assert.equal(notifications, 2);
  store.redo(); assert.equal(store.getSnapshot().document.curveLabel.text, snapshot.document.curveLabel.text);
  for (const text of ['x'.repeat(120), '🧠'.repeat(60), '', ' ', '\n', '<script>throw 1</script>']) {
    store.dispatch({ type: 'set-curve-label', label: { text, visible: false } });
    assert.equal(store.getSnapshot().document.curveLabel.text, text);
  }
  assert.throws(() => store.dispatch({ type: 'set-curve-label', label: { text: '🧠'.repeat(61), visible: true } }));
});

test('E2.8f: shared history, source/styles/visibility independence, drafts та numeric transactions', () => {
  const entity = createNumericEntity({ kind: 'parameter', label: 'w', value: 2 });
  const store = createDocumentStore(withPrimary({ ...createEmptyDocument(), entities: [entity] }, { source: 'x' }));
  store.select(entity.id); store.setNumericDraft(entity.id, '3.');
  const before = store.getSnapshot(), label = { text: 'A', visible: true };
  store.dispatch({ type: 'set-curve-label', label });
  assert.deepEqual(store.getSnapshot().document, withPrimary({ ...before.document }, { curveLabel: label }));
  assert.strictEqual(store.getSnapshot().versions, before.versions);
  assert.deepEqual(store.getSnapshot().session, before.session);
  store.dispatch({ type: 'set-point-label', label: { text: 'Independent point', visible: false } });
  store.dispatch({ type: 'set-expression-visible', visible: false });
  store.dispatch({ type: 'set-point-style', style: { ...before.document.pointStyle, size: 10 } });
  store.setExpressionSource('x^2'); const versions = store.getSnapshot().versions;
  store.undo(); assert.equal(store.getSnapshot().document.pointStyle.size, 4);
  store.undo(); assert.equal(store.getSnapshot().document.expressionVisible, true);
  store.undo(); assert.equal(store.getSnapshot().document.pointLabel.text, '');
  assert.deepEqual(store.getSnapshot().document.curveLabel, label);
  store.undo(); assert.deepEqual(store.getSnapshot().document.curveLabel, defaultCurveLabel);
  store.redo(); store.redo(); store.redo(); store.redo();
  assert.strictEqual(store.getSnapshot().versions, versions);
  assert.equal(store.getSnapshot().document.expressionSource, 'x^2');
  store.beginTransaction(); const active = store.getSnapshot();
  assert.throws(() => store.dispatch({ type: 'set-curve-label', label: { text: 'B', visible: false } }));
  assert.strictEqual(store.getSnapshot(), active);
  store.updateTransaction({ type: 'set-values', values: [{ id: entity.id, value: 4 }] });
  store.setExpressionSource('(4,6)'); store.cancelTransaction();
  assert.deepEqual(store.getSnapshot().document.curveLabel, label);
  store.beginTransaction(); store.updateTransaction({ type: 'set-values', values: [{ id: entity.id, value: 6 }] });
  store.commitTransaction(); store.undo(); store.redo();
  assert.deepEqual(store.getSnapshot().document.curveLabel, label);
  assert.equal(store.getSnapshot().document.expressionSource, '(4,6)');
  store.beginTransaction(); const snapshot = store.getSnapshot();
  assert.throws(() => store.replaceDocument(withPrimary({ ...snapshot.document }, { curveLabel: { text: 'X', visible: null as unknown as boolean } })));
  assert.strictEqual(store.getSnapshot(), snapshot);
  store.replaceDocument(withPrimary({ ...createEmptyDocument() }, { curveLabel: { text: 'Новий', visible: false } }));
  assert.equal(store.getSnapshot().versions.documentEpoch, 1);
  assert.equal(store.getSnapshot().history.undoDepth, 0); assert.equal(store.getSnapshot().history.transactionActive, false);
});
