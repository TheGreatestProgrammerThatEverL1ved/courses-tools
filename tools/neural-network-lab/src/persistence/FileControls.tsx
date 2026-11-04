import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { DocumentStore } from '../state/store.ts';
import { createFileController } from './controller.ts';
import type { FileController, FileState } from './controller.ts';
import { HeaderMenu } from '../ui/HeaderMenu.tsx';
import { Inspector } from '../ui/Inspector.tsx';
const idle:FileState={phase:'idle',dirty:false,exporting:false,message:''};
export function FileControls({store}:{store:DocumentStore}){
 const snapshot=useSyncExternalStore(store.subscribe,store.getSnapshot),controller=useRef<FileController|null>(null);
 const [state,setState]=useState(idle),[draft,setDraft]=useState<string|null>(null),[error,setError]=useState('');
 const input=useRef<HTMLInputElement>(null),opener=useRef<HTMLButtonElement>(null),root=useRef<HTMLElement>(null);
 useEffect(()=>{const current=createFileController(store);controller.current=current;setState(current.getSnapshot());const off=current.subscribe(()=>setState(current.getSnapshot()));
  return ()=>{off();current.dispose();if(controller.current===current)controller.current=null;};},[store]);
 useEffect(()=>{setDraft(null);setError('');},[snapshot.versions.documentEpoch]);
 function title(){if(draft===null)return;try{store.setWorkTitle(draft);setDraft(null);setError('');}catch(e){setError((e as Error).message);}}
 return <div className="file-controls" aria-label="Файл демонстрації">
  <HeaderMenu label="Файл демонстрації" triggerRef={root} icon={<>▤<span className="dirty-indicator" aria-hidden="true">{state.dirty?"•":""}</span></>}>
  <label>Назва роботи<input aria-label="Назва роботи" maxLength={200} value={draft??snapshot.work.title} onChange={e=>setDraft(e.target.value)} onBlur={title} onKeyDown={e=>{if(e.key==='Enter')title();if(e.key==='Escape'&&draft!==null){e.stopPropagation();setDraft(null);setError('');}}} /></label>
  <button type="button" disabled={state.exporting||state.phase==='validating'} onClick={()=>{void controller.current?.exportCurrent();}}>Експортувати демонстрацію</button>
  <button type="button" ref={opener} onClick={()=>input.current?.click()}>Імпортувати демонстрацію</button>
  <input type="file" ref={input} accept=".nnlab.json,application/json" aria-label="Файл .nnlab.json" hidden onChange={e=>{const file=e.target.files?.[0];e.target.value='';void controller.current?.open(file);}} />
  <span className="file-dirty" data-file-dirty={state.dirty}>{state.dirty?'Незбережені зміни':'Без нових змін'}</span>
  </HeaderMenu>
  <div className="file-status-row">
    <p role={state.phase==='error'||error?'alert':'status'}>{error||state.message}</p>
    {state.phase==='validating'&&<button type="button" onClick={()=>controller.current?.cancel()}>Скасувати перевірку</button>}
  </div>
  {state.phase==='confirming'&&opener.current&&<Inspector title="Замінити незбережену роботу?" returnFocus={opener.current} fallbackFocus={root} onClose={()=>controller.current?.cancel()}>
   <p>Відкривається «{state.candidateTitle}». Чинна робота ще не замінена. Експорт поточного файла не підтверджує заміну.</p>
   <p role="status">{state.message}</p>
   <button type="button" disabled={state.exporting} onClick={()=>{void controller.current?.exportCurrent();}}>Експортувати поточну</button>
   <button type="button" disabled={state.exporting} onClick={()=>controller.current?.replace()}>Замінити</button>
   <button type="button" onClick={()=>controller.current?.cancel()}>Скасувати</button>
  </Inspector>}
 </div>;
}
