import type { DocumentStore, StoreSnapshot } from '../state/store.ts';
import { createResourceLeases } from '../resources/store.ts';
import type { PreparedWork } from './schema.ts';
import { createPersistenceClient } from './client.ts';
import type { PersistenceClient } from './client.ts';
import { holdWorkPlayback } from '../interaction/boundary.ts';
import { copyWork } from './work.ts';
import type { WorkMetadata } from './work.ts';
export type FileState=Readonly<{phase:'idle'|'validating'|'confirming'|'error';dirty:boolean;exporting:boolean;message:string;candidateTitle?:string}>;
const capture=(s:StoreSnapshot):PreparedWork=>({document:s.document,workspace:s.workspace,selection:s.session,work:s.work,resources:s.resources});
// Primitive savepoint stamps preserve object identity without retaining old
// document/resource bytes after replacement or controller remount.
const identities=new WeakMap<object,number>();let nextIdentity=0;
const stamp=(work:PreparedWork)=>[work.document,work.workspace,work.work,work.resources,work.selection].map(value=>{let id=identities.get(value);if(id===undefined){id=++nextIdentity;identities.set(value,id);}return id;}).join(':');
const savepoints=new WeakMap<DocumentStore,string>();
export function browserDownload(file:Blob,name:string):void{
 const url=URL.createObjectURL(file),link=document.createElement('a');link.href=url;link.download=name;link.hidden=true;document.body.append(link);
 try{link.click();}finally{link.remove();setTimeout(()=>URL.revokeObjectURL(url),0);}
}
export function createFileController(store:DocumentStore,importClient?:PersistenceClient,download:(file:Blob,name:string)=>void|Promise<void>=browserDownload,
 exportClient:PersistenceClient=importClient??createPersistenceClient()){
 const client=importClient??createPersistenceClient();
 if(!savepoints.has(store))savepoints.set(store,stamp(capture(store.getSnapshot())));
 let candidate:{work:PreparedWork;epoch:number}|undefined,generation=0,disposed=false,exportSequence=0;
 let releaseHold:(()=>void)|undefined;
 const leases=createResourceLeases(),listeners=new Set<()=>void>();
 let state:FileState=Object.freeze({phase:'idle',dirty:savepoints.get(store)!==stamp(capture(store.getSnapshot())),exporting:false,message:''});
 const dirty=()=>savepoints.get(store)!==stamp(capture(store.getSnapshot()));
 function publish(patch:Partial<FileState>){if(disposed)return;state=Object.freeze({...state,...patch,dirty:dirty()});for(const listener of [...listeners])listener();}
 const off=store.subscribe(()=>{leases.retain(store.getSnapshot().resources);publish({});});
 function release(){releaseHold?.();releaseHold=undefined;}
 function cancel(){if(disposed)return;generation++;client.cancel();candidate=undefined;release();publish({phase:'idle',message:'Імпорт скасовано.',candidateTitle:undefined});}
 function commit(){
  if(disposed||!candidate)return false;
  // Capture all validated fields before publication. Store validates the whole
  // candidate again and publishes document/workspace/selection/assets once.
  const next=candidate;candidate=undefined;generation++;
  if(store.getSnapshot().versions.documentEpoch!==next.epoch){release();publish({phase:'error',candidateTitle:undefined,message:'Чинну роботу вже замінено; повторіть відкриття.'});return false;}
  try{store.replaceWork(next.work);}
  catch(error){release();publish({phase:'error',candidateTitle:undefined,message:(error as Error).message});return false;}
  release();
  savepoints.set(store,stamp(capture(store.getSnapshot())));publish({phase:'idle',candidateTitle:undefined,message:'Демонстрацію відкрито.'});return true;
 }
 async function open(file:Blob|undefined,title?:string,expectedDocumentId?:string){
  if(disposed||!file)return;
  const current=++generation,epoch=store.getSnapshot().versions.documentEpoch;
  release();releaseHold=holdWorkPlayback(store);
  candidate=undefined;publish({phase:'validating',candidateTitle:undefined,message:'Перевіряємо файл. Чинна робота залишається доступною.'});
  try{const prepared=await client.prepare(file);if(disposed||generation!==current)return;
   if(store.getSnapshot().versions.documentEpoch!==epoch)throw Error('Чинну роботу вже замінено; повторіть відкриття.');
   if(expectedDocumentId!==undefined&&prepared.work.documentId!==expectedDocumentId)throw Error('Файл належить іншій роботі бібліотеки.');
   const next=title===undefined?prepared:{...prepared,work:copyWork({...prepared.work,title})};
   candidate={work:next,epoch};
   if(dirty())publish({phase:'confirming',candidateTitle:next.work.title,message:'Поточна робота має незбережені зміни.'});else commit();
  }catch(error){if(disposed||generation!==current)return;candidate=undefined;release();publish({phase:'error',message:(error as Error).message});}
 }
 async function saveToLibrary(persist:(file:Blob,metadata:WorkMetadata)=>Promise<void>,libraryClient:PersistenceClient){
  if(disposed)throw Error('Файлову сесію закрито.');
  const snapshot=store.getSnapshot();
  if(snapshot.history.transactionActive)throw Error('Завершіть жест перед збереженням.');
  const captured=capture(snapshot),file=await libraryClient.export(captured);
  if(disposed)throw Error('Файлову сесію закрито.');
  await persist(file,captured.work);
  if(!disposed&&store.getSnapshot().versions.documentEpoch===snapshot.versions.documentEpoch){
   savepoints.set(store,stamp(captured));publish({});
  }
 }
 async function exportCurrent(){
  if(disposed)return false;const snapshot=store.getSnapshot(),captured=capture(snapshot),current=++exportSequence;
  // Export from dirty-dialog is deliberately independent of acceptance. A
  // download never commits the pending import or grants replacement consent.
  publish({exporting:true,message:state.phase==='confirming'?'Експортуємо поточну роботу; після цього оберіть заміну або скасування.':'Експортуємо демонстрацію…'});
  try{const file=await exportClient.export(captured);if(disposed||current!==exportSequence)return false;
   const name=captured.work.title.replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_').slice(0,160)+'.nnlab.json';await download(file,name);
   if(disposed||current!==exportSequence)return false;
   if(store.getSnapshot().versions.documentEpoch===snapshot.versions.documentEpoch)savepoints.set(store,stamp(captured));
   publish({exporting:false,message:state.phase==='confirming'?'Поточну роботу експортовано. Оберіть «Замінити» або «Скасувати».':'Демонстрацію експортовано.'});return true;
  }catch(error){if(!disposed&&current===exportSequence)publish({exporting:false,message:(error as Error).message});return false;}
 }
 return {getSnapshot:()=>state,subscribe(listener:()=>void){listeners.add(listener);return ()=>listeners.delete(listener);},open,cancel,replace:commit,exportCurrent,saveToLibrary,
  resourceUrl(id:string){const asset=store.getSnapshot().resources.find(r=>r.id===id);if(!asset)throw Error('Ресурс відсутній.');return leases.acquire(asset);},resourceLeaseCount:leases.size,
   dispose(){if(disposed)return;disposed=true;generation++;exportSequence++;candidate=undefined;release();off();client.dispose();
    if(exportClient!==client)exportClient.dispose();leases.dispose();listeners.clear();},
 };
}
export type FileController=ReturnType<typeof createFileController>;
