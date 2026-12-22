import { useEffect, useRef, useState } from 'react';
import type { DocumentStore } from '../../state/store.ts';
import type { Parameter } from '../../network/model.ts';
import { numericLiteral } from '../../calculator/scalar-literal.ts';
import { copySlider } from '../../state/items.ts';
import { isPanelFocusTarget } from '../panels/panel-focus.ts';

export function NumericControl({store,parameter,label}:{store:DocumentStore;parameter:Parameter;label:string}){
  const [draft,setDraft]=useState<string|null>(null),[error,setError]=useState(''),[limitError,setLimitError]=useState('');
  const [limits,setLimits]=useState({min:String(parameter.slider.min),max:String(parameter.slider.max),step:String(parameter.slider.step)});
  const base=useRef({value:parameter.value,epoch:store.getSnapshot().versions.documentEpoch});
  const resumeDraft=useRef(false);
  const gesture=useRef<{token:object;epoch:number;frame?:number;value?:number}|null>(null);
  const suppressed=useRef(false),pointer=useRef<number|null>(null),key=useRef<string|null>(null);
  const p=parameter,epoch=store.getSnapshot().versions.documentEpoch;
  function finish(commit:boolean){
    const g=gesture.current;if(!g)return;gesture.current=null;
    if(g.frame!==undefined)cancelAnimationFrame(g.frame);
    const close=()=>{if(store.getTransactionToken()!==g.token||store.getSnapshot().versions.documentEpoch!==g.epoch)return;
      if(commit){if(g.value!==undefined)store.updateTransaction({type:'network-value',id:p.id,value:g.value});store.commitTransaction();}else store.cancelTransaction();};
    if(store.isNotifying())queueMicrotask(close);else close();
  }
  useEffect(()=>{
    const off=store.subscribe(()=>{const g=gesture.current;if(g&&store.getTransactionToken()!==g.token){suppressed.current=true;if(g.frame!==undefined)cancelAnimationFrame(g.frame);gesture.current=null;}});
    const blur=()=>{suppressed.current=true;finish(false);};window.addEventListener('blur',blur);
    return ()=>{off();window.removeEventListener('blur',blur);finish(false);};
  },[store,p.id]);
  useEffect(()=>{setLimits({min:String(p.slider.min),max:String(p.slider.max),step:String(p.slider.step)});},[p.slider.min,p.slider.max,p.slider.step]);
  function begin(){
    if(epoch!==store.getSnapshot().versions.documentEpoch)return false;
    if(gesture.current)return true;if(store.getSnapshot().history.transactionActive)return false;
    store.beginTransaction();gesture.current={token:store.getTransactionToken()!,epoch:store.getSnapshot().versions.documentEpoch};return true;
  }
  function change(value:number){
    if(epoch!==store.getSnapshot().versions.documentEpoch)return;
    if(suppressed.current||pointer.current!==null&&!gesture.current)return;
    const g=gesture.current;if(!g)return;
    if(g){g.value=value;if(g.frame===undefined)g.frame=requestAnimationFrame(()=>{g.frame=undefined;if(store.getTransactionToken()!==g.token)return;const next=g.value;g.value=undefined;if(next!==undefined)store.updateTransaction({type:'network-value',id:p.id,value:next});});}

  }
  function commit(){
    if(draft===null)return;
    const value=numericLiteral(draft);
    if(value===undefined){setError('Введіть завершене скінченне число.');return;}
    if(base.current.epoch!==store.getSnapshot().versions.documentEpoch||!Object.is(base.current.value,p.value)){setError('Параметр змінився. Почніть ввід знову.');return;}
    try{store.dispatch({type:'network-value',id:p.id,value});setDraft(null);setError('');}catch(e){setError((e as Error).message);}
  }
  const disabled=store.getSnapshot().history.transactionActive&&!gesture.current;
  return <div className="network-number" data-parameter-id={p.id}>
    <label>{label}<input aria-label={`Точне значення ${label}`} inputMode="decimal" type="text" value={draft??String(p.value)} disabled={disabled}
      aria-invalid={!!error} onFocus={()=>{if(resumeDraft.current){resumeDraft.current=false;return;}base.current={value:p.value,epoch:store.getSnapshot().versions.documentEpoch};setDraft(String(p.value));}}
      onChange={e=>{if(draft===null)base.current={value:p.value,epoch:store.getSnapshot().versions.documentEpoch};setDraft(e.target.value);}}
       onBlur={e=>{
         if(!isPanelFocusTarget(e.relatedTarget))commit();
         else if(draft!==null&&draft!==String(base.current.value))resumeDraft.current=true;
         else{setDraft(null);setError('');}
       }} onKeyDown={e=>{
         if(e.key==='Enter'){e.preventDefault();commit();}
         if(e.key==='Escape'){
           // A local edit gets first Escape. Otherwise let the containing
           // native dialog handle Escape, just like a non-editor control.
           if(error||draft!==null&&draft!==String(p.value))e.preventDefault();
           setDraft(null);setError('');
         }
       }} /></label>
    <label className="network-range">Зміна {label}<input type="range" aria-label={`Слайдер ${label}`} min={p.slider.min} max={p.slider.max} step={p.slider.step} value={p.value} disabled={disabled}
      onPointerDown={e=>{suppressed.current=false;if(begin()){pointer.current=e.pointerId;e.currentTarget.setPointerCapture(e.pointerId);}}}
      onChange={e=>change(e.target.valueAsNumber)} onPointerUp={e=>{finish(!suppressed.current);pointer.current=null;if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId);}}
      onPointerCancel={()=>{suppressed.current=true;finish(false);pointer.current=null;}} onLostPointerCapture={()=>{finish(false);pointer.current=null;}}
       onKeyDown={e=>{if(e.key==='Escape'){if(gesture.current){e.preventDefault();suppressed.current=true;finish(false);}}else if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','PageUp','PageDown'].includes(e.key)){if(suppressed.current&&e.repeat){e.preventDefault();return;}if(pointer.current===null&&!e.repeat)suppressed.current=false;if(begin())key.current=e.key;}}}
      onKeyUp={e=>{if(e.key===key.current){finish(!suppressed.current);key.current=null;suppressed.current=false;}}} onBlur={()=>finish(!suppressed.current)} /></label>
    {(p.value<p.slider.min||p.value>p.slider.max)&&<p>Значення {p.value} поза діапазоном слайдера. Воно використовується без змін.</p>}
    <details><summary>Діапазон {label}</summary>
      {(['min','max','step'] as const).map(k=><label key={k}>{k}<input aria-label={`${k} ${label}`} value={limits[k]} onChange={e=>{setLimits({...limits,[k]:e.target.value});setLimitError('');}} disabled={disabled} /></label>)}
      <button type="button" disabled={disabled} onClick={()=>{try{
        const min=numericLiteral(limits.min),max=numericLiteral(limits.max),step=numericLiteral(limits.step);
        if(min===undefined||max===undefined||step===undefined)throw Error('Межі мають бути скінченними числами.');
        store.dispatch({type:'network-slider',id:p.id,settings:copySlider({min,max,step})});setLimitError('');
      }catch(e){setLimitError((e as Error).message);}}}>Застосувати діапазон</button>
      {limitError&&<p role="alert">{limitError}</p>}
    </details>
    {error&&<p role="alert">{error}</p>}
  </div>;
}
