import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { DocumentStore } from '../state/store.ts';
import { createFileController } from './controller.ts';
import type { FileController, FileState } from './controller.ts';
import { HeaderMenu } from '../ui/HeaderMenu.tsx';
import { Icon } from '../ui/Icon.tsx';
import { isPanelFocusTarget } from '../ui/panels/panel-focus.ts';
import { Inspector } from '../ui/Inspector.tsx';
import { canFocus, focusAndReveal } from '../ui/focus/focus.ts';
import { Library } from './Library.tsx';
import { createPersistenceClient } from './client.ts';
import type { PersistenceClient } from './client.ts';
import { copyPreparedWork } from './copy-work.ts';
const idle:FileState={phase:'idle',dirty:false,exporting:false,message:''};
export function FileControls({store}:{store:DocumentStore}){
 const snapshot=useSyncExternalStore(store.subscribe,store.getSnapshot),controller=useRef<FileController|null>(null);
 const libraryClient=useRef<PersistenceClient|null>(null);
 const [state,setState]=useState(idle),[draft,setDraft]=useState<string|null>(null),[error,setError]=useState('');
 const input=useRef<HTMLInputElement>(null),root=useRef<HTMLElement>(null);
 const importOpener=useRef<HTMLElement|null>(null),cancelValidation=useRef<HTMLButtonElement>(null);
 useEffect(()=>{const current=createFileController(store),library=createPersistenceClient();
  controller.current=current;libraryClient.current=library;setState(current.getSnapshot());
  const off=current.subscribe(()=>{
   const next=current.getSnapshot();
   if(next.phase!=='validating'&&cancelValidation.current===document.activeElement){
    const opener=importOpener.current;
    focusAndReveal(canFocus(opener)?opener:root.current);
   }
   setState(next);
  });
  return ()=>{off();current.dispose();library.dispose();if(controller.current===current)controller.current=null;if(libraryClient.current===library)libraryClient.current=null;};},[store]);
 useEffect(()=>{setDraft(null);setError('');},[snapshot.versions.documentEpoch]);
 function title(){if(draft===null)return;try{store.setWorkTitle(draft);setDraft(null);setError('');}catch(e){setError((e as Error).message);}}
 return <div className="file-controls" aria-label="Файл демонстрації">
   <HeaderMenu label="Файл демонстрації" triggerRef={root} icon={<><Icon name="file" />{state.dirty&&<span className="dirty-indicator" aria-hidden="true" />}</>}>
   <label>Назва роботи<input aria-label="Назва роботи" maxLength={200} value={draft??snapshot.work.title} onChange={e=>setDraft(e.target.value)} onBlur={event=>{if(!isPanelFocusTarget(event.relatedTarget))title();}} onKeyDown={e=>{if(e.key==='Enter')title();if(e.key==='Escape'&&draft!==null){e.stopPropagation();setDraft(null);setError('');}}} /></label>
   <button type="button" className="button-primary" disabled={state.exporting||state.phase==='validating'} onClick={()=>{void controller.current?.exportCurrent();}}>Експортувати демонстрацію</button>
   <button type="button" onClick={()=>input.current?.click()}>Імпортувати демонстрацію</button>
   <input type="file" ref={input} accept=".nnlab.json,application/json" aria-label="Файл .nnlab.json" hidden onChange={e=>{
    const file=e.target.files?.[0];e.target.value='';
    if(file){
     // Validation and the optional confirmation outlive the disclosure.
     // Return to its visible trigger, never to a button inside a closed menu.
     const trigger=root.current,menu=trigger?.closest('details');
     if(menu?.open){menu.open=false;trigger?.focus();}
     importOpener.current=trigger;
    }
    void controller.current?.open(file);
   }} />
  <span className="file-dirty" data-file-dirty={state.dirty}>{state.dirty?'Незбережені зміни':'Без нових змін'}</span>
  </HeaderMenu>
  <Library documentId={snapshot.work.documentId} title={snapshot.work.title}
    saveCurrent={async persist=>{
     if(!controller.current||!libraryClient.current)throw Error('Файлова сесія ще недоступна.');
     await controller.current.saveToLibrary(persist,libraryClient.current);
    }}
    openFile={async(file,title,trigger,expectedDocumentId)=>{
     if(!controller.current)throw Error('Файлова сесія ще недоступна.');
     importOpener.current=trigger;await controller.current.open(file,title,expectedDocumentId);
    }}
    validateFile={async (file,expectedDocumentId)=>{
     if(!libraryClient.current)throw Error('Файлова сесія ще недоступна.');
     if((await libraryClient.current.prepare(file)).work.documentId!==expectedDocumentId)throw Error('Файл належить іншій роботі бібліотеки.');
    }}
    copyFile={async(file,title,expectedDocumentId)=>{
     const client=libraryClient.current;if(!client)throw Error('Файлова сесія ще недоступна.');
     const source=await client.prepare(file);
     if(source.work.documentId!==expectedDocumentId)throw Error('Файл належить іншій роботі бібліотеки.');
     const candidate=copyPreparedWork(source,title);
     return {file:await client.export(candidate),documentId:candidate.work.documentId};
    }}
  />
  <div className="file-status-row">
    <p role={state.phase==='error'||error?'alert':'status'}>{error||state.message}</p>
     {state.phase==='validating'&&<button type="button" ref={cancelValidation} onClick={()=>controller.current?.cancel()}>Скасувати перевірку</button>}
  </div>
   {state.phase==='confirming'&&importOpener.current&&<Inspector title="Замінити незбережену роботу?" returnFocus={importOpener.current} fallbackFocus={root} onClose={()=>controller.current?.cancel()}>
   <p>Відкривається «{state.candidateTitle}». Чинна робота ще не замінена. Експорт поточного файла не підтверджує заміну.</p>
   <p role="status">{state.message}</p>
    <div className="dialog-actions">
      <button type="button" disabled={state.exporting} onClick={()=>{void controller.current?.exportCurrent();}}>Експортувати поточну</button>
      <button type="button" className="button-danger" disabled={state.exporting} onClick={()=>controller.current?.replace()}>Замінити</button>
      <button type="button" onClick={()=>controller.current?.cancel()}>Скасувати</button>
    </div>
  </Inspector>}
 </div>;
}
