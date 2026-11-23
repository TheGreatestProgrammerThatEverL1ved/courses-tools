import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { createUuid } from '../ids.ts';
import { scalarLiteral } from '../calculator/scalar-literal.ts';
import type { PlotDisplay } from '../plot/session.ts';
import type { DocumentStore, StoreSnapshot } from '../state/store.ts';
import { defaultTone, emptyInteraction, MAX_ACTIONS, MAX_ANIMATIONS, MAX_ASSIGNMENTS } from './model.ts';
import type { Action, Assignment, InteractionSettings, SliderAnimation, ToneSettings } from './model.ts';
import { createPlayback, stoppedPlayback, toneSourceOptions } from './playback.ts';
import type { Playback } from './playback.ts';
import type { RefObject } from 'react';
import type { ClickSource } from './model.ts';
import type { RunPlotAction } from '../plot/click-actions.ts';
import { plotItems } from '../calculator/tables/projection.ts';

type ClickOption={source:ClickSource;title:string};

function field(data:FormData,key:string){return String(data.get(key)??'');}
function decimal(data:FormData,key:string){const value=field(data,key).trim();if(!value)throw Error('Заповніть числове поле.');return Number(value);}

export function InteractionPanel({store,snapshot,readDisplay,calculation,plotActionRef}:{store:DocumentStore;snapshot:StoreSnapshot;readDisplay:()=>PlotDisplay|undefined;calculation?:PlotDisplay;plotActionRef:RefObject<RunPlotAction|undefined>}){
  const controller=useRef<Playback|null>(null),[view,setView]=useState(stoppedPlayback);
  const [error,setError]=useState(''),[animationTarget,setAnimationTarget]=useState(''),[expanded,setExpanded]=useState(false);
  const actionGroup=useId();
  const config=snapshot.document.interaction??emptyInteraction;
  const busy=snapshot.history.transactionActive;
  const rows=expanded?snapshot.document.items.flatMap(item=>{
    if(item.kind!=='math'||item.binding||item.featureBinding)return [];
    const literal=scalarLiteral(item.source);
    return [{id:item.id,title:item.source.slice(0,70)||'порожній рядок',target:!!literal}];
  }):[];
  const clickOptions:ClickOption[]=expanded&&config.actions.length?[
    ...(calculation?.phase!=='waiting'&&calculation?.calculationVersions===snapshot.versions
      ?plotItems(snapshot.document.items).flatMap((item,index)=>{
        const plot=calculation.plots?.find(p=>p.id===item.id&&p.source===item.source);
        return plot&&(plot.point||plot.curve)?[{source:{kind:'plot' as const,id:item.id},
          title:`${plot.point?'Точка':'Графік'} ${index+1}: ${item.source.slice(0,70)}`}]:[];
      }):[]),
    ...(snapshot.document.images??[]).map((image,index)=>({source:{kind:'image' as const,id:image.id},title:`Зображення ${index+1}`})),
  ]:[];
  useLayoutEffect(()=>{
    const player=createPlayback(store,readDisplay);controller.current=player;setView(player.getSnapshot());
    plotActionRef.current=player.runFromPlot;
    const off=player.subscribe(()=>setView(player.getSnapshot()));
    return ()=>{off();plotActionRef.current=undefined;controller.current=null;player.dispose();};
  },[store,readDisplay,plotActionRef]);
  useLayoutEffect(()=>{controller.current?.refreshTone();},[calculation]);
  function edit(patch:Partial<InteractionSettings>){
    store.dispatch({type:'set-interaction',settings:{...(store.getSnapshot().document.interaction??emptyInteraction),...patch}});
  }
  function safely(run:()=>void){try{run();setError('');}catch(failure){setError((failure as Error).message);}}
  function submit(event:FormEvent<HTMLFormElement>,run:(data:FormData)=>void){
    event.preventDefault();const data=new FormData(event.currentTarget);safely(()=>run(data));
  }
  function animation(setting:SliderAnimation){edit({animations:[...config.animations.filter(a=>a.itemId!==setting.itemId),setting]});}
  const targetOptions=rows.filter(row=>row.target);
  const toneOptions=expanded?toneSourceOptions(snapshot,calculation):[];
  const errors=Object.entries(view.errors);
  return <section className="interaction-panel" aria-label="Інтерактивність демонстрації">
    <button type="button" onClick={()=>controller.current?.pauseAll()}>Призупинити все</button>
    <details onToggle={event=>setExpanded(event.currentTarget.open)}>
      <summary>Анімації, дії, ticker і звук</summary>
      {expanded&&<><section aria-label="Анімації слайдерів">
        <h3>Анімації слайдерів</h3>
        <label>Слайдер для анімації <select value={animationTarget} onChange={e=>setAnimationTarget(e.currentTarget.value)}>
          <option value="">Оберіть слайдер</option>{targetOptions.filter(row=>!config.animations.some(a=>a.itemId===row.id)).map(row=><option key={row.id} value={row.id}>{row.title}</option>)}
        </select></label>
        <button type="button" disabled={busy||!targetOptions.some(row=>row.id===animationTarget)||config.animations.length>=MAX_ANIMATIONS} onClick={()=>safely(()=>{
          animation({itemId:animationTarget,mode:'loop',stepsPerSecond:5});setAnimationTarget('');
        })}>Додати анімацію</button>
        {config.animations.map(a=>{
          const title=rows.find(row=>row.id===a.itemId)?.title??'відсутній слайдер',running=view.animations.includes(a.itemId);
          return <div key={a.itemId} data-animation-item={a.itemId}>
            <p>{title}</p>
            <form key={JSON.stringify(a)} onSubmit={e=>submit(e,data=>animation({...a,mode:field(data,'mode') as SliderAnimation['mode'],stepsPerSecond:decimal(data,'speed')}))}>
              <label>Режим анімації <select name="mode" defaultValue={a.mode}><option value="loop">Цикл</option><option value="once">Одноразово</option><option value="bounce">Між межами</option></select></label>
              <label>Кроків за секунду <input name="speed" type="number" min={0.1} max={20} step="any" required defaultValue={a.stepsPerSecond}/></label>
              <button disabled={busy}>Застосувати анімацію</button>
            </form>
            <button type="button" aria-label={`${running?'Пауза':'Пуск'} анімації: ${title}`} disabled={busy&&!running} onClick={()=>controller.current?.toggleSlider(a.itemId)}>{running?'Пауза':'Пуск'}</button>
            <button type="button" disabled={busy} onClick={()=>safely(()=>edit({animations:config.animations.filter(other=>other!==a)}))}>Прибрати анімацію</button>
          </div>;
        })}
      </section>
      <section aria-label="Дії">
        <h3>Дії</h3>
        <button type="button" disabled={busy||config.actions.length>=MAX_ACTIONS} onClick={()=>safely(()=>edit({actions:[...config.actions,{id:createUuid(),label:'Нова дія',assignments:[{targetId:targetOptions[0]?.id??null,operation:'add',operand:{value:1}}]}]}))}>Додати дію</button>
        {config.actions.map(action=><ActionEditor key={action.id} action={action} rows={rows} busy={busy} group={actionGroup}
          clickOptions={clickOptions.filter(option=>!config.actions.some(other=>other.id!==action.id&&other.clickSource?.id===option.source.id))}
          save={next=>safely(()=>edit({actions:config.actions.map(old=>old.id===action.id?next:old)}))}
          remove={()=>safely(()=>edit({actions:config.actions.filter(old=>old.id!==action.id)}))}
          run={()=>controller.current?.run(action.id)}/>)}
      </section>
      <section aria-label="Ticker">
        <h3>Ticker</h3>
        <form key={JSON.stringify(config.ticker)} onSubmit={e=>submit(e,data=>edit({ticker:{actionId:field(data,'action')||null,intervalMs:decimal(data,'interval')}}))}>
          <label>Дія ticker <select name="action" defaultValue={config.ticker?.actionId??''}>
            <option value="">Оберіть збережену дію</option>
            {config.ticker?.actionId&&!config.actions.some(a=>a.id===config.ticker?.actionId)&&<option value={config.ticker.actionId}>Дія відсутня</option>}
            {config.actions.map(a=><option value={a.id} key={a.id}>{a.label}</option>)}
          </select></label>
          <label>Інтервал ticker (мс) <input name="interval" type="number" min={100} max={60000} step="any" required defaultValue={config.ticker?.intervalMs??500}/></label>
          <button disabled={busy}>Застосувати ticker</button>
        </form>
        <button type="button" disabled={busy&&!view.ticker} onClick={()=>controller.current?.toggleTicker()}>{view.ticker?'Зупинити ticker':'Запустити ticker'}</button>
      </section>
      <section aria-label="Тон">
        <h3>Тон</h3>
        <form key={JSON.stringify(config.tone)} onSubmit={e=>submit(e,data=>{
          const frequencyItemId=field(data,'frequencyItemId'),volumeItemId=field(data,'volumeItemId');
          edit({tone:{waveform:field(data,'waveform') as ToneSettings['waveform'],frequency:decimal(data,'frequency'),
            volume:decimal(data,'volume'),duration:decimal(data,'duration'),
            ...(frequencyItemId?{frequencyItemId}:{}),...(volumeItemId?{volumeItemId}:{})}});
        })}>
          <label>Форма хвилі <select name="waveform" defaultValue={(config.tone??defaultTone).waveform}>
            <option value="sine">Синус</option><option value="triangle">Трикутна</option><option value="square">Прямокутна</option><option value="sawtooth">Пилкоподібна</option>
          </select></label>
          <ToneSource name="frequencyItemId" label="Джерело частоти" saved={config.tone?.frequencyItemId} options={toneOptions}/>
          <label>Частота (Гц) <input name="frequency" type="number" min={20} max={12000} step="any" required defaultValue={(config.tone??defaultTone).frequency}/></label>
          <ToneSource name="volumeItemId" label="Джерело гучності" saved={config.tone?.volumeItemId} options={toneOptions}/>
          <label>Гучність (0–1) <input name="volume" type="number" min={0} max={1} step="any" required defaultValue={(config.tone??defaultTone).volume}/></label>
          <label>Тривалість (с) <input name="duration" type="number" min={0.02} max={10} step="any" required defaultValue={(config.tone??defaultTone).duration}/></label>
          <p>Числові поля частоти й гучності діють, коли відповідне джерело — «Число».</p>
          <button disabled={busy}>Застосувати тон</button>
        </form>
        <button type="button" disabled={busy&&!view.tone} onClick={()=>{void controller.current?.toggleTone();}}>{view.tone?'Вимкнути звук':'Відтворити тон'}</button>
      </section></>}
    </details>
    {(error||errors.length>0)&&<div role="alert">{error&&<p>{error}</p>}{errors.map(([key,message])=><p key={key}>{key==='ticker'?'Ticker: ':key==='tone'?'Тон: ':key.startsWith('action:')?`${config.actions.find(a=>`action:${a.id}`===key)?.label??'Дія'}: `:'Анімація: '}{message}</p>)}</div>}
  </section>;
}

