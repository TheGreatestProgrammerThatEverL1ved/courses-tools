import {bindingLabel,bindingExists} from '../network/bindings.ts';
import {useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react';
import {createPortal} from 'react-dom';
import type {RefObject} from 'react';
import {createFeatureCommand,usesNativeParameter} from './feature-command.ts';
import type {InspectionTarget} from './feature-command.ts';
import type {DocumentStore} from '../state/store.ts';
import type {PlotDisplay} from './session.ts';
import {displayPoint,displayViewport,worldPoint} from './coordinates/transform.ts';
import {ReadonlyNumber} from '../ui/ReadonlyNumber.tsx';
const names={trace:'Точка кривої',root:'Нуль',intersection:'Перетин',minimum:'Мінімум',maximum:'Максимум'};
const pair=([x,y]:readonly [number,number])=><>(<ReadonlyNumber value={x}/>, <ReadonlyNumber value={y}/>)</>;
const interval=([min,max]:readonly [number,number])=><><ReadonlyNumber value={min}/> … <ReadonlyNumber value={max}/></>;
export function CurveExplorer({store,host,getTarget,display}:{store:DocumentStore;host:RefObject<HTMLDivElement|null>;getTarget:()=>InspectionTarget|undefined;display:PlotDisplay}){
 const targetRef=useRef(getTarget);targetRef.current=getTarget;
 const [command]=useState(()=>createFeatureCommand(store,()=>targetRef.current()));
 const state=useSyncExternalStore(command.subscribe,command.getSnapshot),[opened,setOpened]=useState(false),[tracing,setTracing]=useState(false),[other,setOther]=useState(''),[x,setX]=useState('0'),[cursor,setCursor]=useState<readonly [number,number]>();
 const target=getTarget(),current=state.phase==='current'&&command.valid()?state:undefined;
 useLayoutEffect(()=>{command.revalidate();},[command,display]);
 useLayoutEffect(()=>()=>command.dispose(),[command]);
 useLayoutEffect(()=>{
  if(!tracing||!host.current)return;const element=host.current;
  const move=(event:PointerEvent)=>{
   if(event.pointerType!=='mouse'||event.buttons)return;const target=targetRef.current();if(!target)return;
   const rect=element.getBoundingClientRect(),view=displayViewport(target.viewport),u=(event.clientX-rect.left)/target.viewport.width,v=(event.clientY-rect.top)/target.viewport.height;
   if(u<0||u>1||v<0||v>1)return;
   const point=worldPoint([view.xMin+(view.xMax-view.xMin)*u,view.yMax-(view.yMax-view.yMin)*v],target.viewport);if(!point.every(Number.isFinite))return;
   setCursor(point);if(!usesNativeParameter(target))setX(String(point[0]));void command.run('trace',undefined,point[0],point);
  };
  element.addEventListener('pointermove',move,{passive:true});return ()=>element.removeEventListener('pointermove',move);
 },[tracing,command,host]);
 useLayoutEffect(()=>{const value=current?.result.points[0]?.parameter;if(tracing&&current?.result.query.cursor&&value!==undefined)setX(String(value));},[tracing,current?.result]);
 const parameter=usesNativeParameter(target);
 const choices=target?.publication.geometry?.curves.filter(r=>r.id!==target.selectedId&&r.result.ok&&!('kind'in r.result.value)&&r.result.value.topology!=='region'&&r.result.value.topology!=='points')??[];
 const label=(id:string,source:string)=>{const document=store.getSnapshot().document,item=document.items.find(item=>item.id===id);return item?.kind==='math'&&item.binding&&document.network&&bindingExists(document.network,item.binding)?bindingLabel(document.network,item.binding):source.slice(0,48);};
 const selectedOther=choices.some(r=>r.id===other)?other:choices[0]?.id;
 const run=(mode:'roots'|'extrema'|'intersections'|'trace')=>{setTracing(false);setCursor(undefined);void command.run(mode,selectedOther,Number(x));};
 const markers=current?current.result.points.flatMap((point,index)=>{
  const viewport=current.target.viewport,view=displayViewport(viewport),[x,y]=displayPoint(point.coordinates,viewport),sx=(x-view.xMin)*viewport.width/(view.xMax-view.xMin),sy=(view.yMax-y)*viewport.height/(view.yMax-view.yMin);
  return Number.isFinite(sx)&&Number.isFinite(sy)&&sx>=0&&sy>=0&&sx<=viewport.width&&sy<=viewport.height?[{index,sx,sy}]:[];
 }):[];
 return <>
  {current&&host.current&&createPortal(<svg className="curve-feature-overlay" width={current.target.viewport.width} height={current.target.viewport.height} aria-hidden="true">{markers.map(({index,sx,sy})=><circle key={index} data-feature-index={index} cx={sx} cy={sy} r="5"/>)}</svg>,host.current)}
  <details className="curve-explorer" onToggle={event=>{setOpened(event.currentTarget.open);if(!event.currentTarget.open){setTracing(false);setCursor(undefined);command.cancel();}}}>
   <summary>Дослідити криву</summary>
  </details>
  {opened&&host.current?.closest('.plot-panel')&&createPortal(<div className="curve-explorer-body" style={{maxHeight:Math.max(60,Math.min(390,host.current.clientHeight-16))}}>
    <p>{target?'Оберіть дію для поточної кривої.':'Оберіть видимий рядок кривої та дочекайтеся побудови.'}</p>
    <label><input type="checkbox" checked={tracing} disabled={!target} onChange={event=>{setTracing(event.target.checked);if(!event.target.checked)command.cancel();}}/>Координати кривої під курсором</label>
     {cursor&&<output aria-label="Координати курсора">Курсор: {pair(cursor)}</output>}
    <label>{parameter?'Параметр t/θ для trace':'X для trace'}<input aria-label={parameter?'Параметр t/θ для trace':'X для trace'} type="number" step="any" value={x} onChange={event=>{setTracing(false);setCursor(undefined);command.cancel();setX(event.target.value);}}/></label>
    <button type="button" disabled={!target||!x.trim()||!Number.isFinite(Number(x))} onClick={()=>run('trace')}>{parameter?'Точка при параметрі':'Точка при X'}</button>
    <div className="feature-actions"><button type="button" disabled={!target} onClick={()=>run('roots')}>Знайти нулі</button><button type="button" disabled={!target} onClick={()=>run('extrema')}>Знайти екстремуми</button></div>
    <label>Інша крива<select aria-label="Інша крива для перетину" disabled={!choices.length} value={selectedOther??''} onChange={event=>setOther(event.target.value)}>{choices.map(row=><option key={row.id} value={row.id}>{label(row.id,row.source)}</option>)}</select></label>
    <button type="button" disabled={!target||!selectedOther} onClick={()=>run('intersections')}>Знайти перетини</button>
    {state.phase==='pending'&&<p role="status">Дослідження…</p>}
    {state.phase==='error'&&<p role="status">{state.message}</p>}
    {current&&<>
      {current.result.secondParameterDomain&&<p>Межі другого параметра: {interval(current.result.secondParameterDomain)}.</p>}
      {current.result.parameterDomain&&<p>Межі параметра: {interval(current.result.parameterDomain)}.</p>}
     <p role="status">{current.result.status==='partial'?'Частковий результат: є неуточнені ділянки.':current.result.points.length?`Знайдено точок: ${current.result.points.length}.`:'На цьому інтервалі ізольованих точок не знайдено.'}</p>
      <ol className="curve-feature-list">{current.result.points.map((point,index)=><li key={index}><output>{names[point.kind]}: {pair(point.coordinates)}{point.parameter!==undefined&&<> · параметр <ReadonlyNumber value={point.parameter}/></>}{point.otherParameter!==undefined&&<> · другий параметр <ReadonlyNumber value={point.otherParameter}/></>}</output>
      <button type="button" aria-label={`Скопіювати точку ${index+1}`} onClick={()=>command.save(index,false)}>Незалежна копія</button>
      <button type="button" aria-label={`Зберегти живу точку ${index+1}`} disabled={current.result.status!=='complete'} onClick={()=>command.save(index,true)}>Жива точка</button>
     </li>)}</ol>
     <p className="feature-semantics">Копія зберігає числа. Жива точка залежить від ID кривих; зміна кількості гілок у цьому інтервалі дає діагностику.</p>
     {current.result.diagnostics.map((diagnostic,i)=><p key={i}>{diagnostic.message}</p>)}
    </>}
   </div>,host.current.closest('.plot-panel')!)}
 </>;
}
