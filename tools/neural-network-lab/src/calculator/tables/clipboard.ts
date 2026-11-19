import type {EvaluatedRow} from '../dependencies.ts';
import type {TableItem} from './model.ts';
/** Literal drafts stay literal; readonly formula columns copy their accepted
 * values. Quoting protects delimiters and invalid multiline cell drafts. */
export function tableClipboard(table:TableItem,rows:readonly EvaluatedRow[]):string{
 const byId=new Map(rows.map(row=>[row.id,row]));let length=table.rowIds.length;
 const columns=table.columns.map(c=>{
  const result=byId.get(c.id)?.result,list=result?.ok&&result.value.kind==='list'?result.value:undefined;
  if(list)length=Math.max(length,list.slots?.length??list.values.length);
  const indices=new Map((list?.slots?.positions??list?.values.map((_,i)=>i)??[]).map((position,i)=>[position,i]));
  return (position:number)=>{if(c.formula===null)return c.cells[position]?.source??'';const i=indices.get(position);return i===undefined?'':String(list?.values[i]);};
 });
 const quote=(value:string)=>/[\t\r\n"]/.test(value)?'"'+value.replace(/"/g,'""')+'"':value;
 return Array.from({length},(_,i)=>columns.map(read=>quote(read(i))).join('\t')).join('\n');
}
