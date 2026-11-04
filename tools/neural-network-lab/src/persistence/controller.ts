import type { DocumentStore, StoreSnapshot } from '../state/store.ts';
import { createResourceLeases } from '../resources/store.ts';
import type { PreparedWork } from './schema.ts';
import { createPersistenceClient } from './client.ts';
import type { PersistenceClient } from './client.ts';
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
export function createFileController(store:DocumentStore,client:PersistenceClient=createPersistenceClient(),download:(file:Blob,name:string)=>void|Promise<void>=browserDownload){
 if(!savepoints.has(store))savepoints.set(store,stamp(capture(store.getSnapshot())));
 let candidate:PreparedWork|undefined,generation=0,disposed=false,exportSequence=0;
 const leases=createResourceLeases(),listeners=new Set<()=>void>();
 let state:FileState=Object.freeze({phase:'idle',dirty:savepoints.get(store)!==stamp(capture(store.getSnapshot())),exporting:false,message:''});
 const dirty=()=>savepoints.get(store)!==stamp(capture(store.getSnapshot()));
 function publish(patch:Partial<FileState>){if(disposed)return;state=Object.freeze({...state,...patch,dirty:dirty()});for(const listener of [...listeners])listener();}
 const off=store.subscribe(()=>{leases.retain(store.getSnapshot().resources);publish({});});
 function cancel(){if(disposed)return;generation++;client.cancel();candidate=undefined;publish({phase:'idle',message:'Імпорт скасовано.',candidateTitle:undefined});}
 function commit(){
  if(disposed||!candidate)return false;
  // Capture all validated fields before publication. Store validates the whole
  // candidate again and publishes document/workspace/selection/assets once.
  const next=candidate;store.replaceWork(next);candidate=undefined;generation++;savepoints.set(store,stamp(capture(store.getSnapshot())));publish({phase:'idle',candidateTitle:undefined,message:'Демонстрацію відкрито.'});return true;
 }
 async function open(file:Blob|undefined){
  if(disposed||!file)return;const current=++generation;candidate=undefined;publish({phase:'validating',candidateTitle:undefined,message:'Перевіряємо файл. Чинна робота залишається доступною.'});
  try{const next=await client.prepare(file);if(disposed||generation!==current)return;candidate=next;
   if(dirty())publish({phase:'confirming',candidateTitle:next.work.title,message:'Поточна робота має незбережені зміни.'});else commit();
  }catch(error){if(disposed||generation!==current)return;candidate=undefined;publish({phase:'error',message:(error as Error).message});}
 }
 async function exportCurrent(){
  if(disposed)return false;const captured=capture(store.getSnapshot()),current=++exportSequence;
  // Export from dirty-dialog is deliberately independent of acceptance. A
  // download never commits the pending import or grants replacement consent.
  publish({exporting:true,message:state.phase==='confirming'?'Експортуємо поточну роботу; після цього оберіть заміну або скасування.':'Експортуємо демонстрацію…'});
  try{const file=await client.export(captured);if(disposed||current!==exportSequence)return false;
   const name=captured.work.title.replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_').slice(0,160)+'.nnlab.json';await download(file,name);
   if(disposed||current!==exportSequence)return false;savepoints.set(store,stamp(captured));
   publish({exporting:false,message:state.phase==='confirming'?'Поточну роботу експортовано. Оберіть «Замінити» або «Скасувати».':'Демонстрацію експортовано.'});return true;
  }catch(error){if(!disposed&&current===exportSequence)publish({exporting:false,message:(error as Error).message});return false;}
 }
 return {getSnapshot:()=>state,subscribe(listener:()=>void){listeners.add(listener);return ()=>listeners.delete(listener);},open,cancel,replace:commit,exportCurrent,
  resourceUrl(id:string){const asset=store.getSnapshot().resources.find(r=>r.id===id);if(!asset)throw Error('Ресурс відсутній.');return leases.acquire(asset);},resourceLeaseCount:leases.size,
  dispose(){if(disposed)return;disposed=true;generation++;exportSequence++;candidate=undefined;off();client.dispose();leases.dispose();listeners.clear();},
 };
}
export type FileController=ReturnType<typeof createFileController>;
