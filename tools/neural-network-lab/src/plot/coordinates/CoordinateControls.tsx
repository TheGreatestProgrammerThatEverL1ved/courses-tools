import { Inspector } from '../../ui/Inspector.tsx';
import { useEffect, useState, useRef } from 'react';
import type { DocumentStore, Viewport } from '../../state/index.ts';
import { coordinateSettings } from './transform.ts';
import type { CoordinateSettings } from './settings.ts';
export function CoordinateControls({store,viewport,disabled}:{store:DocumentStore;viewport:Viewport;disabled:boolean}) {
  const [draft,setDraft]=useState(viewport),[error,setError]=useState(''),[open,setOpen]=useState(false);
  const trigger=useRef<HTMLButtonElement>(null),root=useRef<HTMLDivElement>(null);
  const close=()=>{setOpen(false);setDraft(viewport);setError('');};
  useEffect(()=>{setDraft(viewport);setError('');},[viewport]);
  const s=coordinateSettings(draft);
  const settings=(patch:Partial<CoordinateSettings>)=>setDraft({...draft,coordinates:{...s,...patch}});
  return <div className="coordinate-controls" ref={root}><button type="button" ref={trigger} aria-label="Налаштування площини" title="Осі, сітка та кути" onClick={()=>setOpen(true)}>⚙</button>{open&&trigger.current&&<Inspector title="Координатна площина" returnFocus={trigger.current} fallbackFocus={root} onClose={close}><form className="coordinate-form" onSubmit={e=>{e.preventDefault();try{
    const candidate=draft;
    store.dispatch({type:'set-viewport',viewport:candidate});setError('');
  }catch(e){setError(e instanceof Error?e.message:String(e));}}}>
    {(['x','y'] as const).map(axis=><fieldset key={axis}><legend>Вісь {axis.toUpperCase()}</legend>
      <label>Мінімум<input aria-label={`${axis} мінімум`} type="number" step="any" value={draft[`${axis}Min`]} onChange={e=>setDraft({...draft,[`${axis}Min`]:e.target.valueAsNumber})}/></label>
      <label>Максимум<input aria-label={`${axis} максимум`} type="number" step="any" value={draft[`${axis}Max`]} onChange={e=>setDraft({...draft,[`${axis}Max`]:e.target.valueAsNumber})}/></label>
      <label>Шкала<select aria-label={`${axis} шкала`} value={s[axis].scale} onChange={e=>settings({[axis]:{...s[axis],scale:e.target.value as 'linear'|'log'}})}><option value="linear">Лінійна</option><option value="log">Логарифмічна (10)</option></select></label>
      <label>Крок {s[axis].scale==='log'?'(степені 10)':''}<input aria-label={`${axis} крок`} type="number" min="0" step="any" placeholder="Авто" value={s[axis].step??''} onChange={e=>settings({[axis]:{...s[axis],step:e.target.value===''?null:e.target.valueAsNumber}})}/></label>
      <label>Підпис<input aria-label={`${axis} підпис`} maxLength={80} value={s[axis].label} onChange={e=>settings({[axis]:{...s[axis],label:e.target.value}})}/></label>
      <label><input type="checkbox" checked={s[axis].visible} onChange={e=>settings({[axis]:{...s[axis],visible:e.target.checked}})}/>Показувати вісь {axis}</label>
    </fieldset>)}
    <label>Сітка<select aria-label="Сітка" value={s.grid} onChange={e=>settings({grid:e.target.value as CoordinateSettings['grid']})}><option value="none">Без сітки</option><option value="cartesian">Прямокутна</option><option value="polar">Полярна (рівні масштаби)</option></select></label>
    <label>Кути<select aria-label="Одиниці кутів" value={s.angle} onChange={e=>settings({angle:e.target.value as CoordinateSettings['angle']})}><option value="radians">Радіани</option><option value="degrees">Градуси</option></select></label>
    <p>Полярна сітка зберігає рівні масштаби: за потреби вид симетрично розширюється навколо заданих меж.</p>
    <button disabled={disabled} type="submit">Застосувати</button>{error&&<p role="alert">{error}</p>}
  </form></Inspector>}</div>;
}
