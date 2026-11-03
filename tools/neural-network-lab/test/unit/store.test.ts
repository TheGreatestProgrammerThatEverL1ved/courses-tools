import { withPrimary } from '../fixtures/document.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createDocumentStore, createEmptyDocument, createNumericEntity,
  selectCanRedo, selectCanUndo, selectDocument, selectEntity, selectNumericDraft,
  selectSelectedEntity, selectVersions,
} from '../../src/state/index.ts';
import type { DocumentCommand, DocumentStore, EntityId, LabDocument, StoreSnapshot } from '../../src/state/index.ts';
import type { ComputationMetadata } from '../../src/workers/protocol.ts';

function fixture() {
  const weight = createNumericEntity({ kind: 'parameter', label: 'w', value: 2 });
  const bias = createNumericEntity({ kind: 'parameter', label: 'b', value: -1 });
  const input = createNumericEntity({ kind: 'input', label: 'x', value: 0.5 });
  const document = { ...createEmptyDocument(), entities: [weight, bias, input] };
  return { weight, bias, input, document, store: createDocumentStore(document) };
}

const setValue = (id: EntityId, value: number): DocumentCommand => ({ type: 'set-values', values: [{ id, value }] });
const revisions = (store: DocumentStore) => {
  const v = selectVersions(store.getSnapshot());
  return [v.documentEpoch, v.mathRevision, v.inputRevision, v.viewportRevision];
};

test('source одного виразу переживає числові undo/redo, layout і заміну документа', () => {
  const { store, weight } = fixture();
  store.dispatch(setValue(weight.id, 5));
  store.undo();
  const history = store.getSnapshot().history;
  const beforeSource = store.getSnapshot().versions;
  store.setExpressionSource('f\\left(\\right)');
  assert.deepEqual(store.getSnapshot().versions, { ...beforeSource, mathRevision: beforeSource.mathRevision + 1 });
  assert.deepEqual(store.getSnapshot().history, history);
  assert.equal(store.getSnapshot().document.expressionSource, 'f\\left(\\right)');
  store.setWorkspaceLayout({ ...store.getSnapshot().workspace, networkRatio: 0.6 });
  store.redo();
  assert.equal(store.getSnapshot().document.expressionSource, 'f\\left(\\right)');
  store.undo();
  assert.equal(store.getSnapshot().document.expressionSource, 'f\\left(\\right)');
  assert.equal(store.setExpressionSource('f\\left(\\right)'), false);
  const before = store.getSnapshot();
  assert.throws(() => store.setExpressionSource(42 as unknown as string));
  assert.equal(store.getSnapshot(), before);
  store.replaceDocument(withPrimary({ ...before.document }, { source: '\\frac{1}{2}' }));
  assert.equal(store.getSnapshot().document.expressionSource, '\\frac{1}{2}');
  store.beginTransaction();
  store.setExpressionSource('x_1');
  assert.equal(store.commitTransaction(), false);
  assert.equal(store.getSnapshot().history.undoDepth, 0);
  store.beginTransaction();
  store.setExpressionSource('y');
  store.cancelTransaction();
  assert.equal(store.getSnapshot().document.expressionSource, 'y');
});

test('snapshots незмінні; зовнішні посилання не змінюють документ, команди чи session', () => {
  const { document, weight } = fixture();
  const source = { ...withPrimary(document, { source: '' }), entities: document.entities.map(entity => ({ ...entity })), viewport: { ...document.viewport } };
  const store = createDocumentStore(source);
  const initial = store.getSnapshot();
  const expected = structuredClone(initial);
  source.entities[0].value = 777;
  source.viewport.xMin = -999;
  assert.deepEqual(initial, expected);

  store.select(weight.id);
  store.setNumericDraft(weight.id, '-');
  const editing = store.getSnapshot();
  const editingExpected = structuredClone(editing);
  store.dispatch(setValue(weight.id, 3));
  store.dispatch({ type: 'reorder', ids: [...document.entities].reverse().map(entity => entity.id) });
  store.undo();
  store.redo();
  assert.deepEqual(initial, expected);
  assert.deepEqual(editing, editingExpected);
  assert.equal(Reflect.set(initial.document.entities[0], 'value', 100), false);
  assert.equal(Reflect.set(initial.document.viewport, 'xMin', 0), false);
  assert.equal(Reflect.set(editing.session.numericDraft!, 'text', '42'), false);
  assert.equal(Reflect.set(editing.versions, 'mathRevision', 100), false);
  assert.equal(Reflect.set(editing.history, 'undoDepth', 100), false);
  assert.equal(Reflect.set(initial.document.entities, '0', source.entities[0]), false);

  const added = { ...createNumericEntity({ kind: 'parameter', label: 'a', value: 4 }) };
  store.dispatch({ type: 'add', entity: added });
  added.value = 999;
  assert.equal(selectEntity(store.getSnapshot(), added.id)?.value, 4);
  const viewport = { xMin: -2, xMax: 2, yMin: -3, yMax: 3 };
  store.dispatch({ type: 'set-viewport', viewport });
  viewport.xMin = -999;
  assert.equal(store.getSnapshot().document.viewport.xMin, -2);
});

