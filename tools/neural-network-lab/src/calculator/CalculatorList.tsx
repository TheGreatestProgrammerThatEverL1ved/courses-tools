import {tableFromExpression} from './tables/from-expression.ts';
import {PresentationControls} from './PresentationControls.tsx';
import {colorHex} from '../math/colors.ts';
import {tableClipboard} from './tables/clipboard.ts';
import {TableEditor} from './tables/TableEditor.tsx';
import {createTable} from './tables/model.ts';
import {availableTableSymbols,parseTablePaste,pasteTable} from './tables/edit.ts';
import {rowsWithShuffle} from './shuffle-rows.ts';
import {ShuffleControl} from './ShuffleControl.tsx';
import type {ReadShuffleContext} from './shuffle-command.ts';
import {ListValues,listSummary} from './ListValues.tsx';
import { ParameterBoundsControls } from './ParameterBoundsControls.tsx';
import { ScalarHelp } from './ScalarHelp.tsx';
import { bindingExists, bindingLabel, neuronLabel } from '../network/bindings.ts';
import { useLayoutEffect, useRef, useState } from 'react';
import { createMathItem, createTextItem, requireItem } from '../state/index.ts';
import type { DocumentStore, StoreSnapshot, CalculatorItem, MathItem } from '../state/index.ts';
import type { PlotDisplay } from '../plot/session.ts';
import { ExpressionEditor } from './editor/ExpressionEditor.tsx';
import { ScalarSlider } from './ScalarSlider.tsx';
import { selectCanUndo, selectCanRedo } from '../state/index.ts';
import { FeatureSymbol } from '../ui/FeatureSymbol.tsx';
import { ReadonlyNumber } from '../ui/ReadonlyNumber.tsx';

