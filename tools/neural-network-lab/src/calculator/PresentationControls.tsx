import {useEffect,useState} from 'react';
import {isPanelFocusTarget} from '../ui/panels/panel-focus.ts';
import {PRESENTATION_FIELDS,PRESENTATION_LIMITS} from '../plot/presentation/model.ts';
import type {PresentationField,PresentationSources,PresentationResults} from '../plot/presentation/model.ts';
const names:Record<PresentationField,string>={curveColor:'Кольору лінії',pointColor:'Кольору точки',curveWidth:'Товщини лінії',curveOpacity:'Непрозорості лінії',curveLine:'Типу лінії',pointSize:'Розміру точки',pointOpacity:'Непрозорості точки',pointFilled:'Заповнення точки',visible:'Видимості рисунка',curveLabel:'Підпису кривої',pointLabel:'Підпису точки',curveLabelVisible:'Видимості підпису кривої',pointLabelVisible:'Видимості підпису точки'};
const defaults:Record<PresentationField,string>={curveColor:'rgb(255,0,0)',pointColor:'rgb(255,0,0)',curveWidth:'2',curveOpacity:'1',curveLine:'0',pointSize:'4',pointOpacity:'1',pointFilled:'1',visible:'1',curveLabel:'',pointLabel:'',curveLabelVisible:'1',pointLabelVisible:'1'};
function Source({field,value,epoch,disabled,commit}:{field:PresentationField;value:string;epoch:number;disabled:boolean;commit:(source:string)=>void}){
 const [draft,setDraft]=useState(value);useEffect(()=>setDraft(value),[value,epoch]);const template=PRESENTATION_FIELDS[field]==='template';
 return <label>{template?'Шаблон':'Формула'} {names[field].toLowerCase()}<input type="text" aria-label={`${template?'Шаблон':'Формула'} ${names[field].toLowerCase()}`} value={draft} autoComplete="off" spellCheck={false} disabled={disabled} maxLength={template?PRESENTATION_LIMITS.templateLength:PRESENTATION_LIMITS.sourceLength}
 onChange={event=>setDraft(event.target.value)} onBlur={event=>{if(!isPanelFocusTarget(event.relatedTarget)&&draft!==value)commit(draft);}} onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();event.currentTarget.blur();}else if(event.key==='Escape'){event.preventDefault();setDraft(value);}}}/></label>;
}
/** Only sources are authored here. Values and diagnostics come from the accepted
 * Worker publication. The owner fences commits against source/epoch changes. */
export function PresentationControls({sources,results,waiting,epoch,disabled,change}:{sources?:PresentationSources;results?:PresentationResults;waiting:boolean;epoch:number;disabled:boolean;change:(sources:PresentationSources|undefined)=>void}){
 function update(field:PresentationField,source:string|undefined){const next={...sources};if(source===undefined)delete next[field];else next[field]=source;change(Object.keys(next).length?next:undefined);}
 return <details className="presentation-controls"><summary>Залежний вигляд</summary><fieldset disabled={disabled}>
 <legend>Оформлення за формулами</legend><p className="curve-style-help">Увімкніть потрібну формулу. Скаляр діє на весь рисунок, список — на його елементи за порядком. Пропущені рядки таблиці зберігають свої місця. Помилка приховує відповідну частину рисунка.</p>
 {(Object.keys(PRESENTATION_FIELDS) as PresentationField[]).map(field=>{const enabled=Object.hasOwn(sources??{},field),result=results?.[field];return <div className="presentation-field" key={field}>
 <label><input type="checkbox" checked={enabled} onChange={event=>update(field,event.target.checked?defaults[field]:undefined)}/>{names[field]}</label>
 {enabled&&<Source field={field} value={sources![field]!} epoch={epoch} disabled={disabled} commit={source=>update(field,source)}/>}
 {enabled&&waiting?<span role="status">Оновлюється…</span>:result&&!result.ok?<span className="row-error" role="status">{result.diagnostic.code}: {result.diagnostic.message}</span>:null}
 </div>;})}
 <p className="curve-style-help">Колір: rgb(255,0,0), hsv(120,1,1), okhsv, oklab або oklch. Товщина: 1–12 px; розмір: 1–20 px; непрозорість: 0–1. Тип лінії: 0 суцільна, 1 штрихова, 2 пунктирна. Умови: a&gt;0 або 0/1. У шаблоні підпису використовуйте {'${a}'}; звичайний текст залишається буквальним. Підпис також має бути увімкнений.</p>
 </fieldset></details>;
}
