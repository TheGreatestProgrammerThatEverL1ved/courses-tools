import { applyCommand } from './commands.ts';
import type { DocumentCommand } from './commands.ts';
import { compareDocuments, copyDocument, createEmptyDocument, requireEntity } from './document.ts';
import type { EntityId, LabDocument } from './document.ts';
import { emptyHistory, recordChange, stepHistory } from './history.ts';
import type { History } from './history.ts';
import type { DocumentVersions } from '../workers/protocol.ts';
import { copyWorkspaceLayout, defaultWorkspaceLayout } from './workspace.ts';
import type { WorkspaceLayout } from './workspace.ts';

export type NumericDraft = Readonly<{ entityId: EntityId; text: string }>;
export type EditorSession = Readonly<{
  selectedEntityId: EntityId | null;
  numericDraft: NumericDraft | null;
}>;
export type StoreSnapshot = Readonly<{
  document: LabDocument;
  versions: DocumentVersions;
  session: EditorSession;
  workspace: WorkspaceLayout;
  history: Readonly<{ undoDepth: number; redoDepth: number; transactionActive: boolean }>;
}>;

type Transaction = Readonly<{ document: LabDocument; session: EditorSession }>;
type Listener = (snapshot: StoreSnapshot) => void;
const emptySession = (): EditorSession => Object.freeze({ selectedEntityId: null, numericDraft: null });

function increment(value: number): number {
  if (!Number.isSafeInteger(value + 1)) throw new Error('Вичерпано лічильник версій.');
  return value + 1;
}

function advanceVersions(versions: DocumentVersions, before: LabDocument, after: LabDocument): DocumentVersions {
  const delta = compareDocuments(before, after);
  if (!delta.math && !delta.input && !delta.viewport) return versions;
  return Object.freeze({
    documentEpoch: versions.documentEpoch,
    mathRevision: delta.math ? increment(versions.mathRevision) : versions.mathRevision,
    inputRevision: delta.input ? increment(versions.inputRevision) : versions.inputRevision,
    viewportRevision: delta.viewport ? increment(versions.viewportRevision) : versions.viewportRevision,
  });
}

function reconcileSession(session: EditorSession, before: LabDocument, after: LabDocument): EditorSession {
  const selectedEntityId = after.entities.some(entity => entity.id === session.selectedEntityId)
    ? session.selectedEntityId : null;
  let numericDraft = session.numericDraft;
  if (numericDraft) {
    const old = before.entities.find(entity => entity.id === numericDraft!.entityId);
    const next = after.entities.find(entity => entity.id === numericDraft!.entityId);
    if (!next || !old || !Object.is(old.value, next.value)) numericDraft = null;
  }
  return Object.freeze({ selectedEntityId, numericDraft });
}

// Приймає завершений десятковий literal, включно з експонентою; не формулу.
// Порожній текст, '-', '1.', '1e-' лишаються чернетками, а не 0/NaN.
function parseNumericDraft(text: string): number | null {
  const source = text.trim();
  if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(source)) return null;
  const value = Number(source);
  return Number.isFinite(value) ? value : null;
}

