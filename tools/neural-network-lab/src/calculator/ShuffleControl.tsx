import {useEffect,useRef,useState} from 'react';
import {createShuffleCommand} from './shuffle-command.ts';
import type {ReadShuffleContext} from './shuffle-command.ts';
import type {DocumentStore} from '../state/store.ts';
import type {PlotViewport} from '../plot/sampling/contract.ts';
export function ShuffleControl({store,rowId,viewport,disabled,readContext,kind='shuffle'}:{store:DocumentStore;rowId:string;viewport?:PlotViewport;disabled:boolean;readContext:ReadShuffleContext;kind?:'shuffle'|'random'}){
 const [state,setState]=useState({busy:false,message:''}),command=useRef<ReturnType<typeof createShuffleCommand>|undefined>(undefined);
 useEffect(()=>{const c=createShuffleCommand(store,(busy,message)=>setState({busy,message}),{},undefined,readContext,kind);command.current=c;return()=>{c.dispose();command.current=undefined;};},[store,readContext,kind]);
 const viewportKey=JSON.stringify(viewport);
 useEffect(()=>{command.current?.revalidate(viewport);},[viewportKey]);
 return <div className="shuffle-control"><button type="button" disabled={disabled||state.busy} onClick={()=>{void command.current?.run(rowId);}}>{kind==='random'?'Створити вибірку':'Перемішати списки'}</button>{state.busy&&<button type="button" onClick={()=>command.current?.cancel()}>{kind==='random'?'Скасувати вибірку':'Скасувати перемішування'}</button>}<output aria-live="polite">{state.busy?kind==='random'?'Створення вибірки…':'Перемішування…':state.message}</output></div>;
}
