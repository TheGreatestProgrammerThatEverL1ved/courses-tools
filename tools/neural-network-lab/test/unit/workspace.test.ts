import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDocumentStore, createNumericEntity, defaultWorkspaceLayout } from '../../src/state/index.ts';
import type { WorkspaceLayout } from '../../src/state/index.ts';
import { projectLayout, resizeLayout } from '../../src/ui/panels/layout.ts';

const custom: WorkspaceLayout = { columns: [0.25, 0.45, 0.3], networkRatio: 0.65 };

test('resize зберігає дані, чернетку, selection, ревізії й redo; undo/redo не повертають старий макет', () => {
  const store = createDocumentStore();
  const entity = createNumericEntity({ kind: 'parameter', label: 'w', value: 2 });
  store.dispatch({ type: 'add', entity });
  store.dispatch({ type: 'set-values', values: [{ id: entity.id, value: 7 }] });
  store.undo();
  store.select(entity.id);
  store.setNumericDraft(entity.id, '1e-');
  const before = store.getSnapshot();
  let notifications = 0;
  const unsubscribe = store.subscribe(snapshot => {
    notifications += 1;
    assert.equal(snapshot, store.getSnapshot());
  });
  assert.equal(store.setWorkspaceLayout(custom), true);
  const after = store.getSnapshot();
  assert.equal(after.document, before.document);
  assert.equal(after.session, before.session);
  assert.equal(after.versions, before.versions);
  assert.deepEqual(after.history, before.history);
  assert.equal(notifications, 1);
  assert.equal(store.setWorkspaceLayout(custom), false);
  assert.equal(store.getSnapshot(), after);
  assert.equal(notifications, 1);
  unsubscribe();
  store.redo();
  assert.equal(store.getSnapshot().document.entities[0].value, 7);
  assert.equal(store.getSnapshot().workspace, after.workspace);
  store.undo();
  assert.equal(store.getSnapshot().document.entities[0].value, 2);
  assert.equal(store.getSnapshot().workspace, after.workspace);
});

test('workspace незалежний від математичної транзакції й заміни документа', () => {
  const store = createDocumentStore();
  const initial = store.getSnapshot().document;
  store.beginTransaction();
  store.updateTransaction({ type: 'add', entity: createNumericEntity({ kind: 'input', label: 'x', value: 3 }) });
  store.setWorkspaceLayout(custom);
  assert.equal(store.getSnapshot().history.transactionActive, true);
  store.cancelTransaction();
  assert.equal(store.getSnapshot().document, initial);
  assert.deepEqual(store.getSnapshot().workspace, custom);
  store.replaceDocument(initial);
  assert.deepEqual(store.getSnapshot().workspace, custom);
});

test('workspace копіюється й заморожується; невалідний макет атомарно відхиляється', () => {
  const store = createDocumentStore();
  const columns: [number, number, number] = [0.25, 0.45, 0.3];
  store.setWorkspaceLayout({ columns, networkRatio: 0.5 });
  columns[0] = 0.9;
  const before = store.getSnapshot();
  assert.equal(before.workspace.columns[0], 0.25);
  assert.equal(Reflect.set(before.workspace.columns, '0', 0.8), false);
  assert.equal(Reflect.set(before.workspace, 'networkRatio', 0.8), false);
  const invalidLayouts: WorkspaceLayout[] = [
    { columns: [0.2, 0.3, 0.4], networkRatio: 0.5 },
    { columns: [0, 0.5, 0.5], networkRatio: 0.5 },
    { columns: [NaN, 0.5, 0.5], networkRatio: 0.5 },
    { columns: [0.2, 0.5, 0.3], networkRatio: Infinity },
    { columns: [0.2, 0.5, 0.3], networkRatio: 0 },
    { columns: [0.2, 0.5, 0.3], networkRatio: 1 },
  ];
  for (const invalid of invalidLayouts) {
    assert.throws(() => store.setWorkspaceLayout(invalid));
    assert.equal(store.getSnapshot(), before);
  }
});

test('проєкція з мінімумами не стирає бажані пропорції; resize змінює лише сусідні панелі', () => {
  const extent = { width: 1024, height: 612 };
  const original = structuredClone(defaultWorkspaceLayout);
  assert.deepEqual(projectLayout(original, extent).columns, [220, 500, 280]);
  const changed = resizeLayout(original, extent, 'functions', 100);
  assert.deepEqual(projectLayout(changed, extent).columns, [320, 400, 280]);
  const limited = resizeLayout(changed, extent, 'graphs', 1000);
  assert.deepEqual(projectLayout(limited, extent).columns, [320, 440, 240]);
  assert.equal(projectLayout(resizeLayout(original, extent, 'network', -1000), extent).network, 160);
  assert.ok(Math.abs(projectLayout(resizeLayout(original, extent, 'network', 1000), extent).network - 440) < 1e-9);
  assert.deepEqual(projectLayout({ columns: [0.1, 0.7, 0.2], networkRatio: 0.9 }, extent).columns, [200, 560, 240]);
  assert.deepEqual(projectLayout(original, { width: 784, height: 332 }).columns, [200, 320, 240]);
  assert.deepEqual(original, defaultWorkspaceLayout);
  assert.deepEqual(projectLayout(original, extent).columns, [220, 500, 280]);
});


test('compact workspace: clamped separator does not drift at a rounded minimum',()=>{
 const layout:WorkspaceLayout={columns:[.21999999999999997,.24060150375939848,.5393984962406014],networkRatio:.58};
 assert.strictEqual(resizeLayout(layout,{width:1354,height:790},'graphs',-10),layout);
});
