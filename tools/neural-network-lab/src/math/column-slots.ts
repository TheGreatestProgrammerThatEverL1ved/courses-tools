import {COLLECTION_LIMITS} from './collections-operators.ts';
import {fail} from './contract.ts';
import type {ColumnSlots,NumericList} from './contract.ts';
/** Missing cells retain their physical row positions. Dense values never stand
 * in for zero/NaN, and ordinary list operations can deliberately form a new
 * dense list by omitting this metadata. */
export function copyColumnSlots(slots:ColumnSlots,count:number):ColumnSlots{
 if(!slots||typeof slots!=='object'||!Number.isSafeInteger(slots.length)||slots.length<0||slots.length>COLLECTION_LIMITS.maxElements||!Array.isArray(slots.positions)||slots.positions.length!==count)fail('invalid-input','Некоректні позиції стовпця.');
 let previous=-1;for(const position of slots.positions){if(!Number.isSafeInteger(position)||position<=previous||position>=slots.length)fail('invalid-input','Позиції стовпця мають зростати в межах рядків.');previous=position;}
 const retained=new Set(slots.positions);
 const errors=slots.errors?.map(entry=>{if(!entry||!Number.isSafeInteger(entry.position)||entry.position<0||entry.position>=slots.length||retained.has(entry.position)||!entry.diagnostic||typeof entry.diagnostic.code!=='string'||typeof entry.diagnostic.message!=='string')fail('invalid-input','Некоректна помилка комірки.');return Object.freeze({position:entry.position,diagnostic:Object.freeze({...entry.diagnostic})});});
 if(errors&&(errors.length>slots.length||new Set(errors.map(e=>e.position)).size!==errors.length))fail('invalid-input','Повторні помилки комірок.');
 return Object.freeze({length:slots.length,positions:Object.freeze([...slots.positions]),...(errors?.length?{errors:Object.freeze(errors)}:{})});
}
export function columnIndex(list:NumericList,position:number):number|undefined{
 if(!list.slots)return position>=0&&position<list.values.length?position:undefined;
 const i=list.slots.positions.indexOf(position);return i<0?undefined:i;
}

export function readColumnKeys(metadata:string,length:number):readonly string[]{
 if(typeof metadata!=='string'||metadata.length>1_000_000)fail('invalid-input','Метадані стовпця перевищують бюджет.');
 let value:unknown;try{value=JSON.parse(metadata);}catch{fail('invalid-input','Некоректні ключі стовпця.');}
 if(!Array.isArray(value)||value.length!==2||typeof value[0]!=='string'||!value[0]||value[0].length>4096||!Array.isArray(value[1])||value[1].length!==length||length>COLLECTION_LIMITS.maxElements||value[1].some(key=>typeof key!=='string'||!key||key.length>COLLECTION_LIMITS.maxKeyLength)||new Set(value[1]).size!==length)fail('invalid-input','Кожний рядок стовпця потребує унікального ключа.');
 return value[1] as string[];
}
