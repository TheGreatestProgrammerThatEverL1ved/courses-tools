import { mathItems } from './items.ts';
import type { EntityId } from './document.ts';
import type { StoreSnapshot } from './store.ts';

export const selectDocument = (snapshot: StoreSnapshot) => snapshot.document;
export const selectVersions = (snapshot: StoreSnapshot) => snapshot.versions;
export const selectEntity = (snapshot: StoreSnapshot, id: EntityId) =>
  snapshot.document.entities.find(entity => entity.id === id);
export const selectSelectedEntity = (snapshot: StoreSnapshot) => snapshot.session.selectedEntityId === null
  ? undefined : selectEntity(snapshot, snapshot.session.selectedEntityId);
export const selectNumericDraft = (snapshot: StoreSnapshot) => snapshot.session.numericDraft;
export const selectCanUndo = (snapshot: StoreSnapshot) =>
  !snapshot.history.transactionActive && snapshot.history.undoDepth > 0;
export const selectCanRedo = (snapshot: StoreSnapshot) =>
  !snapshot.history.transactionActive && snapshot.history.redoDepth > 0;

export const selectMathItem=(snapshot:StoreSnapshot)=>mathItems(snapshot.document).find(i=>i.id===snapshot.session.selectedItemId);
