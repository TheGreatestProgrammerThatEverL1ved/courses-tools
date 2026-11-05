import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import type {Network} from '../../network/model.ts';
import {createDiagramScheduler} from '../../workers/diagram-scheduler.ts';
import type {DiagramRequest,DiagramResult} from '../../workers/diagram-scheduler.ts';
const colors=()=>{const style=getComputedStyle(document.documentElement);return {color:style.color,background:style.backgroundColor};};
export function useDiagramRaster(model:Network,enabled:boolean){
 const [theme,setTheme]=useState(colors),[retry,setRetry]=useState(0),[state,setState]=useState<{request:DiagramRequest;result?:DiagramResult;url?:string;error?:string}>();
 const scheduler=useRef<ReturnType<typeof createDiagramScheduler>>(undefined),url=useRef<string>(undefined);
 useLayoutEffect(()=>{setState(undefined);if(!enabled)return;const change=()=>{const next=colors();setTheme(old=>old.color===next.color&&old.background===next.background?old:next);};change();
  const observer=new MutationObserver(change),media=matchMedia('(prefers-color-scheme: dark)');observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});media.addEventListener('change',change);
  const worker=createDiagramScheduler(()=>new Worker(new URL('../../workers/diagram.worker.ts',import.meta.url),{type:'module'}),(request,result)=>{
   if(url.current){URL.revokeObjectURL(url.current);url.current=undefined;}
   if(result instanceof Error)setState({request,error:result.message});else{url.current=URL.createObjectURL(result.blob);setState({request,result,url:url.current});}
  });scheduler.current=worker;
  return ()=>{observer.disconnect();media.removeEventListener('change',change);worker.dispose();scheduler.current=undefined;if(url.current)URL.revokeObjectURL(url.current);url.current=undefined;};
 },[enabled,retry]);
 useEffect(()=>{if(enabled)scheduler.current?.submit({model,...theme});},[model,theme,enabled,retry]);
 const current=state?.request.model===model&&state.request.color===theme.color&&state.request.background===theme.background?state:undefined;
 return {result:current?.result,url:current?.url,error:current?.error,pending:enabled&&!current,retry:()=>{setState(undefined);setRetry(n=>n+1);}};
}
