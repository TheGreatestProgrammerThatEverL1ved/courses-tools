import {useEffect,useState} from 'react';
import type {DocumentStore} from '../state/index.ts';
import type {MathItem} from '../state/items.ts';
export function ParameterBoundsControls({store,item,disabled,angle,parameter}:{store:DocumentStore;item:MathItem;disabled:boolean;angle:'radians'|'degrees';parameter:'t'|'theta'}){
 const defaults={min:'0',max:angle==='degrees'?'360':'2π'},[draft,setDraft]=useState(item.parameterBounds??defaults),[error,setError]=useState('');
 useEffect(()=>{setDraft(item.parameterBounds??{min:'0',max:angle==='degrees'?'360':'2π'});setError('');},[item.parameterBounds,angle]);
 return <details className="parameter-bounds"><summary>Межі параметра {parameter==='theta'?'θ':'t'}</summary><form onSubmit={e=>{e.preventDefault();try{store.dispatch({type:'set-parameter-bounds',id:item.id,bounds:draft});setError('');}catch(e){setError(e instanceof Error?e.message:String(e));}}}>
  {(['min','max'] as const).map(key=><label key={key}>{key==='min'?'Початок':'Кінець'}<input aria-label={`Параметр ${parameter} ${key}`} maxLength={1000} value={draft[key]} onChange={e=>setDraft({...draft,[key]:e.target.value})}/></label>)}
  <button type="submit" disabled={disabled}>Застосувати межі {parameter==='theta'?'θ':'t'}</button>{error&&<p role="alert">{error}</p>}
 </form></details>;
}
