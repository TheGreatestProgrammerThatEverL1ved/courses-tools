import {ShuffleControl} from '../ShuffleControl.tsx';
import type {ReadShuffleContext} from '../shuffle-command.ts';
import type {PlotViewport} from '../../plot/sampling/contract.ts';
import {rowsWithShuffle} from '../shuffle-rows.ts';
import {hasRandomSource} from '../syntax/statistical-source.ts';
import {PresentationControls} from '../PresentationControls.tsx';
import {useEffect,useId,useRef,useState} from 'react';
import {isPanelFocusTarget} from '../../ui/panels/panel-focus.ts';
import type {DocumentStore} from '../../state/store.ts';
import type {EvaluatedRow} from '../dependencies.ts';
import {copyEditedTable as copyTable,createTableColumn} from './model.ts';
import type {TableItem,TableColumn} from './model.ts';
import {appendTableRow,availableTableSymbols,cellSource,parseTablePaste,pasteTable,reorderTableRows,removeTableRow} from './edit.ts';

/** A field keeps its typing draft until one blur/Enter command. External source
 * changes and document replacement revoke it; no deferred stale write. */
type PasteResult = false | 'rejected' | 'applied';
function Draft({value,epoch,label,disabled,commit,paste,diagnosticId}: {value:string;epoch:number;label:string;disabled:boolean;commit:(value:string)=>void;paste?:(text:string)=>PasteResult;diagnosticId?:string}){
 const [draft,setDraft]=useState<string|null>(null),pending=useRef<string|null>(null);
 function edit(next:string|null){pending.current=next;setDraft(next);}
 useEffect(()=>{pending.current=null;setDraft(null);},[value,epoch]);
 function finish(){
  const next=pending.current;
  // Consume synchronously: a following blur must not repeat an Enter. On
  // refusal or a normalized no-op, redisplay the committed value and error.
  if(next===null)return;
  edit(null);
  if(!disabled&&next!==value)commit(next);
 }
 return <input value={draft??value} aria-label={label} aria-describedby={diagnosticId} aria-invalid={diagnosticId?true:undefined} disabled={disabled} autoComplete="off" spellCheck={false}
   onChange={e=>edit(e.target.value)} onBlur={e=>{if(!isPanelFocusTarget(e.relatedTarget))finish();}}
  onKeyDown={e=>{
   if(e.nativeEvent.isComposing||e.keyCode===229)return;
   if(e.key==='Enter'){e.preventDefault();finish();}
   if(e.key==='Escape'){e.preventDefault();edit(null);}
  }}
  onPaste={e=>{
   const result=paste?.(e.clipboardData.getData('text/plain'));
   if(result)e.preventDefault();
   if(result==='applied')edit(null);
  }}/>;
}
export function TableEditor({store,table,rows,waiting,disabled,epoch,readShuffleContext,viewport,analysisWaiting}:{store:DocumentStore;table:TableItem;rows:readonly EvaluatedRow[];waiting:boolean;disabled:boolean;epoch:number;readShuffleContext:ReadShuffleContext;viewport?:PlotViewport;analysisWaiting:boolean}){
 const [error,setError]=useState(''),errorPrefix=useId(),byId=new Map(rows.map(r=>[r.id,r])),shuffle=rowsWithShuffle(rows);
 const length=Math.max(table.rowIds.length,...table.columns.map(c=>{const r=byId.get(c.id)?.result;return r?.ok&&r.value.kind==='list'?r.value.slots?.length??r.value.values.length:0;})),rowIds=Array.from({length},(_,i)=>table.rowIds[i]??'virtual/'+i);
 function change(edit:(t:TableItem)=>TableItem){try{
  const s=store.getSnapshot(),current=s.document.items.find(i=>i.id===table.id);
  if(s.versions.documentEpoch!==epoch||current!==table||s.history.transactionActive||current?.kind!=='table')throw Error('Таблиця змінилася; повторіть дію в актуальному документі.');
   store.dispatch({type:'set-table',table:edit(table)});setError('');return true;
  }catch(e){setError((e as Error).message);return false;}}
 const column=(id:string,patch:Partial<TableColumn>)=>change(t=>copyTable({...t,columns:t.columns.map(c=>c.id===id?{...c,...patch}:c)}));
 function paste(text:string,row:number,col:number):PasteResult{try{
  const data=parseTablePaste(text);if(!data)return false;
  return change(t=>pasteTable(t,data,row,col,availableTableSymbols(store.getSnapshot().document.items,Math.max(0,col+data[0].length-t.columns.length))))?'applied':'rejected';
 }catch(e){setError((e as Error).message);return 'rejected';}}
 function moveRow(index:number,delta:number){change(t=>{const ids=[...t.rowIds],other=index+delta;[ids[index],ids[other]]=[ids[other],ids[index]];return reorderTableRows(t,ids);});}
 function moveColumn(index:number,delta:number){change(t=>{const columns=[...t.columns],other=index+delta;[columns[index],columns[other]]=[columns[other],columns[index]];return copyTable({...t,columns});});}
 return <div className="data-table-editor" data-table-id={table.id}>
  <p className="table-help">Перший стовпець — X. Наступні — Y. Вставте прямокутник TSV/CSV у комірку. Формула стовпця використовує спільні змінні, функції та списки.</p>
  <div className="table-scroll"><table><caption>Таблиця даних</caption><thead><tr><th scope="col" aria-label="Рядок">№</th>{table.columns.map((c,i)=><th scope="col" key={c.id} data-column-id={c.id}>
   <Draft value={c.symbol} label={`Ім’я стовпця ${i+1}`} epoch={epoch} disabled={disabled} commit={symbol=>column(c.id,{symbol:symbol.trim()})}/>
   <label className="table-formula-toggle"><input type="checkbox" checked={c.formula!==null} disabled={disabled} onChange={e=>column(c.id,{formula:e.target.checked?'':null})}/>Формула</label>
   {c.formula!==null&&<Draft value={c.formula} label={`Формула ${c.symbol}`} epoch={epoch} disabled={disabled} commit={formula=>column(c.id,{formula:cellSource(formula)})}/>}
   <div className="table-column-actions"><button type="button" aria-label={`Стовпець ${c.symbol} ліворуч`} disabled={disabled||i===0} onClick={()=>moveColumn(i,-1)}>←</button><button type="button" aria-label={`Стовпець ${c.symbol} праворуч`} disabled={disabled||i===table.columns.length-1} onClick={()=>moveColumn(i,1)}>→</button><button type="button" aria-label={`Видалити стовпець ${c.symbol}`} disabled={disabled||table.columns.length<=2} onClick={()=>change(t=>copyTable({...t,columns:t.columns.filter(col=>col.id!==c.id)}))}>×</button></div>
   {i>0&&<div className="table-series-controls"><label><input type="checkbox" checked={c.visible} disabled={disabled} onChange={e=>column(c.id,{visible:e.target.checked})}/>Точки</label><label><input type="checkbox" checked={c.connectPoints} disabled={disabled} onChange={e=>column(c.id,{connectPoints:e.target.checked})}/>З’єднати</label><input type="color" aria-label={`Колір ${c.symbol}`} value={c.pointStyle.color==='theme'?'#c74440':c.pointStyle.color} disabled={disabled} onChange={e=>column(c.id,{pointStyle:{...c.pointStyle,color:e.target.value as `#${string}`},curveStyle:{...c.curveStyle,color:e.target.value as `#${string}`}})}/></div>}
     {shuffle.has(c.id)&&<ShuffleControl store={store} rowId={c.id} viewport={viewport} readContext={readShuffleContext} disabled={disabled||waiting||analysisWaiting}/>}
     {c.formula&&hasRandomSource(c.formula)&&<ShuffleControl kind="random" store={store} rowId={c.id} viewport={viewport} readContext={readShuffleContext} disabled={disabled||waiting||analysisWaiting}/>}
    {i>0&&shuffle.has(c.plotId)&&<ShuffleControl store={store} rowId={c.plotId} viewport={viewport} readContext={readShuffleContext} disabled={disabled||waiting||analysisWaiting}/>}
   {i>0&&<PresentationControls sources={c.presentation} results={byId.get(c.plotId)?.presentationResult} waiting={waiting} epoch={epoch} disabled={disabled} change={presentation=>column(c.id,{presentation})}/>}
  </th>)}</tr></thead><tbody>{rowIds.map((rowId,j)=><tr key={rowId} data-table-row-id={rowId}><th scope="row"><span>{j+1}</span><details className="table-row-menu"><summary aria-label={`Дії рядка ${j+1} таблиці`}>⋯</summary><div className="table-row-actions"><button type="button" aria-label={`Рядок ${j+1} вище`} disabled={disabled||j===0||j>=table.rowIds.length} onClick={()=>moveRow(j,-1)}>↑</button><button type="button" aria-label={`Рядок ${j+1} нижче`} disabled={disabled||j>=table.rowIds.length-1} onClick={()=>moveRow(j,1)}>↓</button><button type="button" aria-label={`Видалити рядок ${j+1}`} disabled={disabled||table.rowIds.length===1||j>=table.rowIds.length} onClick={()=>change(t=>removeTableRow(t,rowId))}>×</button></div></details></th>{table.columns.map((c,i)=>{
   const result=byId.get(c.id)?.result,cell=c.cells[j],own=cell?byId.get(cell.id)?.result:undefined,list=result?.ok&&result.value.kind==='list'?result.value:undefined,k=list?.slots?.positions.indexOf(j)??-1;
    const diagnostic=waiting?undefined:c.formula===null?(cell?.source.trim()&&own&&!own.ok?own.diagnostic:undefined):result&&!result.ok?result.diagnostic:list?.slots?.errors?.find(e=>e.position===j)?.diagnostic;
    const diagnosticId=diagnostic?`${errorPrefix}-${j}-${i}`:undefined;
     return <td key={cell?.id??c.id} data-table-cell-id={cell?.id}>{c.formula===null&&cell?<><Draft value={cell.source} label={`Комірка ${c.symbol}, рядок ${j+1}`} epoch={epoch} disabled={disabled} diagnosticId={diagnosticId} commit={source=>column(c.id,{cells:c.cells.map(v=>v.id===cell.id?{...v,source:cellSource(source)}:v)})} paste={text=>paste(text,j,i)}/>{hasRandomSource(cell.source)&&<ShuffleControl kind="random" store={store} rowId={cell.id} viewport={viewport} readContext={readShuffleContext} disabled={disabled||waiting||analysisWaiting}/>}</>:<output aria-label={`Значення ${c.symbol}, рядок ${j+1}`} aria-busy={waiting} aria-describedby={diagnosticId}>{waiting?'…':k>=0?String(list?.values[k]):'—'}</output>}{diagnostic&&<span id={diagnosticId} className="table-cell-error" data-code={diagnostic.code} role="status">{diagnostic.message}</span>}</td>;
  })}</tr>)}</tbody></table></div>
  <div className="table-actions"><button type="button" disabled={disabled} onClick={()=>change(appendTableRow)}>Додати рядок таблиці</button><button type="button" disabled={disabled} onClick={()=>change(t=>copyTable({...t,columns:[...t.columns,createTableColumn(availableTableSymbols(store.getSnapshot().document.items,1)[0],t.rowIds)]}))}>Додати стовпець</button></div>
  {error&&<p className="row-error" role="alert">{error}</p>}
 </div>;
}
