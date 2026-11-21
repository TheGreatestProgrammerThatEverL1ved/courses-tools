import {copyShuffleOrders,shuffleOrdersLength,remapShuffleOrders} from '../../math/shuffle-orders.ts';
import type {ShuffleOrders} from '../../math/shuffle-orders.ts';
import {copyRandomSamples,randomSamplesLength} from '../../math/analysis/random-state.ts';
import type {RandomSamples} from '../../math/analysis/random-state.ts';
import {copyPresentationSources,presentationSourceLength} from '../../plot/presentation/model.ts';
import type {PresentationSources} from '../../plot/presentation/model.ts';
import {createUuid} from '../../ids.ts';
import {normalizeSymbol} from '../../math/symbols.ts';
import {REAL_LIMITS} from '../../math/contract.ts';
import {DOCUMENT_LIMITS} from '../limits.ts';
import {copyCurveStyle,copyPointStyle,defaultCurveStyle,defaultPointStyle} from '../../plot/styles.ts';
import type {CurveStyle,PointStyle} from '../../plot/styles.ts';
import {TABLE_LIMITS} from './row-contract.ts';

export interface TableCell {readonly id:string;readonly source:string;readonly preStatistics?:true}
export interface TableColumn {
 readonly preStatistics?:true;
 readonly presentation?:PresentationSources;
 readonly id:string;readonly plotId:string;readonly symbol:string;
 /** null selects authored cells; their drafts survive a temporary formula. */
 readonly formula:string|null;readonly cells:readonly TableCell[];
 readonly visible:boolean;readonly connectPoints:boolean;
 readonly curveStyle:CurveStyle;readonly pointStyle:PointStyle;
}
export interface TableItem {
 readonly shuffleOrders?:readonly {readonly rowId:string;readonly orders:ShuffleOrders}[];
 readonly randomSamples?:readonly {readonly rowId:string;readonly samples:RandomSamples}[];
 readonly kind:'table';readonly id:string;readonly parentId:string|null;
 readonly rowIds:readonly string[];readonly columns:readonly TableColumn[];
}
const token=(v:unknown):v is string=>typeof v==='string'&&!!v.trim()&&v.length<=128;
function fields(v:unknown,keys:readonly string[],optional:readonly string[]=[]):Record<string,unknown>{
 if(!v||typeof v!=='object'||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))throw Error('Некоректна таблиця.');
 const ds=Object.getOwnPropertyDescriptors(v);if(Reflect.ownKeys(ds).some(k=>typeof k!=='string'||!keys.includes(k)&&!optional.includes(k)||!('value'in ds[k]))||keys.some(k=>!ds[k]))throw Error('Некоректні поля таблиці.');
 return v as Record<string,unknown>;
}
function array(v:unknown,max:number):readonly unknown[]{
 if(!Array.isArray(v)||Object.getPrototypeOf(v)!==Array.prototype||v.length>max||Reflect.ownKeys(v).length!==v.length+1)throw Error('Некоректний масив таблиці.');
 for(let i=0;i<v.length;i++){const d=Object.getOwnPropertyDescriptor(v,String(i));if(!d||!('value'in d))throw Error('Некоректний елемент таблиці.');}return v;
}
export function tableEntityIds(table:TableItem):readonly string[]{return [table.id,...table.rowIds,...table.columns.flatMap(c=>[c.id,c.plotId,...c.cells.map(cell=>cell.id)])];}
function tableRowOwners(columns:TableItem['columns']):ReadonlySet<string>{
 return new Set(columns.flatMap(c=>[c.id,c.plotId,...c.cells.map(cell=>cell.id)]));
}
export function tableSourceLength(table:TableItem):number{
 return (table.shuffleOrders?.reduce((sum,entry)=>sum+entry.rowId.length+shuffleOrdersLength(entry.orders),0)??0)
  +(table.randomSamples?.reduce((sum,entry)=>sum+entry.rowId.length+randomSamplesLength(entry.samples),0)??0)
  +table.columns.reduce((sum,c)=>sum+presentationSourceLength(c.presentation)+c.symbol.length+(c.formula?.length??0)+c.cells.reduce((n,cell)=>n+cell.source.length,0),0);
}
const ownedTables=new WeakSet<TableItem>();
export function copyTable(input:unknown):TableItem{
 if(ownedTables.has(input as TableItem))return input as TableItem;
 const t=fields(input,['kind','id','parentId','rowIds','columns'],['shuffleOrders','randomSamples']);if(t.kind!=='table'||!token(t.id)||t.parentId!==null&&!token(t.parentId))throw Error('Некоректний власник таблиці.');
 const rowIds=array(t.rowIds,TABLE_LIMITS.maxRows).map(id=>{if(!token(id))throw Error('Некоректний ID рядка таблиці.');return id;});
 const columns=array(t.columns,TABLE_LIMITS.maxColumnsPerTable).map(raw=>{
   const c=fields(raw,['id','plotId','symbol','formula','cells','visible','connectPoints','curveStyle','pointStyle'],['presentation','preStatistics']);
   if(Object.hasOwn(c,'preStatistics')&&c.preStatistics!==true)throw Error('Некоректний статистичний профіль стовпця.');
  if(!token(c.id)||!token(c.plotId)||typeof c.symbol!=='string'||normalizeSymbol(c.symbol)!==c.symbol||['x','y','t','r','theta','width','height','Pi','ExponentialE','ImaginaryUnit','True','False'].includes(c.symbol))throw Error('Стовпець потребує імені змінної, наприклад x_1.');
  if(c.formula!==null&&(typeof c.formula!=='string'||c.formula.length>REAL_LIMITS.maxSourceLength)||typeof c.visible!=='boolean'||typeof c.connectPoints!=='boolean')throw Error('Некоректна формула або стиль стовпця.');
   const cells=array(c.cells,TABLE_LIMITS.maxRows).map(raw=>{const cell=fields(raw,['id','source'],['preStatistics']);if(!token(cell.id)||typeof cell.source!=='string'||cell.source.length>REAL_LIMITS.maxSourceLength||Object.hasOwn(cell,'preStatistics')&&cell.preStatistics!==true)throw Error('Некоректна комірка таблиці.');return Object.freeze({id:cell.id,source:cell.source,...(cell.preStatistics?{preStatistics:true as const}:{})});});
  if(cells.length!==rowIds.length)throw Error('Стовпці мають однакові рядки.');
   return Object.freeze({...(c.presentation===undefined?{}:{presentation:copyPresentationSources(c.presentation)}),...(c.preStatistics?{preStatistics:true as const}:{}),id:c.id,plotId:c.plotId,symbol:c.symbol,formula:c.formula as string|null,cells:Object.freeze(cells),visible:c.visible,connectPoints:c.connectPoints,curveStyle:copyCurveStyle(c.curveStyle as CurveStyle),pointStyle:copyPointStyle(c.pointStyle as PointStyle)});
 });
 if(!rowIds.length||columns.length<2||rowIds.length*columns.length>TABLE_LIMITS.maxCells)throw Error('Таблиця потребує щонайменше двох стовпців і одного рядка в межах 4096 комірок.');
 const owners=tableRowOwners(columns);
 const shuffleOrders=t.shuffleOrders===undefined?undefined:array(t.shuffleOrders,TABLE_LIMITS.maxCells+TABLE_LIMITS.maxColumnsPerTable*2).map(raw=>{const entry=fields(raw,['rowId','orders']);if(typeof entry.rowId!=='string'||!owners.has(entry.rowId))throw Error('Джерело перестановки не належить таблиці.');return Object.freeze({rowId:entry.rowId,orders:copyShuffleOrders(entry.orders)});});
 if(shuffleOrders&&new Set(shuffleOrders.map(entry=>entry.rowId)).size!==shuffleOrders.length)throw Error('Повторний власник перестановки таблиці.');
 const seen=new Set<string>();let sampleUnits=0;
 const randomSamples=t.randomSamples===undefined?undefined:array(t.randomSamples,owners.size).flatMap(raw=>{
  const {rowId,samples:rawSamples}=fields(raw,['rowId','samples']);
  if(typeof rowId!=='string'||!owners.has(rowId)||seen.has(rowId))throw Error('Чужий або повторний власник випадкової вибірки таблиці.');
  seen.add(rowId);const samples=copyRandomSamples(rawSamples);
  if(samples.length&&(sampleUnits+=rowId.length+randomSamplesLength(samples))>DOCUMENT_LIMITS.maxTotalSourceLength)throw Error('Випадкові вибірки таблиці перевищують бюджет документа.');
  return samples.length?[Object.freeze({rowId,samples})]:[];
 }).sort((a,b)=>a.rowId<b.rowId?-1:a.rowId>b.rowId?1:0);
 const table=Object.freeze({...(shuffleOrders?.length?{shuffleOrders:Object.freeze(shuffleOrders)}:{}),...(randomSamples?.length?{randomSamples:Object.freeze(randomSamples)}:{}),kind:'table' as const,id:t.id,parentId:t.parentId as string|null,rowIds:Object.freeze(rowIds),columns:Object.freeze(columns)}),ids=tableEntityIds(table);
 if(new Set(ids).size!==ids.length||new Set(columns.map(c=>c.symbol)).size!==columns.length)throw Error('Повторний ID або ім’я стовпця таблиці.');ownedTables.add(table);return table;
}
/** Trusted editor operation: retiring a row/column also retires only its saved
 * outcomes. The public copyTable still rejects foreign manifest owners. */
