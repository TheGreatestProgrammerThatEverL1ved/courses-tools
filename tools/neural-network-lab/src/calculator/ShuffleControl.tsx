import {planeViewport} from '../plot/coordinates/transform.ts';
import {useEffect,useRef,useState} from 'react';
import {createShuffleCommand} from './shuffle-command.ts';
import type {DocumentStore} from '../state/store.ts';
import type {PlotViewport} from '../plot/sampling/contract.ts';
export function ShuffleControl({store,rowId,viewport,disabled}:{store:DocumentStore;rowId:string;viewport?:PlotViewport;disabled:boolean}){
 const [state,setState]=useState({busy:false,message:''}),command=useRef<ReturnType<typeof createShuffleCommand>|undefined>(undefined);
 useEffect(()=>{const c=createShuffleCommand(store,(busy,message)=>setState({busy,message}),{},()=>{const board=document.querySelector('.plot-board');if(!board)return;const rect=board.getBoundingClientRect();return planeViewport({...store.getSnapshot().document.viewport,width:Math.floor(rect.width),height:Math.floor(rect.height)});});command.current=c;return()=>{c.dispose();command.current=undefined;};},[store]);
 const viewportKey=JSON.stringify(viewport);
 useEffect(()=>{command.current?.revalidate(viewport);},[viewportKey]);
 return <div className="shuffle-control"><button type="button" disabled={disabled||state.busy} onClick={()=>{void command.current?.run(rowId,viewport);}}>Перемішати списки</button>{state.busy&&<button type="button" onClick={()=>command.current?.cancel()}>Скасувати перемішування</button>}<output aria-live="polite">{state.busy?'Перемішування…':state.message}</output></div>;
}
