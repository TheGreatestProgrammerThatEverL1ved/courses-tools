export const TABLE_LIMITS=Object.freeze({maxCells:4096,maxColumns:4096,maxColumnsPerTable:32,maxRows:4096});
export interface TableCellInput {readonly tableId:string;readonly columnId:string;readonly rowId:string}
export interface TableColumnInput {readonly tableId:string;readonly rowIds:readonly string[];readonly cellIds?:readonly string[]}
const token=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=128;
function object(v:unknown,required:string[],optional:string[]=[]):Record<string,unknown>{
 if(!v||typeof v!=='object'||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))throw Error('Некоректні дані таблиці.');const props=Object.getOwnPropertyDescriptors(v);
 if(Reflect.ownKeys(props).some(k=>typeof k!=='string'||!required.includes(k)&&!optional.includes(k)||!('value'in props[k]))||required.some(k=>!props[k]))throw Error('Некоректні поля таблиці.');return v as Record<string,unknown>;
}
function ids(v:unknown,max:number):readonly string[]{if(!Array.isArray(v)||Object.getPrototypeOf(v)!==Array.prototype||v.length>max||Reflect.ownKeys(v).length!==v.length+1)throw Error('Некоректні ID таблиці.');const out:string[]=[];for(let i=0;i<v.length;i++){const d=Object.getOwnPropertyDescriptor(v,String(i));if(!d||!('value'in d)||!token(d.value))throw Error('Некоректний ID таблиці.');out.push(d.value);}if(new Set(out).size!==out.length)throw Error('Повторено ID таблиці.');return Object.freeze(out);}
export function copyTableCell(v:unknown):TableCellInput{const o=object(v,['tableId','columnId','rowId']);if(!token(o.tableId)||!token(o.columnId)||!token(o.rowId))throw Error('Некоректна комірка таблиці.');return Object.freeze({tableId:o.tableId,columnId:o.columnId,rowId:o.rowId});}
export function copyTableColumn(v:unknown):TableColumnInput{const o=object(v,['tableId','rowIds'],['cellIds']);if(!token(o.tableId))throw Error('Некоректний стовпець таблиці.');const rowIds=ids(o.rowIds,TABLE_LIMITS.maxRows),cellIds=o.cellIds===undefined?undefined:ids(o.cellIds,TABLE_LIMITS.maxRows);if(cellIds&&cellIds.length!==rowIds.length)throw Error('Кожна комірка має власний рядок.');return Object.freeze({tableId:o.tableId,rowIds,...(cellIds?{cellIds}:{})});}
/** Cross-row validation prevents metadata from bypassing expression limits. */
export function tableRowCounts(rows:readonly {readonly id:string;readonly source:string;readonly tableCell?:TableCellInput;readonly tableColumn?:TableColumnInput}[]):{cells:number;columns:number;ordinary:number}{
 const byId=new Map(rows.map(r=>[r.id,r])),claimed=new Set<string>(),orders=new Map<string,string>(),columnCounts=new Map<string,number>();let cells=0,columns=0;
 for(const row of rows){
  if(row.tableCell){copyTableCell(row.tableCell);cells++;if(row.tableColumn)throw Error('Несумісні дані таблиці.');}
  if(row.tableColumn){const col=copyTableColumn(row.tableColumn);columns++;const columnCount=(columnCounts.get(col.tableId)??0)+1;columnCounts.set(col.tableId,columnCount);if(columnCount>TABLE_LIMITS.maxColumnsPerTable)throw Error('Забагато стовпців однієї таблиці.');const order=JSON.stringify(col.rowIds),old=orders.get(col.tableId);if(old!==undefined&&old!==order)throw Error('Стовпці однієї таблиці мають спільний порядок рядків.');orders.set(col.tableId,order);
   if(col.cellIds){if(!row.source.endsWith('=[]'))throw Error('Некоректне джерело ввідного стовпця.');col.cellIds.forEach((id,i)=>{const cell=byId.get(id)?.tableCell;if(!cell||cell.tableId!==col.tableId||cell.columnId!==row.id||cell.rowId!==col.rowIds[i]||claimed.has(id))throw Error('Комірка відсутня або належить іншому стовпцю.');claimed.add(id);});}
  }
 }
 if(cells>TABLE_LIMITS.maxCells||columns>TABLE_LIMITS.maxColumns||claimed.size!==cells)throw Error('Перевищено бюджет або відсутній власник комірок таблиці.');return {cells,columns,ordinary:rows.length-cells-columns};
}
export function tableKeys(column:TableColumnInput):readonly string[]{return column.rowIds.map(id=>JSON.stringify([column.tableId,id]));}
