import {colorHex} from '../math/colors.ts';
import {useState} from 'react';
import type {ListElement,NumericList} from '../math/contract.ts';
const format=(value:ListElement)=>typeof value==='number'?String(value):value.kind==='color'?colorHex(value):`(${value.coordinates.join(', ')})`;
export function listSummary(value:NumericList){return `[${value.values.slice(0,8).map(format).join(', ')}${value.values.length>8?', …':''}] · ${value.values.length} елементів`;}
/** A bounded read-only view; values and element keys remain Worker-owned. */
export function ListValues({value,waiting}:{value:NumericList;waiting:boolean}){
 const [wanted,setPage]=useState(0),page=Math.min(wanted,Math.max(0,Math.ceil(value.values.length/50)-1)),start=page*50;
 return <details className="list-values" aria-busy={waiting} style={{visibility:waiting?'hidden':undefined}}><summary>Дані списку ({value.values.length})</summary>
  <table><caption className="visually-hidden">Значення списку, індексація від 1</caption><thead><tr><th scope="col">Індекс</th><th scope="col">Значення</th></tr></thead><tbody>
  {value.values.slice(start,start+50).map((element,i)=><tr key={value.keys[start+i]}><th scope="row">{(value.slots?.positions[start+i]??start+i)+1}</th><td>{format(element)}</td></tr>)}
  </tbody></table>
  {!value.values.length&&<p>Порожній список.</p>}
  {value.values.length>50&&<div className="list-pages"><button type="button" disabled={!page} onClick={()=>setPage(page-1)}>Попередні 50</button><span>{start+1}–{Math.min(start+50,value.values.length)}</span><button type="button" disabled={start+50>=value.values.length} onClick={()=>setPage(page+1)}>Наступні 50</button></div>}
 </details>;
}
