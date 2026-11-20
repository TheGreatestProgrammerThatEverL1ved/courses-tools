import {fail} from '../contract.ts';
import {ANALYSIS_LIMITS} from './values.ts';

export function aggregate(product:boolean,lo:number,hi:number,term:(n:number)=>number,check:()=>void):number{
  if(!Number.isSafeInteger(lo)||!Number.isSafeInteger(hi))fail('domain-error','Межі суми або добутку мають бути цілими.',{reason:'integer-bounds'});
  if(hi<lo)return product?1:0;
  const length=hi-lo+1;
  if(length>ANALYSIS_LIMITS.iterations)fail('operation-budget','Перевищено кількість членів суми або добутку.');
  let result=product?1:0,correction=0;
  for(let k=0;k<length;k++){
    check();const value=term(lo+k);
    if(product)result*=value;
    else{const delta=value-correction,next=result+delta;correction=(next-result)-delta;result=next;}
    if(!Number.isFinite(result))fail('nonfinite-result','Переповнення суми або добутку.');
  }
  return result;
}