test('відхилені команди атомарні, включно з помилкою після першого елемента', () => {
  const { store, weight, bias, input } = fixture();
  store.dispatch(setValue(weight.id, 5));
  store.undo();
  store.select(weight.id);
  store.setNumericDraft(weight.id, '1e-');
  let notifications = 0;
  store.subscribe(() => { notifications += 1; });
  const before = store.getSnapshot();
  const missing = createNumericEntity({ kind: 'parameter', label: 'missing', value: 0 }).id;
  const invalid: DocumentCommand[] = [
    { type: 'set-values', values: [{ id: weight.id, value: 100 }, { id: bias.id, value: NaN }] },
    { type: 'set-values', values: [{ id: weight.id, value: 100 }, { id: missing, value: 3 }] },
    { type: 'set-values', values: [{ id: weight.id, value: 100 }, { id: weight.id, value: 9 }] },
    { type: 'add', entity: { ...weight, label: 'duplicate' } },
    { type: 'delete', id: missing },
    { type: 'rename', id: missing, label: 'x' },
    { type: 'reorder', ids: [weight.id, weight.id, input.id] },
    { type: 'reorder', ids: [weight.id, bias.id, missing] },
    { type: 'set-viewport', viewport: { xMin: 2, xMax: 1, yMin: -1, yMax: 1 } },
    { type: 'set-viewport', viewport: { xMin: -1, xMax: Infinity, yMin: -1, yMax: 1 } },
  ];
  for (const command of invalid) {
    assert.throws(() => store.dispatch(command));
    assert.equal(store.getSnapshot(), before);
  }
  assert.equal(notifications, 0);
  assert.equal(selectCanRedo(before), true);
});

test('ID незалежні від назв і порядку та точно відновлюються після delete/undo/redo', () => {
  const { store, weight, bias, input } = fixture();
  const sameName = createNumericEntity({ kind: 'parameter', label: 'w', value: 2 });
  assert.notEqual(sameName.id, weight.id);
  store.dispatch({ type: 'add', entity: sameName });
  store.dispatch({ type: 'rename', id: weight.id, label: 'нова назва' });
  store.dispatch(setValue(weight.id, 7));
  const order = [input.id, sameName.id, bias.id, weight.id];
  store.dispatch({ type: 'reorder', ids: order });
  store.dispatch({ type: 'delete', id: weight.id });
  assert.deepEqual(store.getSnapshot().document.entities.map(entity => entity.id), order.slice(0, -1));
  store.undo();
  assert.deepEqual(store.getSnapshot().document.entities.map(entity => entity.id), order);
  assert.deepEqual(selectEntity(store.getSnapshot(), weight.id), { ...weight, label: 'нова назва', value: 7 });
  store.redo();
  assert.equal(selectEntity(store.getSnapshot(), weight.id), undefined);
  store.undo();
  store.undo(); // reorder
  assert.deepEqual(store.getSnapshot().document.entities.map(entity => entity.id), [weight.id, bias.id, input.id, sameName.id]);
  store.undo(); // value
  store.undo(); // label
  store.undo(); // add
  store.redo();
  assert.deepEqual(selectEntity(store.getSnapshot(), sameName.id), sameName);
});