function ToneSource({name,label,saved,options}:{
  name:string;label:string;saved?:string;options:readonly {id:string;title:string}[];
}){
  const [selected,setSelected]=useState(saved??'');
  const labelId=useId();
  return <label><span id={labelId}>{label}</span><select aria-labelledby={labelId} name={name} value={selected} onChange={e=>setSelected(e.currentTarget.value)}>
    <option value="">Число</option>
    {selected&&!options.some(row=>row.id===selected)&&<option value={selected}>Рядок недоступний</option>}
    {options.map(row=><option key={row.id} value={row.id}>{row.title}</option>)}
  </select></label>;
}

function ActionEditor({action,rows,busy,group,save,remove,run,clickOptions}:{
  action:Action;rows:readonly {id:string;title:string;target:boolean}[];busy:boolean;group:string;save:(next:Action)=>void;remove:()=>void;run:()=>void;
  clickOptions:readonly ClickOption[];
}){
  const [label,setLabel]=useState(action.label),[assignments,setAssignments]=useState<readonly Assignment[]>(action.assignments);
  const [clickSource,setClickSource]=useState(action.clickSource);
  const [localError,setLocalError]=useState(''),[expanded,setExpanded]=useState(false);
  const revision=JSON.stringify(action);
  const applied=useRef(revision);
  useEffect(()=>{
    if(applied.current===revision)return;
    applied.current=revision;setLabel(action.label);setAssignments(action.assignments);setClickSource(action.clickSource);setLocalError('');
  },[action,revision]);
  const targets=expanded?rows.filter(row=>row.target):[];
  function update(index:number,patch:Partial<Assignment>){setAssignments(old=>old.map((a,i)=>i===index?{...a,...patch}:a));}
  return <div className="interaction-action">
    <details name={group} onToggle={event=>setExpanded(event.currentTarget.open)}>
      <summary>Редагувати: {action.label}</summary>
      {expanded&&<><label>Назва дії <input maxLength={100} value={label} onChange={e=>setLabel(e.currentTarget.value)}/></label>
      <label>Натискання на графіку <select value={clickSource?.id??''} onChange={e=>setClickSource(clickOptions.find(option=>option.source.id===e.currentTarget.value)?.source)}>
        <option value="">Без прив’язки</option>
        {clickSource&&!clickOptions.some(option=>option.source.id===clickSource.id)&&<option value={clickSource.id}>Джерело зараз недоступне</option>}
        {clickOptions.map(({source,title})=><option value={source.id} key={source.id}>{title}</option>)}
      </select></label>
      <p>Одна дія на об’єкт. Якщо прив’язані об’єкти перекриваються, спрацьовує верхній.</p>
      {assignments.map((a,i)=><fieldset key={i}>
        <legend>Присвоєння {i+1}</legend>
        <label>Ціль <select aria-label="Ціль" value={a.targetId??''} onChange={e=>update(i,{targetId:e.currentTarget.value||null})}>
          <option value="">Оберіть слайдер</option>
          {a.targetId&&!targets.some(row=>row.id===a.targetId)&&<option value={a.targetId}>Ціль відсутня</option>}
          {targets.map(row=><option value={row.id} key={row.id}>{row.title}</option>)}
        </select></label>
        <label>Операція <select value={a.operation} onChange={e=>update(i,{operation:e.currentTarget.value as Assignment['operation']})}>
          <option value="set">Присвоїти</option><option value="add">Додати</option><option value="multiply">Помножити</option>
        </select></label>
        <label>Операнд <select value={'itemId' in a.operand?a.operand.itemId:''} onChange={e=>update(i,{operand:e.currentTarget.value?{itemId:e.currentTarget.value}:{value:1}})}>
          <option value="">Число</option>
          {'itemId' in a.operand&&!rows.some(row=>row.id===(a.operand as {itemId:string}).itemId)&&<option value={a.operand.itemId}>Рядок відсутній</option>}
          {rows.map(row=><option value={row.id} key={row.id}>{row.title}</option>)}
        </select></label>
        {'value' in a.operand&&<label>Числовий операнд <input type="number" step="any" value={Number.isNaN(a.operand.value)?'':a.operand.value} onChange={e=>update(i,{operand:{value:e.currentTarget.valueAsNumber}})}/></label>}
        <button type="button" onClick={()=>setAssignments(old=>old.filter((_,index)=>index!==i))}>Прибрати присвоєння {i+1}</button>
      </fieldset>)}
      <button type="button" disabled={assignments.length>=MAX_ASSIGNMENTS} onClick={()=>setAssignments(old=>[...old,{targetId:null,operation:'add',operand:{value:1}}])}>Додати присвоєння</button>
      <button type="button" disabled={busy} onClick={()=>{
        if(assignments.some(a=>'value' in a.operand&&!Number.isFinite(a.operand.value))){setLocalError('Введіть скінченний числовий операнд.');return;}
        setLocalError('');save({id:action.id,label,assignments,...(clickSource?{clickSource}:{})});
      }}>Застосувати дію</button>
      <button type="button" disabled={busy} onClick={remove}>Видалити дію</button>
      {localError&&<p role="alert">{localError}</p>}</>}
    </details>
    <button type="button" disabled={busy} onClick={run}>{`Виконати: ${action.label}`}</button>
  </div>;
}
