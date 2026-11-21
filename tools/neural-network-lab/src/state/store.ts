import { assertPlacedPixelBudget,copyAssets } from '../resources/store.ts';
import type { ResourceAsset } from '../resources/store.ts';
import { isVerifiedUpload } from '../resources/bytes.ts';
import { copyWork, copySelection, newWork } from '../persistence/work.ts';
import type { WorkMetadata } from '../persistence/work.ts';
import { hasNetworkEntity } from '../network/model.ts';
import { mathItems, requireItem, requireMathItem, preserveItemSources } from './items.ts';
import type { ItemId } from './items.ts';
import { applyCommand } from './commands.ts';
import type { DocumentCommand } from './commands.ts';
import { compareDocuments, copyDocument, createEmptyDocument, requireEntity } from './document.ts';
import type { EntityId, LabDocument, LabDocumentInput } from './document.ts';
import { boundResourceHistory, emptyHistory, protectAuthoredSource, recordChange, stepHistory } from './history.ts';
import type { History } from './history.ts';
import type { DocumentVersions } from '../workers/protocol.ts';
import { copyWorkspaceLayout, defaultWorkspaceLayout } from './workspace.ts';
import type { WorkspaceLayout } from './workspace.ts';
import { parameters } from '../network/model.ts';
import { tableEntityIds } from '../calculator/tables/model.ts';
import { pauseWorkPlayback } from '../interaction/boundary.ts';

export type NumericDraft = Readonly<{ entityId: EntityId; text: string }>;
export type EditorSession = Readonly<{
  selectedEntityId: EntityId | null;
  selectedNetworkId: string | null;
  selectedItemId: ItemId | null;
  numericDraft: NumericDraft | null;
}>;
export type StoreSnapshot = Readonly<{
  document: LabDocument;
  work: WorkMetadata;
  resources: readonly ResourceAsset[];
  versions: DocumentVersions;
  session: EditorSession;
  workspace: WorkspaceLayout;
  history: Readonly<{ undoDepth: number; redoDepth: number; transactionActive: boolean }>;
}>;

type Transaction = Readonly<{ document: LabDocument; session: EditorSession; sourceIds: readonly ItemId[]; token:object }>;
type Listener = (snapshot: StoreSnapshot) => void;
const emptySession = (document: LabDocument): EditorSession => Object.freeze({ selectedEntityId: null, selectedNetworkId:null, selectedItemId:document.items[0]?.id??null,numericDraft: null });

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
  return Object.freeze({ selectedEntityId, selectedNetworkId:after.network&&session.selectedNetworkId&&hasNetworkEntity(after.network,session.selectedNetworkId)?session.selectedNetworkId:null, numericDraft,selectedItemId:after.items.some(i=>i.id===session.selectedItemId)?session.selectedItemId:after.items[0]?.id??null });
}

// Приймає завершений десятковий literal, включно з експонентою; не формулу.
// Порожній текст, '-', '1.', '1e-' лишаються чернетками, а не 0/NaN.
function parseNumericDraft(text: string): number | null {
  const source = text.trim();
  if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(source)) return null;
  const value = Number(source);
  return Number.isFinite(value) ? value : null;
}