test('команди без змін зберігають snapshot, redo, ревізії й підписки', () => {
  const { store, weight, document } = fixture();
  store.dispatch(setValue(weight.id, 9));
  store.undo();
  const before = store.getSnapshot();
  let notifications = 0;
  store.subscribe(() => { notifications += 1; });
  for (const command of [
    setValue(weight.id, 2), { type: 'set-values', values: [] },
    { type: 'rename', id: weight.id, label: 'w' },
    { type: 'set-visible', id: weight.id, visible: true },
    { type: 'reorder', ids: document.entities.map(entity => entity.id) },
    { type: 'set-viewport', viewport: { ...document.viewport } },
  ] satisfies DocumentCommand[]) assert.equal(store.dispatch(command), false);
  assert.equal(store.getSnapshot(), before);
  assert.equal(notifications, 0);
  assert.equal(selectCanRedo(before), true);
});

test('drag публікує проміжні значення, commit створює одну undo-дію', () => {
  const { store, weight } = fixture();
  store.beginTransaction();
  for (const value of [3, 4, 8]) {
    store.updateTransaction(setValue(weight.id, value));
    assert.equal(selectEntity(store.getSnapshot(), weight.id)?.value, value);
    assert.equal(store.getSnapshot().history.undoDepth, 0);
  }
  assert.equal(selectCanUndo(store.getSnapshot()), false);
  assert.deepEqual(revisions(store), [0, 3, 0, 0]);
  assert.equal(store.commitTransaction(), true);
  assert.equal(store.getSnapshot().history.undoDepth, 1);
  assert.deepEqual(revisions(store), [0, 3, 0, 0]);
  assert.equal(store.undo(), true);
  assert.equal(selectEntity(store.getSnapshot(), weight.id)?.value, 2);
  assert.deepEqual(revisions(store), [0, 4, 0, 0]);
  assert.equal(store.undo(), false);
  assert.equal(store.redo(), true);
  assert.equal(selectEntity(store.getSnapshot(), weight.id)?.value, 8);
  assert.deepEqual(revisions(store), [0, 5, 0, 0]);
});

test('cancel відновлює дані, selection і чернетку, зберігає redo та підвищує версії', () => {
  const { store, weight, input } = fixture();
  store.dispatch(setValue(weight.id, 99));
  store.undo();
  store.select(weight.id);
  store.setNumericDraft(weight.id, '-');
  const before = store.getSnapshot();
  store.beginTransaction();
  store.updateTransaction({ type: 'delete', id: weight.id });
  store.updateTransaction(setValue(input.id, 8));
  store.updateTransaction({ type: 'set-viewport', viewport: { xMin: -1, xMax: 1, yMin: -2, yMax: 2 } });
  store.select(input.id);
  assert.equal(selectNumericDraft(store.getSnapshot()), null);
  store.cancelTransaction();
  assert.equal(store.getSnapshot().document, before.document);
  assert.equal(store.getSnapshot().session, before.session);
  assert.deepEqual(store.getSnapshot().history, before.history);
  assert.deepEqual(revisions(store), [0, 4, 2, 2]);
  store.redo();
  assert.equal(selectEntity(store.getSnapshot(), weight.id)?.value, 99);
  assert.equal(selectNumericDraft(store.getSnapshot()), null);
});

test('порожні й взаємно скасовані транзакції не додають history та не обрізають redo', () => {
  const { store, weight } = fixture();
  store.dispatch(setValue(weight.id, 5));
  store.undo();
  const before = store.getSnapshot();
  store.beginTransaction();
  assert.equal(store.commitTransaction(), false);
  assert.deepEqual(store.getSnapshot().history, before.history);
  assert.deepEqual(revisions(store), [0, 2, 0, 0]);
  store.beginTransaction();
  store.updateTransaction(setValue(weight.id, 3));
  store.updateTransaction(setValue(weight.id, 2));
  assert.equal(store.commitTransaction(), false);
  assert.deepEqual(store.getSnapshot().history, before.history);
  assert.deepEqual(revisions(store), [0, 4, 0, 0]);
  store.beginTransaction();
  const temporary = createNumericEntity({ kind: 'input', label: 'y', value: 4 });
  store.updateTransaction({ type: 'add', entity: temporary });
  store.updateTransaction({ type: 'delete', id: temporary.id });
  assert.equal(store.commitTransaction(), false);
  assert.deepEqual(store.getSnapshot().history, before.history);
  store.redo();
  assert.equal(selectEntity(store.getSnapshot(), weight.id)?.value, 5);
});