export function copyEditedTable(table:TableItem):TableItem{
 const owners=tableRowOwners(table.columns);
 return copyTable({...table,...(table.shuffleOrders?{shuffleOrders:table.shuffleOrders.filter(entry=>owners.has(entry.rowId))}:{}),
  ...(table.randomSamples?{randomSamples:table.randomSamples.filter(entry=>owners.has(entry.rowId))}:{})});
}
export function createTableColumn(symbol:string,rowIds:readonly string[]):TableColumn{return {id:createUuid(),plotId:createUuid(),symbol,formula:null,cells:rowIds.map(()=>({id:createUuid(),source:''})),visible:true,connectPoints:false,curveStyle:defaultCurveStyle,pointStyle:defaultPointStyle};}
export function createTable(symbols:readonly string[]=['x_1','y_1'],count=5,parentId:string|null=null):TableItem{
 if(!Number.isSafeInteger(count)||count<1||count>TABLE_LIMITS.maxRows)throw Error('Некоректна кількість рядків таблиці.');const rowIds=Array.from({length:count},()=>createUuid());
 return copyTable({kind:'table',id:createUuid(),parentId,rowIds,columns:symbols.map(symbol=>createTableColumn(symbol,rowIds))});
}
export function duplicateTable(table:TableItem,id=createUuid(),parentId=table.parentId):TableItem{
 const ids=new Map<string,string>([[table.id,id],...tableEntityIds(table).filter(old=>old!==table.id).map(old=>[old,createUuid()] as [string,string])]);
 return copyTable({...table,id,parentId,rowIds:table.rowIds.map(old=>ids.get(old)!),columns:table.columns.map(c=>({...c,id:ids.get(c.id)!,plotId:ids.get(c.plotId)!,cells:c.cells.map(cell=>({...cell,id:ids.get(cell.id)!}))})),...(table.shuffleOrders?{shuffleOrders:table.shuffleOrders.map(entry=>({rowId:ids.get(entry.rowId)!,orders:remapShuffleOrders(entry.orders,ids)}))}:{}),
  ...(table.randomSamples?{randomSamples:table.randomSamples.map(entry=>({rowId:ids.get(entry.rowId)!,samples:entry.samples}))}:{})});
}