export function CalculatorList({store,snapshot,calculation,readShuffleContext}:{store:DocumentStore;snapshot:StoreSnapshot;calculation?:PlotDisplay;readShuffleContext:ReadShuffleContext}){
  const [error,setError]=useState('');const items=snapshot.document.items,active=snapshot.session.selectedItemId;
  // Pending frames must retain the previous result's layout. A temporary status
  // line here would move a narrow page's plot and cancel its active gesture.
  const accepted=useRef<PlotDisplay|undefined>(undefined);
  useLayoutEffect(()=>{if(calculation?.phase!=='waiting')accepted.current=calculation;},[calculation]);
  const display=calculation?.phase==='waiting'?accepted.current:calculation;
  const rows=display?.calculation?.ok?display.calculation.value.rows:[];
  const results=new Map(rows.map(r=>[r.id,r])),shuffleRows=rowsWithShuffle(rows);
  function focus(id:string){requestAnimationFrame(()=>{const row=document.querySelector<HTMLElement>(`[data-item-id="${CSS.escape(id)}"]`);(row?.querySelector<HTMLElement>('math-field,textarea,.data-table-editor input')??row?.querySelector<HTMLElement>('.item-formula button,summary')??document.querySelector<HTMLElement>('[data-add-math]'))?.focus();});}
  function perform(action:()=>void){try{action();setError('');}catch(e){setError((e as Error).message);}}
  function add(kind:'math'|'folder'|'note'|'table',afterId?:string){perform(()=>{
    const parent=afterId?requireItem(store.getSnapshot().document,afterId).parentId:null;
    const item=kind==='math'?createMathItem('',undefined,parent):kind==='table'?createTable(availableTableSymbols(store.getSnapshot().document.items,2),5,parent):createTextItem(kind,'',parent);
    store.dispatch({type:'add-items',items:[item],afterId});store.selectItem(item.id);focus(item.id);
  });}
  function paste(id:string,sources:readonly string[]){
    const current=store.getSnapshot().document,original=requireItem(current,id);if(original.kind!=='math')throw Error('Потрібний математичний рядок.');
    const candidates=sources.map(source=>createMathItem(source,undefined,original.parentId));
    if(!original.source.trim()){
      store.dispatch({type:'batch',commands:[{type:'update-item',id,patch:{source:candidates[0].source}},
        ...(candidates.length>1?[{type:'add-items' as const,items:candidates.slice(1),afterId:id}]:[])]});focus(id);
    }else {store.dispatch({type:'add-items',items:candidates,afterId:id});store.selectItem(candidates[0].id);focus(candidates[0].id);}
  }
  function pasteData(id:string,text:string):boolean{
    const current=store.getSnapshot().document,original=requireItem(current,id);if(original.kind!=='math'||original.source.trim())return false;
    const data=parseTablePaste(text);if(!data)return false;
    const table=pasteTable(createTable(availableTableSymbols(current.items,Math.max(2,data[0].length)),Math.max(1,data.length),original.parentId),data,0,0);
    store.dispatch({type:'batch',commands:[{type:'add-items',items:[table],afterId:id},{type:'delete-item',id}]});store.selectItem(table.id);focus(table.id);return true;
  }
  function expressionTable(item:MathItem){perform(()=>{
    const current=store.getSnapshot(),row=results.get(item.id);
    if(calculation?.phase==='waiting'||current.history.transactionActive||current.document.items.find(i=>i.id===item.id)!==item||JSON.stringify(current.versions)!==JSON.stringify(snapshot.versions)||!row)throw Error('Вираз змінився; повторіть дію після обчислення.');
    const table=tableFromExpression(item,row,current.document.items);
    store.dispatch({type:'add-items',items:[table],afterId:item.id});store.selectItem(table.id);focus(table.id);
  });}
  function remove(id:string){perform(()=>{const before=store.getSnapshot().document.items,index=before.findIndex(i=>i.id===id);
    store.dispatch({type:'delete-item',id});const remaining=store.getSnapshot().document.items,next=remaining[Math.min(index,remaining.length-1)];store.selectItem(next?.id??null);focus(next?.id??'');
  });}
  function duplicate(id:string){perform(()=>{const old=new Set(store.getSnapshot().document.items.map(i=>i.id));store.dispatch({type:'duplicate-item',id});
    const next=store.getSnapshot().document.items.find(i=>!old.has(i.id));if(next){store.selectItem(next.id);focus(next.id);}
  });}
  function move(id:string,delta:number){perform(()=>{const order=store.getSnapshot().document.items.map(i=>i.id),at=order.indexOf(id),to=at+delta;
    if(to<0||to>=order.length)return;[order[at],order[to]]=[order[to],order[at]];store.dispatch({type:'reorder-items',ids:order});
  });}
  async function copy(item:CalculatorItem){try{await navigator.clipboard.writeText(item.kind==='math'?item.source:item.kind==='table'?tableClipboard(item,rows):item.text);setError('Скопійовано.');}catch{setError('Не вдалося скопіювати. Виділіть текст і скористайтеся Ctrl+C.');}}
  const byId=new Map(items.map(i=>[i.id,i]));
  function ancestors(item:CalculatorItem){let depth=0,hidden=false,parent=item.parentId;while(parent){const p=byId.get(parent);if(!p||p.kind!=='folder')break;depth++;hidden ||=p.collapsed;parent=p.parentId;}return {depth,hidden};}
  let mathIndex=0;
  return <div className="calculator-list">
    <div className="item-toolbar">
      <button type="button" data-add-math disabled={snapshot.history.transactionActive} onClick={()=>add('math')}>Додати вираз</button>
      <button type="button" disabled={snapshot.history.transactionActive} onClick={()=>add('table')}>Додати таблицю</button>
      <button type="button" disabled={snapshot.history.transactionActive} onClick={()=>add('folder')}>Додати папку</button>
      <button type="button" disabled={snapshot.history.transactionActive} onClick={()=>add('note')}>Додати нотатку</button>
      <button type="button" aria-label="Скасувати зміну списку" disabled={!selectCanUndo(snapshot)} onClick={()=>store.undo()}>↶</button>
      <button type="button" aria-label="Повторити зміну списку" disabled={!selectCanRedo(snapshot)} onClick={()=>store.redo()}>↷</button>
    </div>
    <details className="calculator-help"><summary aria-label="Введення й керування" title="Введення й керування">?</summary><p>Введіть формулу, наприклад f(x)=x^2. Enter завершує ввід; Ctrl+Enter додає рядок; Esc виходить; Tab переходить далі. Спільні змінні та функції доступні в усіх рядках. Кольоровий кружок перемикає рисунок, ⋯ відкриває дії рядка. Для fit і стилів оберіть формулу.</p></details>
    <ScalarHelp/>
    {items.map((item,index)=>{
      const {depth,hidden}=ancestors(item),number=item.kind==='math'?mathIndex++:0,result=results.get(item.id),plotError=display?.plotErrors?.[item.id];
      return <section key={item.id} data-item-id={item.id} data-item-kind={item.kind} data-selected={active===item.id} hidden={hidden}
        style={{marginInlineStart:depth*12}} className="calculator-item" aria-label={item.kind==='math'?`Рядок ${number+1}`:item.kind==='table'?'Таблиця':item.kind==='folder'?'Папка':'Нотатка'}
        onFocusCapture={()=>{if(store.getSnapshot().session.selectedItemId!==item.id)store.selectItem(item.id);}}>
        <details className="item-menu">
          <summary aria-label={`Дії ${item.kind==='math'?`рядка ${number+1}`:item.kind==='table'?'таблиці':item.kind==='folder'?'папки':'нотатки'}`} title="Дії рядка" onClick={event=>{if(snapshot.history.transactionActive)event.preventDefault();}}>⋯</summary>
          <div className="item-menu-content">
        {item.kind==='math'&&<fieldset className="row-colors" disabled={snapshot.history.transactionActive}>
          <legend>Колір рядка {number+1}</legend>
          {(['curve','point'] as const).map(kind=>{
            const style=kind==='curve'?item.curveStyle:item.pointStyle;
            const name=kind==='curve'?'лінії':'точки';
            return <div key={kind}><label>Колір {name}<input type="color" aria-label={`Колір ${name} рядка ${number+1}`} value={style.color==='theme'?'#c74440':style.color}
              onChange={event=>perform(()=>{store.dispatch(kind==='curve'?{type:'set-curve-style',id:item.id,style:{...item.curveStyle,color:event.target.value as `#${string}`}}:{type:'set-point-style',id:item.id,style:{...item.pointStyle,color:event.target.value as `#${string}`}});})} /></label>
              <button type="button" aria-label={`Колір ${name} із теми рядка ${number+1}`} aria-pressed={style.color==='theme'} onClick={()=>perform(()=>{store.dispatch(kind==='curve'?{type:'set-curve-style',id:item.id,style:{...item.curveStyle,color:'theme'}}:{type:'set-point-style',id:item.id,style:{...item.pointStyle,color:'theme'}});})}>Із теми</button></div>;
          })}
        </fieldset>}
        <div className="item-actions">
          <button type="button" aria-pressed={active===item.id} onClick={()=>store.selectItem(item.id)}>Обрати {item.kind==='math'?`рядок ${number+1}`:item.kind==='table'?'таблицю':item.kind==='folder'?'папку':'нотатку'}</button>
          <button type="button" disabled={snapshot.history.transactionActive} aria-label="Дублювати item" onClick={()=>duplicate(item.id)}>⧉</button>
          <button type="button" aria-label="Копіювати item" disabled={item.kind==='table'&&calculation?.phase==='waiting'} onClick={()=>{void copy(item);}}>Копія</button>
          <button type="button" disabled={snapshot.history.transactionActive||index===0} aria-label="Перемістити item вище" onClick={()=>move(item.id,-1)}>↑</button>
          <button type="button" disabled={snapshot.history.transactionActive||index===items.length-1} aria-label="Перемістити item нижче" onClick={()=>move(item.id,1)}>↓</button>
          <button type="button" disabled={snapshot.history.transactionActive} aria-label="Видалити item" onClick={()=>remove(item.id)}>×</button>
        </div>
        <label className="item-parent">Папка item<select aria-label="Папка item" value={item.parentId??''} disabled={snapshot.history.transactionActive}
          onChange={event=>perform(()=>{store.dispatch({type:'update-item',id:item.id,patch:{parentId:event.target.value||null}});})}>
          <option value="">Поза папками</option>{items.filter(i=>i.kind==='folder'&&i.id!==item.id).map(folder=><option key={folder.id} value={folder.id}>{folder.kind==='folder'?folder.text||'Без назви':''}</option>)}
        </select></label>
          {item.kind==='math'&&item.binding&&<div className="linked-expression">
            <p>Жива формула мережі. Редагуйте параметри в пульті.</p>
            {item.binding.parameterId&&<p data-parameter-slice>Параметричний зріз: {snapshot.document.network&&bindingExists(snapshot.document.network,item.binding)?bindingLabel(snapshot.document.network,item.binding):'missing-source'}. Входи й інші параметри — поточні значення моделі. {item.binding.quantity==='loss'&&`Targets: ${item.binding.targets.map(t=>`${snapshot.document.network?neuronLabel(snapshot.document.network,t.neuronId):t.neuronId} = ${t.value}`).join('; ')}. MSE = середнє квадратів помилок усіх виходів.`}</p>}
            <details><summary>Ідентифікатори джерела</summary>Мережа {item.binding.networkId}; {item.binding.quantity==='loss'?'MSE всіх виходів':`нейрон ${item.binding.neuronId}`} {item.binding.parameterId&&`· параметр ${item.binding.parameterId}`}</details>
            <output data-linked-formula={item.id}>{calculation?.phase==='waiting'?'Оновлюється — попередня формула: ':''}{calculation?.network?.formulas[item.id]??'Очікування формули…'}</output>
            <button type="button" disabled={snapshot.history.transactionActive} onClick={()=>perform(()=>{store.dispatch({type:'copy-linked',id:item.id});})}>Створити незалежну копію</button>
          </div>}
          </div>
        </details>
        {item.kind==='math'?<>
          <div className="item-formula">
            <button type="button" className="row-visibility" aria-label={`Показувати рядок ${number+1} на графіку`} aria-pressed={item.visible} title={item.visible?'Приховати рисунок':'Показати рисунок'}
              style={{color:(result?.result.ok&&result.result.value.kind==='point'?item.pointStyle.color:item.curveStyle.color)==='theme'?'var(--color-focus)':result?.result.ok&&result.result.value.kind==='point'?item.pointStyle.color:item.curveStyle.color}}
              disabled={snapshot.history.transactionActive} onClick={()=>perform(()=>{store.dispatch({type:'set-expression-visible',id:item.id,visible:!item.visible});})}>{item.visible?'●':'○'}</button>
            {item.featureBinding?<button type="button" className="linked-source" aria-label={`Жива характерна точка рядка ${number+1}`} title={item.featureBinding.symbol} onClick={()=>store.selectItem(item.id)}><span className="expression-number">{number+1}</span> <FeatureSymbol symbol={item.featureBinding.symbol} /> · {item.featureBinding.kind==='trace'?'точка кривої':item.featureBinding.kind==='root'?'нуль':item.featureBinding.kind==='intersection'?'перетин':item.featureBinding.kind==='minimum'?'мінімум':'максимум'} <span className="linked-badge">↗</span></button>:item.binding?<button type="button" className="linked-source" aria-label={`Жива формула рядка ${number+1}`} onClick={()=>store.selectItem(item.id)}>
              <span className="expression-number">{number+1}</span> {bindingExists(snapshot.document.network,item.binding)?bindingLabel(snapshot.document.network!,item.binding):'missing-source'} <span className="linked-badge">↗</span>
            </button>:<ExpressionEditor store={store} source={item.source} itemId={item.id} index={number} pasteData={text=>pasteData(item.id,text)} pasteMany={sources=>paste(item.id,sources)} addRow={()=>add('math',item.id)} />}
          </div>
          {result?.kind==='curve'&&(result.parameters.includes('t')||result.parameters.includes('theta'))&&<ParameterBoundsControls parameter={result.parameters.includes('theta')?'theta':'t'} store={store} item={item} disabled={snapshot.history.transactionActive} angle={snapshot.document.viewport.coordinates?.angle??'radians'}/>}
           <output className="row-result" data-result-id={item.id} data-error={!!plotError||result?.result.ok===false||display?.calculation?.ok===false||undefined}
             aria-live="polite" aria-busy={calculation?.phase==='waiting'} style={{visibility:calculation?.phase==='waiting'?'hidden':undefined}}>{!item.source.trim()?'':plotError?`${plotError.code}: ${plotError.message}`:result?result.result.ok?result.result.value.kind==='scalar'?<>= <ReadonlyNumber value={result.result.value.value} /></>:result.result.value.kind==='point'?<>(<ReadonlyNumber value={result.result.value.coordinates[0]} />, <ReadonlyNumber value={result.result.value.coordinates[1]} />)</>:result.result.value.kind==='color'?colorHex(result.result.value):result.result.value.kind==='list'?listSummary(result.result.value):result.result.value.kind==='polygon'?`Полігон: ${result.result.value.vertices.length} вершин${result.result.value.degenerate?' (вироджений)':''}`:item.binding?.parameterId&&display?.network?.points[item.id]?<>= <ReadonlyNumber value={display.network.points[item.id].coordinates[1]} /> при X = <ReadonlyNumber value={display.network.points[item.id].coordinates[0]} /></>:analysisSummary(result.result.value):`${result.result.diagnostic.code}: ${result.result.diagnostic.message}`:display?.calculation&&!display.calculation.ok?display.calculation.diagnostic.message:'Очікування обчислення…'}</output>
           {calculation?.phase!=='waiting'&&result?.result.ok&&result.result.value.kind==='regression'&&<RegressionResiduals value={result.result.value}/>}
           {calculation?.phase!=='waiting'&&result?.result.ok&&result.result.value.kind==='test-result'&&<TestDetails value={result.result.value}/>}
           {calculation?.phase!=='waiting'&&plotError?.reason==='complex-log-axis'&&result?.result.ok&&result.result.value.kind==='complex'&&<p>{analysisSummary(result.result.value)}</p>}
          {result&&!result.result.ok&&result.result.diagnostic.rowIds?.length?<p className="row-error" style={{visibility:calculation?.phase==='waiting'?'hidden':undefined}}>Залежні/конфліктні рядки: {result.result.diagnostic.rowIds.map(id=>{const position=items.findIndex(i=>i.id===id);return position<0?id:position+1;}).join(', ')}</p>:null}
          {result?.result.ok&&result.result.value.kind==='list'&&<ListValues value={result.result.value} waiting={calculation?.phase==='waiting'}/>}
            {shuffleRows.has(item.id)&&(result?.kind!=='function'||!!item.presentation)&&<ShuffleControl store={store} rowId={item.id} viewport={calculation?.viewport} readContext={readShuffleContext} disabled={snapshot.history.transactionActive||calculation?.phase==='waiting'||calculation?.analysisPhase==='waiting'}/>}
            {!item.legacySyntax&&!item.preStatistics&&hasRandomSource(item.source)&&result?.kind!=='function'&&result?.kind!=='curve'&&<ShuffleControl kind="random" store={store} rowId={item.id} viewport={calculation?.viewport} readContext={readShuffleContext} disabled={snapshot.history.transactionActive||calculation?.phase==='waiting'||calculation?.analysisPhase==='waiting'||!result}/>}
          {result?.result.ok&&!item.binding&&(result.tableExpression||result.result.value.kind==='point'||result.result.value.kind==='list'&&result.result.value.elementType==='point')&&<button type="button" disabled={snapshot.history.transactionActive||calculation?.phase==='waiting'} onClick={()=>expressionTable(item)}>{result.result.value.kind==='point'||result.result.value.kind==='list'?'Скопіювати точки в таблицю':result.kind==='function'?'Створити таблицю функції':result.kind==='variable'?'Створити таблицю змінної':'Створити таблицю копії формули'}</button>}
          <PresentationControls key={item.id+':presentation:'+snapshot.versions.documentEpoch} sources={item.presentation} results={result?.presentationResult} waiting={calculation?.phase==='waiting'} epoch={snapshot.versions.documentEpoch} disabled={snapshot.history.transactionActive} change={sources=>perform(()=>{
            const current=store.getSnapshot(),live=current.document.items.find(i=>i.id===item.id);
            if(current.versions.documentEpoch!==snapshot.versions.documentEpoch||current.history.transactionActive||live?.kind!=='math'||live!==item)throw Error('Рядок змінився; повторіть дію в актуальному документі.');
            store.dispatch({type:'set-presentation',id:item.id,sources});
          })}/>
          <ScalarSlider item={item as MathItem} store={store} snapshot={snapshot} result={result} current={calculation?.phase!=='waiting'} />
        </>:item.kind==='table'?<TableEditor store={store} table={item} rows={rows} waiting={calculation?.phase==='waiting'} readShuffleContext={readShuffleContext} viewport={calculation?.viewport} analysisWaiting={calculation?.analysisPhase==='waiting'} disabled={snapshot.history.transactionActive} epoch={snapshot.versions.documentEpoch}/>:<>
          <label>{item.kind==='folder'?'Назва папки':'Текст нотатки'}<textarea value={item.text} disabled={snapshot.history.transactionActive}
            onChange={event=>perform(()=>{store.dispatch({type:'update-item',id:item.id,patch:{text:event.target.value}});})} /></label>
          {item.kind==='folder'&&<button type="button" aria-expanded={!item.collapsed} disabled={snapshot.history.transactionActive}
            // Selecting a folder removes the math style footer and can clamp
            // the scroller between mouse down/up. Complete the click before
            // focusing/selecting its owner; native keyboard focus is unchanged.
            onMouseDown={event=>event.preventDefault()}
            onClick={event=>{perform(()=>{store.dispatch({type:'update-item',id:item.id,patch:{collapsed:!item.collapsed}});});event.currentTarget.focus();}}>{item.collapsed?'Розгорнути':'Згорнути'} папку</button>}
        </>}

      </section>;
    })}
    {error&&<p role="alert" className="expression-message">{error}</p>}
  </div>;
}
import {analysisSummary,RegressionResiduals,TestDetails} from './AnalysisValues.tsx';
import {hasRandomSource} from './syntax/statistical-source.ts';