test('нова завершена команда або транзакція після undo відкидає redo', () => {
  for (const grouped of [false, true]) {
    const { store, weight } = fixture();
    store.dispatch(setValue(weight.id, 10));
    store.undo();
    if (grouped) {
      store.beginTransaction();
      store.updateTransaction(setValue(weight.id, 20));
      assert.equal(store.getSnapshot().history.redoDepth, 1);
      store.commitTransaction();
    } else store.dispatch(setValue(weight.id, 20));
    assert.equal(selectCanRedo(store.getSnapshot()), false);
    assert.equal(store.redo(), false);
    store.undo();
    assert.equal(selectEntity(store.getSnapshot(), weight.id)?.value, 2);
    store.redo();
    assert.equal(selectEntity(store.getSnapshot(), weight.id)?.value, 20);
  }
});

test('помилка всередині drag не псує його; неоднозначні операції history заборонені', () => {
  const { store, weight, bias } = fixture();
  assert.throws(() => store.updateTransaction(setValue(weight.id, 8)));
  assert.throws(() => store.commitTransaction());
  assert.throws(() => store.cancelTransaction());
  store.beginTransaction();
  store.updateTransaction(setValue(weight.id, 3));
  const before = store.getSnapshot();
  for (const operation of [
    () => store.beginTransaction(), () => store.undo(), () => store.redo(),
    () => store.dispatch(setValue(weight.id, 8)), () => store.commitNumericDraft(),
    () => store.updateTransaction({ type: 'set-values', values: [{ id: weight.id, value: 4 }, { id: bias.id, value: Infinity }] }),
  ]) {
    assert.throws(operation);
    assert.equal(store.getSnapshot(), before);
  }
  store.updateTransaction(setValue(weight.id, 6));
  store.commitTransaction();
  store.undo();
  assert.equal(selectEntity(store.getSnapshot(), weight.id)?.value, 2);
});

test('невалідні/незавершені числові чернетки ізольовані; підтвердження й cancel визначені', () => {
  const { store, weight } = fixture();
  const before = store.getSnapshot();
  for (const text of ['', ' ', '-', '+', '1.', '1e', '1e-', 'NaN', 'Infinity', '1e309', '0x10', '1,2']) {
    store.setNumericDraft(weight.id, text);
    assert.deepEqual(selectNumericDraft(store.getSnapshot()), { entityId: weight.id, text });
    const editing = store.getSnapshot();
    assert.equal(store.commitNumericDraft(), false);
    assert.equal(store.getSnapshot(), editing);
    assert.equal(selectDocument(editing), before.document);
    assert.equal(selectVersions(editing), before.versions);
    assert.equal(editing.history.undoDepth, 0);
  }
  store.setNumericDraft(weight.id, ' -2.5e+1 ');
  assert.equal(store.commitNumericDraft(), true);
  assert.equal(selectEntity(store.getSnapshot(), weight.id)?.value, -25);
  assert.equal(selectNumericDraft(store.getSnapshot()), null);
  assert.deepEqual(revisions(store), [0, 1, 0, 0]);
  store.setNumericDraft(weight.id, '500');
  assert.equal(store.cancelNumericDraft(), true);
  assert.equal(store.cancelNumericDraft(), false);
  assert.equal(selectEntity(store.getSnapshot(), weight.id)?.value, -25);
  store.setNumericDraft(weight.id, '-25.0');
  assert.equal(store.commitNumericDraft(), true);
  assert.equal(store.getSnapshot().history.undoDepth, 1);
  assert.deepEqual(revisions(store), [0, 1, 0, 0]);
  store.undo();
  assert.equal(selectEntity(store.getSnapshot(), weight.id)?.value, 2);
  store.setNumericDraft(weight.id, '.5');
  store.commitNumericDraft();
  assert.equal(selectEntity(store.getSnapshot(), weight.id)?.value, 0.5);
  assert.equal(selectCanRedo(store.getSnapshot()), false);
});