export function createDocumentStore(initialDocument: LabDocumentInput = createEmptyDocument()) {
  let history = emptyHistory();
  let playbackRecord:{group:object;history:History}|undefined;
  let transaction: Transaction | null = null;
  let notifying = false;
  const listeners = new Set<Listener>();
  const initial=copyDocument(initialDocument);
  assertResources(initial,[]);
  let snapshot: StoreSnapshot = Object.freeze({
    document: initial, work:newWork(),resources:Object.freeze([]),
    versions: Object.freeze({ documentEpoch: 0, mathRevision: 0, inputRevision: 0, viewportRevision: 0 }),
    session: emptySession(initial),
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
    work = snapshot.work, resources = snapshot.resources,
  ) {
    const next = Object.freeze({
      document, versions, session, workspace, work, resources,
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

  function containsImageCommand(command:DocumentCommand):boolean{
    return command.type==='put-image'||command.type==='remove-image'||command.type==='batch'&&command.commands.some(containsImageCommand);
  }
  function execute(command: DocumentCommand, grouped: boolean, playbackGroup?:object): boolean {
    assertWritable();
    if (grouped !== (transaction !== null)) throw new Error('Невідповідний режим команди/транзакції.');
    const imageCommand=containsImageCommand(command);
    if(grouped&&imageCommand)throw Error('Завершіть жест перед зміною зображення.');
    // Resource changes are indivisible with placement. In particular, failed
    // additions must neither publish bytes nor create an undo entry.
    if(command.type==='batch'&&imageCommand)throw Error('Зображення потребує окремої атомарної команди.');
    const document = applyCommand(snapshot.document, command);
    let resources=snapshot.resources;
    if(imageCommand){
      if(command.type==='put-image'&&command.asset){
        if(command.asset.id!==command.image.resourceId)throw Error('ID ресурсу не відповідає зображенню.');
        const old=resources.find(asset=>asset.id===command.asset!.id);
        if(old&&old!==command.asset)throw Error('Ресурс із цим ID вже існує.');
        if(!old){
          if(!isVerifiedUpload(command.asset))throw Error('Нові байти зображення мають спочатку пройти перевірку.');
          resources=Object.freeze([...resources,...copyAssets([command.asset])]);
        }
      }
      const oldRefs=new Set(snapshot.document.images?.map(image=>image.resourceId));
      const refs=new Set(document.images?.map(image=>image.resourceId));
      resources=Object.freeze(resources.filter(asset=>refs.has(asset.id)||!oldRefs.has(asset.id)));
    }
    assertResources(document,resources);
    if (!compareDocuments(snapshot.document, document).changed) return false;
    const afterById=new Map(mathItems(document).map(item=>[item.id,item.source]));
    const changedSources=mathItems(snapshot.document).filter(old=>afterById.has(old.id)&&afterById.get(old.id)!==old.source).map(i=>i.id);
    const nextHistory=grouped?history:recordChange(history,snapshot.document,snapshot.resources,changedSources,
      playbackGroup!==undefined&&playbackRecord?.group===playbackGroup&&playbackRecord.history===history);
    const bounded=imageCommand?boundResourceHistory(nextHistory,resources):nextHistory;
    playbackRecord=playbackGroup?{group:playbackGroup,history:bounded}:undefined;
    publish(document, reconcileSession(snapshot.session, snapshot.document, document),
      bounded, transaction,undefined,snapshot.workspace,snapshot.work,resources);
    return true;
  }

  function navigate(direction: 'undo' | 'redo'): boolean {
    assertNoTransaction();
    pauseWorkPlayback(store);
    playbackRecord=undefined;
    const step = stepHistory(history, snapshot.document,snapshot.resources,direction);
    if (!step) return false;
    const items=preserveItemSources(step.document.items,snapshot.document.items,step.restoreSources);
    const document=items===step.document.items?step.document:copyDocument({...step.document,items});
    const session = reconcileSession(snapshot.session, snapshot.document, document);
    publish(document, Object.freeze({ ...session, numericDraft: null }), step.history, null,undefined,snapshot.workspace,snapshot.work,step.resources);
    return true;
  }

  function setItemSource(id:ItemId,source:string):boolean {
      assertWritable();const old=requireMathItem(snapshot.document,id);if(old.source===source)return false;
      playbackRecord=undefined;
      if(transaction?.sourceIds.includes(id)){const prior=transaction,items=preserveItemSources(prior.document.items,snapshot.document.items,prior.sourceIds);publish(items===prior.document.items?prior.document:copyDocument({...prior.document,items}),prior.session,history,null);}
      if(typeof source!=='string')throw Error('Source виразу має бути текстом.');
      const document=applyCommand(snapshot.document,{type:'update-item',id,patch:{source}});
      if(!compareDocuments(snapshot.document,document).changed)return false;
       publish(document,snapshot.session,protectAuthoredSource(history,id),transaction);return true;
    }

  function replaceWork(input:{document:LabDocumentInput;workspace:WorkspaceLayout;work:WorkMetadata;resources:readonly ResourceAsset[];selection?:EditorSession}):void {
    assertWritable();
    const document=copyDocument(input.document),workspace=copyWorkspaceLayout(input.workspace),work=copyWork(input.work),resources=copyAssets(input.resources);
    assertResources(document,resources);
    const session=input.selection?copySelection(document,input.selection):emptySession(document);
    const versions=Object.freeze({documentEpoch:increment(snapshot.versions.documentEpoch),mathRevision:0,inputRevision:0,viewportRevision:0});
    pauseWorkPlayback(store);
    playbackRecord=undefined;
    publish(document,session,emptyHistory(),null,versions,workspace,work,resources);
  }

  const store = {
    getSnapshot: (): StoreSnapshot => snapshot,
    // History-only changes do not necessarily advance any Worker revision.
    getHistoryIdentity: ():object => history,
    // Read-only guard for lifecycle cleanup invoked reentrantly by observers.
    // It grants no permission to write from a subscription.
    isNotifying: () => notifying,
    getTransactionToken:()=>transaction?.token??null,
    setItemSource,
    setExpressionSource(source:string):boolean {
      const id=mathItems(snapshot.document)[0]?.id;if(!id)throw Error('Математичний рядок відсутній.');
      return setItemSource(id,source);
    },
    selectItem(id:ItemId|null):boolean {
      assertWritable();if(id!==null)requireItem(snapshot.document,id);
      const item=snapshot.document.items.find(i=>i.id===id),binding=item?.kind==='math'?item.binding:undefined;
      const networkId=binding&&snapshot.document.network?.id===binding.networkId&&hasNetworkEntity(snapshot.document.network,binding.parameterId??binding.neuronId??'')?(binding.parameterId??binding.neuronId!):binding?null:snapshot.session.selectedNetworkId;
      if(id===snapshot.session.selectedItemId&&networkId===snapshot.session.selectedNetworkId)return false;
      publish(snapshot.document,Object.freeze({...snapshot.session,selectedItemId:id,selectedNetworkId:networkId}),history,transaction);return true;
    },
    selectNetwork(id:string|null):boolean {
      assertWritable();if(id!==null&&(!snapshot.document.network||!hasNetworkEntity(snapshot.document.network,id)))throw Error('Об’єкт мережі відсутній.');
      if(id===snapshot.session.selectedNetworkId)return false;
      const owner=snapshot.document.network?.layers.flatMap(l=>l.neurons).find(n=>n.id===id||n.bias.id===id||n.weights.some(w=>w.id===id))?.id??id;
      const item=snapshot.document.items.find(i=>i.kind==='math'&&i.binding?.networkId===snapshot.document.network?.id&&i.binding?.parameterId===id)??snapshot.document.items.find(i=>i.kind==='math'&&!!i.binding&&i.binding.networkId===snapshot.document.network?.id&&!i.binding.parameterId&&i.binding.neuronId===owner);
      publish(snapshot.document,Object.freeze({...snapshot.session,selectedNetworkId:id,...(item?{selectedItemId:item.id}:{})}),history,transaction);return true;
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
    dispatchPlayback: (commands:readonly Extract<DocumentCommand,{type:'set-item-value'}>[],group:object):boolean =>
      execute({type:'set-item-values',updates:commands},false,group),
    updateTransaction: (command: DocumentCommand): boolean => execute(command, true),
    beginTransaction(sourceIds:readonly ItemId[]=[]): void {
      assertNoTransaction();
      playbackRecord=undefined;
      publish(snapshot.document, snapshot.session, history,
        { document: snapshot.document, session: snapshot.session,sourceIds:[...sourceIds],token:Object.freeze({}) });
    },
    commitTransaction(): boolean {
      assertWritable();
      if (!transaction) throw new Error('Немає активної транзакції.');
      const items=preserveItemSources(transaction.document.items,snapshot.document.items,transaction.sourceIds);
      const before=items===transaction.document.items?transaction.document:copyDocument({...transaction.document,items});
      const changed = compareDocuments(before, snapshot.document).changed;
      publish(snapshot.document, snapshot.session,
        changed ? recordChange(history, before,snapshot.resources,transaction.sourceIds) : history, null);
      return changed;
    },
    cancelTransaction(): void {
      assertWritable();
      if (!transaction) throw new Error('Немає активної транзакції.');
      // Cancel відновлює також selection/чернетку початку жесту, але не старі версії.
      const items=preserveItemSources(transaction.document.items,snapshot.document.items,transaction.sourceIds);
      const document=items===transaction.document.items?transaction.document:copyDocument({...transaction.document,items});
      publish(document, transaction.session, history, null);
    },
    undo: (): boolean => navigate('undo'),
    redo: (): boolean => navigate('redo'),
    replaceDocument(document: LabDocumentInput): void {
      replaceWork({document,workspace:snapshot.workspace,work:newWork(),resources:[]});
    },
    replaceWork,
    setWorkTitle(title:string):boolean {
      assertWritable();const work=copyWork({...snapshot.work,title});if(work.title===snapshot.work.title)return false;
      publish(snapshot.document,snapshot.session,history,transaction,snapshot.versions,snapshot.workspace,work);return true;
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
         changed ? recordChange(history, snapshot.document,snapshot.resources) : history, null);
      return true;
    },
    cancelNumericDraft(): boolean {
      assertWritable();
      if (!snapshot.session.numericDraft) return false;
      publish(snapshot.document, Object.freeze({ ...snapshot.session, numericDraft: null }), history, transaction);
      return true;
    },
  };
  return store;
}

function assertResources(document:LabDocument,resources:readonly ResourceAsset[]):void{
  if(!resources.length&&!document.images?.length&&!document.interaction?.actions.length)return;
  // Validate the whole budget without changing the identities to which URL
  // leases and history snapshots are tied.
  copyAssets(resources);
  assertPlacedPixelBudget(document.images,resources);
  const ids=new Set<string>([...document.entities.map(e=>e.id),...document.items.flatMap(i=>i.kind==='table'?tableEntityIds(i):[i.id]),
    ...(document.network?[document.network.id,...parameters(document.network).map(p=>p.id),
      ...document.network.layers.flatMap(l=>[l.id,...l.neurons.map(n=>n.id)])]:[])]);
  const assets=new Set<string>();
  for(const resource of resources){if(ids.has(resource.id))throw Error('ID ресурсу вже використано.');assets.add(resource.id);}
  resources.forEach(resource=>ids.add(resource.id));
  for(const image of document.images??[]){
    if(!assets.has(image.resourceId))throw Error('Ресурс зображення відсутній.');
    if(ids.has(image.id))throw Error('ID зображення вже використано.');
    ids.add(image.id);
  }
  for(const action of document.interaction?.actions??[]){
    if(ids.has(action.id))throw Error('ID дії вже використано.');
    ids.add(action.id);
  }
}

export type DocumentStore = ReturnType<typeof createDocumentStore>;
