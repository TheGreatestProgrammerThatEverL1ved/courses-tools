import { createUuid } from '../ids.ts';
import type { LabDocument } from '../state/document.ts';
import type { EditorSession } from '../state/store.ts';
import { hasNetworkEntity } from '../network/model.ts';
export interface WorkMetadata {readonly documentId:string;readonly title:string}
export function copyWork(work:WorkMetadata):WorkMetadata{
  if(!work||typeof work.documentId!=='string'||!work.documentId.length||work.documentId.length>128||typeof work.title!=='string'||!work.title.trim()||work.title.length>200)throw Error('Робота потребує ID та назви до 200 символів.');
  return Object.freeze({documentId:work.documentId,title:work.title});
}
export const newWork=():WorkMetadata=>copyWork({documentId:createUuid(),title:'Без назви'});
export function copySelection(document:LabDocument,session:EditorSession):EditorSession{
  const {selectedEntityId,selectedNetworkId,selectedItemId,numericDraft}=session;
  if(selectedEntityId!==null&&!document.entities.some(e=>e.id===selectedEntityId)||selectedNetworkId!==null&&(!document.network||!hasNetworkEntity(document.network,selectedNetworkId))||selectedItemId!==null&&!document.items.some(i=>i.id===selectedItemId))throw Error('Обраний об’єкт відсутній у роботі.');
  if(numericDraft!==null&&(!numericDraft||typeof numericDraft.text!=='string'||numericDraft.text.length>20_000||!document.entities.some(e=>e.id===numericDraft.entityId)))throw Error('Некоректна числова чернетка.');
  return Object.freeze({selectedEntityId,selectedNetworkId,selectedItemId,numericDraft:numericDraft?Object.freeze({...numericDraft}):null});
}
