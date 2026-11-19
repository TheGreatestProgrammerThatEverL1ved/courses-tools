import {createUuid} from '../../ids.ts';
import {DOCUMENT_LIMITS} from '../limits.ts';
import {copyEditedTable as copyTable,createTableColumn} from './model.ts';
import type {TableItem} from './model.ts';
import {TABLE_LIMITS} from './row-contract.ts';

export function cellSource(text:string):string{return text.trim();}
/** CSV quotes and nested mathematical commas are separate boundaries. No
 * mutation occurs until the whole rectangular payload has been validated. */
export function parseTablePaste(text:string):readonly (readonly string[])[]|undefined{
 if(text.length>DOCUMENT_LIMITS.maxTotalSourceLength)throw Error('Буфер перевищує бюджет source документа.');
 const source=text.replace(/\r\n?/g,'\n').replace(/\n$/,''),delimiter=source.includes('\t')?'\t':',';
 if(!source.includes(delimiter))return undefined;
 const rows:string[][]=[],row:string[]=[];let value='',quoted=false,closed=false,depth=0;
 const cell=()=>{row.push(cellSource(value));value='';closed=false;if(row.length>TABLE_LIMITS.maxColumnsPerTable)throw Error('Забагато стовпців у буфері.');};
 const end=()=>{cell();rows.push([...row]);row.length=0;if(rows.length>TABLE_LIMITS.maxRows)throw Error('Забагато рядків у буфері.');};
 for(let i=0;i<source.length;i++){
  const char=source[i];
  if(quoted){if(char==='"'){if(source[i+1]==='"'){value+='"';i++;}else{quoted=false;closed=true;}}else value+=char;continue;}
  if(char==='"'&&!value.trim()&&!closed){quoted=true;value='';continue;}
  if(closed&&char!==delimiter&&char!=='\n'&&!/\s/.test(char))throw Error('Некоректний CSV після лапок.');
  if(char===delimiter&&(delimiter==='\t'||depth===0)){cell();continue;}
  if(char==='\n'&&(delimiter==='\t'||depth===0)){end();continue;}
  if('([{'.includes(char))depth++;else if(')]}'.includes(char))depth=Math.max(0,depth-1);
  value+=char;
 }
 if(quoted)throw Error('Незакриті CSV лапки.');end();
 if(rows[0].length<2&&delimiter===',')return undefined;
 if(rows.some(row=>row.length!==rows[0].length))throw Error('Вставлення потребує прямокутних даних.');
 if(rows.length*rows[0].length>TABLE_LIMITS.maxCells)throw Error('Буфер перевищує 4096 комірок.');
 return rows;
}
export function availableTableSymbols(items:readonly {readonly kind:string;readonly source?:string;readonly columns?:TableItem['columns']}[],count:number):readonly string[]{
 const text=items.flatMap(i=>i.kind==='table'?i.columns!.flatMap(c=>[c.symbol,c.formula??'',...c.cells.map(cell=>cell.source)]):[i.source??'']).join('\n').replace(/_\{([^{}]*)\}/g,'_$1').replace(/\s/g,''),symbols:string[]=[];let n=1;
 while(symbols.length<count){for(const base of ['x','y','z']){const symbol=base+'_'+n;if(!text.includes(symbol))symbols.push(symbol);if(symbols.length===count)break;}n++;}return symbols;
}
export function appendTableRow(table:TableItem):TableItem{return copyTable({...table,rowIds:[...table.rowIds,createUuid()],columns:table.columns.map(c=>({...c,cells:[...c.cells,{id:createUuid(),source:''}]}))});}
export function reorderTableRows(table:TableItem,ids:readonly string[]):TableItem{
 if(ids.length!==table.rowIds.length||new Set(ids).size!==ids.length||ids.some(id=>!table.rowIds.includes(id)))throw Error('Порядок потребує всіх ID рядків.');
 const indices=ids.map(id=>table.rowIds.indexOf(id));return copyTable({...table,rowIds:ids,columns:table.columns.map(c=>({...c,cells:indices.map(i=>c.cells[i])}))});
}
export function removeTableRow(table:TableItem,rowId:string):TableItem{
 const index=table.rowIds.indexOf(rowId);if(index<0)throw Error('Рядок відсутній.');return copyTable({...table,rowIds:table.rowIds.filter((_,i)=>i!==index),columns:table.columns.map(c=>({...c,cells:c.cells.filter((_,i)=>i!==index)}))});
}
export function pasteTable(table:TableItem,data:readonly (readonly string[])[],row:number,column:number,newSymbols:readonly string[]=[]):TableItem{
 if(!Number.isSafeInteger(row)||!Number.isSafeInteger(column)||row<0||column<0||row>table.rowIds.length||column>table.columns.length||!data.length||!data[0].length||data.some(r=>r.length!==data[0].length))throw Error('Некоректне місце або прямокутник вставлення.');
 const height=Math.max(table.rowIds.length,row+data.length),width=Math.max(table.columns.length,column+data[0].length);
 if(height>TABLE_LIMITS.maxRows||width>TABLE_LIMITS.maxColumnsPerTable||height*width>TABLE_LIMITS.maxCells||newSymbols.length<width-table.columns.length)throw Error('Вставлення перевищує бюджет таблиці.');
 const rowIds=[...table.rowIds,...Array.from({length:height-table.rowIds.length},()=>createUuid())],columns=[...table.columns,...newSymbols.slice(0,width-table.columns.length).map(symbol=>createTableColumn(symbol,table.rowIds))].map((c,i)=>{
  const target=i>=column&&i<column+data[0].length;if(target&&c.formula!==null)throw Error('Обчислюваний стовпець лише для читання.');
  const cells=[...c.cells,...Array.from({length:height-c.cells.length},()=>({id:createUuid(),source:''}))].map((cell,j)=>target&&j>=row&&j<row+data.length?{...cell,source:cellSource(data[j-row][i-column])}:cell);
  return {...c,cells};
 });return copyTable({...table,rowIds,columns});
}
