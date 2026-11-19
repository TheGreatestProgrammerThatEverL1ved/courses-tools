import type {MathItem,CalculatorItem} from '../../state/items.ts';
import type {EvaluatedRow} from '../dependencies.ts';
import {createTable,copyTable} from './model.ts';
import {availableTableSymbols} from './edit.ts';
import {tableSymbol} from './projection.ts';
/** Worker classifies scalar functions/curves. UI copies only its source plan or
 * accepted finite point data; no UI parser or lexical x replacement. */
export function tableFromExpression(item:MathItem,row:EvaluatedRow,items:readonly CalculatorItem[]){
 if(row.id!==item.id||row.source!==item.source||!row.result.ok||item.binding)throw Error('Потрібний актуальний результат виразу.');
 const value=row.result.value,points=value.kind==='point'?[value]:value.kind==='list'&&value.elementType==='point'?value.values:undefined;
 if(points){
  if(!points.length)throw Error('Порожній набір не містить точок для копії.');
  const table=createTable(availableTableSymbols(items,2),points.length,item.parentId);
  return copyTable({...table,columns:table.columns.map((column,axis)=>({...column,curveStyle:item.curveStyle,pointStyle:item.pointStyle,cells:column.cells.map((cell,i)=>{const point=points[i];if(typeof point==='number'||point.kind!=='point')throw Error('Потрібні точки.');return {...cell,source:String(point.coordinates[axis])};})}))});
 }
 if(!row.tableExpression)throw Error('Цей тип виразу не має таблиці значень.');
 const table=createTable(availableTableSymbols(items,2),5,item.parentId),x=tableSymbol(table.columns[0].symbol);
 return copyTable({...table,columns:table.columns.map((column,i)=>i===0?{...column,cells:column.cells.map((cell,j)=>({...cell,source:String(j-2)}))}:{...column,formula:row.tableExpression+' for x='+x,curveStyle:item.curveStyle,pointStyle:item.pointStyle})});
}