test('selection, видимість, підписи, reorder та чернетка не інвалідують математичні версії', () => {
  const { store, weight, bias, input } = fixture();
  const versions = selectVersions(store.getSnapshot());
  store.select(weight.id);
  store.setNumericDraft(weight.id, '-');
  store.dispatch({ type: 'rename', id: weight.id, label: 'вага' });
  store.dispatch({ type: 'set-visible', id: weight.id, visible: false });
  store.dispatch({ type: 'reorder', ids: [input.id, bias.id, weight.id] });
  assert.equal(selectVersions(store.getSnapshot()), versions);
  assert.equal(selectSelectedEntity(store.getSnapshot())?.id, weight.id);
  assert.equal(selectNumericDraft(store.getSnapshot())?.text, '-');
  store.undo();
  store.redo();
  assert.equal(selectVersions(store.getSnapshot()), versions);
  assert.equal(selectSelectedEntity(store.getSnapshot())?.id, weight.id);
  assert.equal(selectNumericDraft(store.getSnapshot()), null);
});

test('документ змінює лише належні ревізії; undo/redo не оживляє старі метадані Worker', () => {
  const { store, weight, bias, input } = fixture();
  const oldRequest: ComputationMetadata = { ...selectVersions(store.getSnapshot()), requestId: 'request-1' };
  store.dispatch({ type: 'set-values', values: [{ id: weight.id, value: 5 }, { id: bias.id, value: 6 }] });
  assert.deepEqual(revisions(store), [0, 1, 0, 0]);
  store.setNumericDraft(input.id, '4');
  store.commitNumericDraft();
  assert.deepEqual(revisions(store), [0, 1, 1, 0]);
  store.dispatch({ type: 'set-viewport', viewport: { xMin: -5, xMax: 5, yMin: -7, yMax: 7 } });
  assert.deepEqual(revisions(store), [0, 1, 1, 1]);
  store.undo();
  assert.deepEqual(revisions(store), [0, 1, 1, 2]);
  store.undo();
  assert.deepEqual(revisions(store), [0, 1, 2, 2]);
  store.undo();
  assert.deepEqual(revisions(store), [0, 2, 2, 2]);
  assert.notEqual(selectVersions(store.getSnapshot()).mathRevision, oldRequest.mathRevision);
  store.redo(); store.redo(); store.redo();
  assert.deepEqual(revisions(store), [0, 3, 3, 3]);
  store.dispatch({ type: 'set-values', values: [{ id: weight.id, value: 8 }, { id: input.id, value: 9 }] });
  assert.deepEqual(revisions(store), [0, 4, 4, 3]);
  store.undo();
  assert.deepEqual(revisions(store), [0, 5, 5, 3]);
});

test('видалення очищає selection/цільову чернетку; undo відновлює ID без відновлення фокусу', () => {
  const { store, weight, bias } = fixture();
  store.select(weight.id);
  store.setNumericDraft(weight.id, '-');
  store.dispatch(setValue(bias.id, 4));
  assert.equal(selectNumericDraft(store.getSnapshot())?.text, '-');
  store.dispatch({ type: 'delete', id: weight.id });
  assert.equal(selectSelectedEntity(store.getSnapshot()), undefined);
  assert.equal(selectNumericDraft(store.getSnapshot()), null);
  store.undo();
  assert.deepEqual(selectEntity(store.getSnapshot(), weight.id), weight);
  assert.equal(store.getSnapshot().session.selectedEntityId, null);
  store.setNumericDraft(weight.id, '200');
  store.dispatch(setValue(weight.id, 3));
  assert.equal(selectNumericDraft(store.getSnapshot()), null);
  store.setNumericDraft(weight.id, '-');
  store.undo();
  assert.equal(selectNumericDraft(store.getSnapshot()), null);
  store.setNumericDraft(weight.id, '-');
  store.redo();
  assert.equal(selectNumericDraft(store.getSnapshot()), null);
});

