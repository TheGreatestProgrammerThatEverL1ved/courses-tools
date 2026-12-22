import { copySliderBounds } from './sliders/bounds.ts';
import { useEffect, useRef, useState } from 'react';
import type { DocumentStore, MathItem, StoreSnapshot, SliderSettings } from '../state/index.ts';
import { copySlider, requireMathItem } from '../state/index.ts';
import type { EvaluatedRow } from './dependencies.ts';
import { numericLiteral, scalarLiteral } from './scalar-literal.ts';
import { isPanelFocusTarget } from '../ui/panels/panel-focus.ts';

export function ScalarSlider({item,store,snapshot,result,current=true}:{item:MathItem;store:DocumentStore;snapshot:StoreSnapshot;result?:EvaluatedRow;current?:boolean}){
  const literal=scalarLiteral(item.source);
  const pointer=useRef<number|null>(null),heldKey=useRef<string|null>(null),suppressed=useRef(false);
  const gesture=useRef<{token:object;epoch:number;bounds:SliderSettings;external:string;dependencies:readonly string[];frame?:number;pending?:number}|null>(null);
  const [draft,setDraft]=useState(''),[editing,setEditing]=useState(false),[error,setError]=useState('');
  const draftOrigin=useRef({source:'',text:''});
  const resumeDraft=useRef(false);
  const resolved=result?.sliderResult?.ok?result.sliderResult.value:undefined;
  const settings=gesture.current?.bounds??resolved??item.slider??{min:Math.min(-10,literal?.value??-10),max:Math.max(10,literal?.value??10),step:1};
  const sources=item.sliderBounds??{min:String(settings.min),max:String(settings.max),step:String(settings.step)};
  const [limits,setLimits]=useState(sources);
  useEffect(()=>{setLimits(sources);},[sources.min,sources.max,sources.step]);
  function externalKey(dependencies:readonly string[]){
    const d=store.getSnapshot().document;
    return JSON.stringify([d.items.filter(i=>dependencies.includes(i.id)),d.viewport.coordinates,d.items.find(i=>i.id===item.id&&i.kind==='math')?.kind==='math'?(d.items.find(i=>i.id===item.id) as MathItem).sliderBounds:undefined]);
  }
  function end(commit:boolean){
    const g=gesture.current;if(!g)return;
    if(!commit)suppressed.current=true;
    if(g.frame!==undefined)cancelAnimationFrame(g.frame);
    if(commit&&g.pending!==undefined&&store.getTransactionToken()===g.token){store.updateTransaction({type:'set-item-value',id:item.id,value:g.pending});g.pending=undefined;}
    gesture.current=null;
    const close=()=>{if(store.getTransactionToken()===g.token&&store.getSnapshot().versions.documentEpoch===g.epoch){if(commit)store.commitTransaction();else store.cancelTransaction();}};
    if(store.isNotifying())queueMicrotask(close);else close();
  }
  useEffect(()=>{
    const off=store.subscribe(()=>{const g=gesture.current;if(g&&(store.getTransactionToken()!==g.token||externalKey(g.dependencies)!==g.external)){suppressed.current=true;end(false);}});
    const blur=()=>end(false);window.addEventListener('blur',blur);
    return ()=>{off();window.removeEventListener('blur',blur);end(false);};
  },[store,item.id]);
  useEffect(()=>{const g=gesture.current;if(g&&item.sliderBounds&&(result?.sliderResult&&!result.sliderResult.ok||resolved&&['min','max','step'].some(key=>resolved[key as keyof SliderSettings]!==g.bounds[key as keyof SliderSettings])))end(false);},[resolved?.min,resolved?.max,resolved?.step,result?.sliderResult?.ok]);
  if(!literal)return null;
  const valid=result?.source===item.source&&result.result.ok&&(result.kind==='variable'&&result.result.value.kind==='scalar'&&Object.is(result.result.value.value,literal.value)||result.kind==='curve'&&result.parameters.includes('theta')&&literal.head==='r');
  const boundsError=item.sliderBounds&&result?.sliderResult&&!result.sliderResult.ok?result.sliderResult.diagnostic:undefined;
  const boundsValid=!item.sliderBounds||!!resolved&&JSON.stringify(result?.sliderBounds)===JSON.stringify(item.sliderBounds);
  const unavailable=(!valid||!current||!boundsValid)&&!gesture.current;
  const outside=literal.value<settings.min||literal.value>settings.max;
  function begin(){
    if(gesture.current)return true;if(store.getSnapshot().history.transactionActive||unavailable)return false;
    store.beginTransaction([item.id]);const token=store.getTransactionToken();if(!token)return false;
    const dependencies=result?.sliderDependencies??[];
    gesture.current={token,epoch:store.getSnapshot().versions.documentEpoch,bounds:settings,dependencies,external:externalKey(dependencies)};return true;
  }
  function change(value:number){
    if(suppressed.current||pointer.current!==null&&!gesture.current)return;
    const bounds=gesture.current?.bounds??settings;
    if(!Number.isFinite(value)||value<bounds.min||value>bounds.max){setError('Значення поза поточними min/max.');return;}
    try{
      const g=gesture.current;if(!g)return;
      if(g){g.pending=value;if(g.frame===undefined)g.frame=requestAnimationFrame(()=>{g.frame=undefined;if(store.getTransactionToken()!==g.token)return;const value=g.pending;g.pending=undefined;
        if(value!==undefined)try{store.updateTransaction({type:'set-item-value',id:item.id,value});}catch(e){setError((e as Error).message);end(false);}
      });}

      setError('');
    }catch(e){setError((e as Error).message);end(false);}
  }
  function exact(){
    if(!editing)return;
    // Фокус без зміни тексту не потребує запису, зокрема коли pointerdown вже відкрив транзакцію.
    if(draft===draftOrigin.current.text){setEditing(false);setError('');return;}
    if(unavailable){setError('Дочекайтеся актуального обчислення меж.');return;}
    const current=requireMathItem(store.getSnapshot().document,item.id);
    if(current.source!==draftOrigin.current.source){setError('Рядок змінено. Введіть значення знову.');setEditing(false);return;}
    const value=numericLiteral(draft);if(value===undefined||value<settings.min||value>settings.max){setError('Введіть завершене скінченне число в межах min/max.');return;}
    try{store.dispatch({type:'set-item-value',id:item.id,value});setEditing(false);setError('');}catch(e){setError((e as Error).message);}
  }
  return <div className="scalar-slider" data-slider-item={item.id}>
    <label className="scalar-range"><span className="visually-hidden">Значення {literal.head}</span><input type="range" aria-label={`Слайдер ${literal.head}`} min={settings.min} max={settings.max} step={settings.step} value={outside?settings.min:literal.value} aria-valuetext={outside?`Поточне значення ${literal.value} поза межами`:String(literal.value)}
      disabled={snapshot.history.transactionActive&&!gesture.current||unavailable}
      onPointerDown={event=>{suppressed.current=false;try{if(begin()){pointer.current=event.pointerId;event.currentTarget.setPointerCapture(event.pointerId);}}catch(e){setError((e as Error).message);end(false);}}}
      onChange={event=>change(event.target.valueAsNumber)} onPointerUp={event=>{try{end(!suppressed.current);}catch(e){setError((e as Error).message);end(false);}pointer.current=null;if(event.currentTarget.hasPointerCapture(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId);}}
      onPointerCancel={()=>{end(false);pointer.current=null;}} onLostPointerCapture={()=>{end(false);pointer.current=null;}}
      onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();end(false);}else if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','PageUp','PageDown'].includes(event.key)){if(suppressed.current&&event.repeat){event.preventDefault();return;}if(pointer.current===null&&!event.repeat)suppressed.current=false;if(begin())heldKey.current=event.key;}}}
      onKeyUp={event=>{if(event.key!==heldKey.current)return;try{end(!suppressed.current);}catch(e){setError((e as Error).message);end(false);}heldKey.current=null;suppressed.current=false;}} onBlur={()=>{try{end(true);}catch(e){setError((e as Error).message);end(false);}}} /></label><output>{literal.value}</output>
     <label className="scalar-exact"><span className="visually-hidden">Точне значення {literal.head}</span><input type="text" inputMode="decimal" value={editing?draft:String(literal.value)} disabled={snapshot.history.transactionActive||unavailable&&!editing}
       onFocus={()=>{if(resumeDraft.current){resumeDraft.current=false;return;}const text=String(literal.value);draftOrigin.current={source:item.source,text};setDraft(text);setEditing(true);}}
      onChange={event=>{if(!editing){draftOrigin.current={source:item.source,text:String(literal.value)};setEditing(true);}setDraft(event.target.value);}}
      onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();exact();}else if(event.key==='Escape'){event.preventDefault();setEditing(false);setError('');}}}
       onBlur={event=>{if((isPanelFocusTarget(event.relatedTarget)||unavailable)&&editing&&draft!==draftOrigin.current.text)resumeDraft.current=true;else exact();}} /></label>
    <details><summary>Межі та крок слайдера</summary><fieldset disabled={snapshot.history.transactionActive}>
      {(['min','max','step'] as const).map(key=><label key={key}>{key}<input type="text" maxLength={1000} value={limits[key]} onChange={event=>setLimits({...limits,[key]:event.target.value})} /></label>)}
      <button type="button" onClick={()=>{try{const values={min:numericLiteral(limits.min),max:numericLiteral(limits.max),step:numericLiteral(limits.step)};
        if(Object.values(values).every(v=>v!==undefined)){
          const next=copySlider(values as SliderSettings);if(literal.value<next.min||literal.value>next.max)throw Error('Поточне значення має бути в заданих межах.');
          store.dispatch({type:'set-slider',id:item.id,settings:next});
        }else store.dispatch({type:'set-slider-bounds',id:item.id,bounds:copySliderBounds(limits)});
        setError('');
      }catch(e){setError((e as Error).message);}}}>Застосувати межі</button>
    {item.sliderBounds&&<p className="slider-bound-summary">Вирази min/max/step залежать від спільних змінних. {resolved&&`Зараз: ${resolved.min} … ${resolved.max}; крок ${resolved.step}.`}</p>}
    </fieldset></details>
    {boundsValid&&outside&&<p className="expression-message">Значення source поза min/max. Змініть межі або введіть значення в діапазоні.</p>}
    {boundsError&&<p className="expression-message" role="alert">{boundsError.code}: {boundsError.message}</p>}
    {error&&<p className="expression-message" role="alert">{error}</p>}
  </div>;
}