export function createDocumentStore(initialDocument: LabDocument = createEmptyDocument()) {
  let history = emptyHistory();
  let transaction: Transaction | null = null;
  let notifying = false;
  const listeners = new Set<Listener>();
  let snapshot: StoreSnapshot = Object.freeze({
    document: copyDocument(initialDocument),
    versions: Object.freeze({ documentEpoch: 0, mathRevision: 0, inputRevision: 0, viewportRevision: 0 }),
    session: emptySession(),
    workspace: defaultWorkspaceLayout,
    history: Object.freeze({ undoDepth: 0, redoDepth: 0, transactionActive: false }),
  });

  function assertWritable() {
    if (notifying) throw new Error('Зміни зі слухача заборонені; заплануйте їх після повідомлення.');
  }

  function assertNoTransaction() {
    assertWritable();
    if (transaction) throw new Error('Спершу завершіть або скасуйте транзакцію.');
  }

  function publish(
    document: LabDocument, session: EditorSession, nextHistory: History,
    nextTransaction: Transaction | null,
    versions = advanceVersions(snapshot.versions, snapshot.document, document),
    workspace = snapshot.workspace,
  ) {
    const next = Object.freeze({
      document, versions, session, workspace,
      history: Object.freeze({
        undoDepth: nextHistory.past.length, redoDepth: nextHistory.future.length,
        transactionActive: nextTransaction !== null,
      }),
    });
    // Документ, версії, session та history стають видимими одним кроком.
    history = nextHistory;
    transaction = nextTransaction;
    snapshot = next;
    notifying = true;
    try {
      for (const listener of [...listeners]) {
        if (!listeners.has(listener)) continue;
        try { listener(snapshot); }
        // Помилка споживача не перетворює успішну команду на нібито відхилену
        // й не заважає решті підписок отримати вже опублікований стан.
        catch (error) { console.error('Помилка слухача document store:', error); }
      }
    } finally { notifying = false; }
  }

  function execute(command: DocumentCommand, grouped: boolean): boolean {
    assertWritable();
    if (grouped !== (transaction !== null)) throw new Error('Невідповідний режим команди/транзакції.');
    const document = applyCommand(snapshot.document, command);
    if (!compareDocuments(snapshot.document, document).changed) return false;
    publish(document, reconcileSession(snapshot.session, snapshot.document, document),
      grouped ? history : recordChange(history, snapshot.document), transaction);
    return true;
  }

  function navigate(direction: 'undo' | 'redo'): boolean {
    assertNoTransaction();
    const step = stepHistory(history, snapshot.document, direction);
    if (!step) return false;
    // Числові та стильові команди мають спільну history; MathLive володіє undo формули.
    const document = step.document.expressionSource === snapshot.document.expressionSource
      ? step.document
      : copyDocument({ ...step.document, expressionSource: snapshot.document.expressionSource });
    const session = reconcileSession(snapshot.session, snapshot.document, document);
    publish(document, Object.freeze({ ...session, numericDraft: null }), step.history, null);
    return true;
  }

  return {
    getSnapshot: (): StoreSnapshot => snapshot,
    // Read-only guard for lifecycle cleanup invoked reentrantly by observers.
    // It grants no permission to write from a subscription.
    isNotifying: () => notifying,
    setExpressionSource(source: string): boolean {
      assertWritable();
      if (typeof source !== 'string') throw new Error('Source виразу має бути текстом.');
      if (source === snapshot.document.expressionSource) return false;
      const document = copyDocument({ ...snapshot.document, expressionSource: source });
      publish(document, snapshot.session, history, transaction);
      return true;
    },
    // Налаштування UI не займають document history й не переривають чернетку/транзакцію.
    setWorkspaceLayout(layout: WorkspaceLayout): boolean {
      assertWritable();
      const candidate = copyWorkspaceLayout(layout);
      if (candidate.networkRatio === snapshot.workspace.networkRatio
        && candidate.columns.every((value, index) => value === snapshot.workspace.columns[index])) return false;
      publish(snapshot.document, snapshot.session, history, transaction, snapshot.versions, candidate);
      return true;
    },
    subscribe(listener: Listener): () => void {
      // Окремий запис навіть для двох підписок з однаковим callback.
      const subscription: Listener = value => listener(value);
      listeners.add(subscription);
      return () => { listeners.delete(subscription); };
    },
    dispatch: (command: DocumentCommand): boolean => execute(command, false),
    updateTransaction: (command: DocumentCommand): boolean => execute(command, true),
    beginTransaction(): void {
      assertNoTransaction();
      publish(snapshot.document, snapshot.session, history,
        { document: snapshot.document, session: snapshot.session });
    },
    commitTransaction(): boolean {
      assertWritable();
      if (!transaction) throw new Error('Немає активної транзакції.');
      const before = transaction.document.expressionSource === snapshot.document.expressionSource
        ? transaction.document
        : copyDocument({ ...transaction.document, expressionSource: snapshot.document.expressionSource });
      const changed = compareDocuments(before, snapshot.document).changed;
      publish(snapshot.document, snapshot.session,
        changed ? recordChange(history, before) : history, null);
      return changed;
    },
    cancelTransaction(): void {
      assertWritable();
      if (!transaction) throw new Error('Немає активної транзакції.');
      // Cancel відновлює також selection/чернетку початку жесту, але не старі версії.
      const document = transaction.document.expressionSource === snapshot.document.expressionSource
        ? transaction.document
        : copyDocument({ ...transaction.document, expressionSource: snapshot.document.expressionSource });
      publish(document, transaction.session, history, null);
    },
    undo: (): boolean => navigate('undo'),
    redo: (): boolean => navigate('redo'),
    replaceDocument(document: LabDocument): void {
      assertWritable();
      const candidate = copyDocument(document);
      const versions = Object.freeze({
        documentEpoch: increment(snapshot.versions.documentEpoch),
        mathRevision: 0, inputRevision: 0, viewportRevision: 0,
      });
      // Успішна заміна завершує також відкритий жест. Валідація вище — до commit.
      publish(candidate, emptySession(), emptyHistory(), null, versions);
    },
    select(id: EntityId | null): boolean {
      assertWritable();
      if (id !== null) requireEntity(snapshot.document, id);
      if (snapshot.session.selectedEntityId === id) return false;
      publish(snapshot.document, Object.freeze({ ...snapshot.session, selectedEntityId: id }), history, transaction);
      return true;
    },
    setNumericDraft(entityId: EntityId, text: string): boolean {
      assertWritable();
      requireEntity(snapshot.document, entityId);
      if (typeof text !== 'string') throw new Error('Чернетка має бути текстом.');
      const draft = snapshot.session.numericDraft;
      if (draft?.entityId === entityId && draft.text === text) return false;
      publish(snapshot.document, Object.freeze({
        ...snapshot.session, numericDraft: Object.freeze({ entityId, text }),
      }), history, transaction);
      return true;
    },
    commitNumericDraft(): boolean {
      assertNoTransaction();
      const draft = snapshot.session.numericDraft;
      if (!draft) return false;
      const value = parseNumericDraft(draft.text);
      if (value === null) return false;
      const candidate = applyCommand(snapshot.document, {
        type: 'set-values', values: [{ id: draft.entityId, value }],
      });
      const changed = compareDocuments(snapshot.document, candidate).changed;
      publish(changed ? candidate : snapshot.document,
        Object.freeze({ ...snapshot.session, numericDraft: null }),
        changed ? recordChange(history, snapshot.document) : history, null);
      return true;
    },
    cancelNumericDraft(): boolean {
      assertWritable();
      if (!snapshot.session.numericDraft) return false;
      publish(snapshot.document, Object.freeze({ ...snapshot.session, numericDraft: null }), history, transaction);
      return true;
    },
  };
}

export type DocumentStore = ReturnType<typeof createDocumentStore>;