test('заміна документа атомарна, створює новий epoch і початкову history, завершує drag', () => {
  const { store, weight, document } = fixture();
  store.dispatch(setValue(weight.id, 5));
  store.undo();
  store.select(weight.id);
  store.setNumericDraft(weight.id, '-');
  store.beginTransaction();
  store.updateTransaction(setValue(weight.id, 7));
  const before = store.getSnapshot();
  for (const invalid of [
    { ...document, entities: [weight, weight] },
    { ...document, entities: [{ ...weight, value: NaN }] },
    { ...document, viewport: { xMin: 1, xMax: -1, yMin: -2, yMax: 2 } },
  ] satisfies LabDocument[]) {
    assert.throws(() => store.replaceDocument(invalid));
    assert.equal(store.getSnapshot(), before);
  }
  const replacement = { ...document, entities: [{ ...weight, value: 42 }] };
  const events: StoreSnapshot[] = [];
  store.subscribe(snapshot => events.push(snapshot));
  store.replaceDocument(replacement);
  assert.equal(events.length, 1);
  assert.deepEqual(revisions(store), [1, 0, 0, 0]);
  assert.deepEqual(store.getSnapshot().history, { undoDepth: 0, redoDepth: 0, transactionActive: false });
  assert.deepEqual(store.getSnapshot().session, { selectedEntityId: null, selectedNetworkId: null, selectedItemId: 'editor-expression', numericDraft: null });
  assert.equal(store.undo(), false);
  assert.equal(store.redo(), false);
  replacement.entities[0].value = -999;
  assert.equal(selectEntity(store.getSnapshot(), weight.id)?.value, 42);
  store.dispatch(setValue(weight.id, 43));
  store.undo();
  assert.equal(selectEntity(store.getSnapshot(), weight.id)?.value, 42);
  store.replaceDocument(store.getSnapshot().document); // Навіть ті самі дані — нова межа документа.
  assert.deepEqual(revisions(store), [2, 0, 0, 0]);
});

test('підписки бачать цілісний commit; відписка і заборона reentrant-змін зберігають порядок', t => {
  const { store, weight, bias } = fixture();
  const listenerErrors: unknown[][] = [];
  t.mock.method(console, 'error', (...args: unknown[]) => { listenerErrors.push(args); });
  store.select(weight.id);
  store.setNumericDraft(weight.id, '-');
  const events: StoreSnapshot[] = [];
  let laterCalls = 0;
  let stopLater = () => {};
  const stop = store.subscribe(snapshot => {
    events.push(snapshot);
    assert.equal(store.getSnapshot(), snapshot);
    assert.equal(selectEntity(snapshot, weight.id), undefined);
    assert.equal(snapshot.session.selectedEntityId, null);
    assert.equal(selectNumericDraft(snapshot), null);
    assert.deepEqual(snapshot.versions, { documentEpoch: 0, mathRevision: 1, inputRevision: 0, viewportRevision: 0 });
    assert.equal(snapshot.history.undoDepth, 1);
    assert.throws(() => store.dispatch(setValue(bias.id, 8)), /слухача/);
    stopLater();
  });
  stopLater = store.subscribe(() => { laterCalls += 1; });
  store.dispatch({ type: 'delete', id: weight.id });
  assert.equal(events.length, 1);
  assert.equal(laterCalls, 0);
  stop(); stop(); stopLater();
  store.undo();
  store.replaceDocument(createEmptyDocument());
  assert.equal(events.length, 1);
  assert.equal(laterCalls, 0);
  assert.deepEqual(listenerErrors, []);
});

test('відмова слухача не блокує інших; однакові callbacks мають незалежний cleanup', t => {
  const { store, weight } = fixture();
  const errors: unknown[][] = [];
  t.mock.method(console, 'error', (...args: unknown[]) => { errors.push(args); });
  store.subscribe(() => { throw new Error('помилка споживача'); });
  let calls = 0;
  const listener = () => { calls += 1; };
  const stopFirst = store.subscribe(listener);
  const stopSecond = store.subscribe(listener);
  assert.equal(store.dispatch(setValue(weight.id, 3)), true);
  assert.equal(calls, 2);
  stopFirst();
  store.dispatch(setValue(weight.id, 4));
  assert.equal(calls, 3);
  stopSecond();
  store.dispatch(setValue(weight.id, 5));
  assert.equal(calls, 3);
  assert.equal(errors.length, 3);
  assert.equal(selectEntity(store.getSnapshot(), weight.id)?.value, 5);
});
