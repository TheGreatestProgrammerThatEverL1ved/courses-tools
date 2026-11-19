import {copyColor} from './colors.ts';
import {copyColumnSlots,columnIndex} from './column-slots.ts';
import type {ColumnSlots} from './contract.ts';
import {fail} from './contract.ts';
import type {NumericList,ListElement,ListElementType,RuntimeValue} from './contract.ts';
import {COLLECTION_LIMITS} from './collections-operators.ts';
export {COLLECTION_LIMITS,COLLECTION_NAMES,COLLECTION_OPERATORS,isCollectionOperator} from './collections-operators.ts';
export function sameListElement(a:ListElement,b:ListElement):boolean{
 if(typeof a==='number'||typeof b==='number')return a===b;
 if(a.kind!==b.kind)return false;
 return a.kind==='color'&&b.kind==='color'?a.rgb.every((n,i)=>n===b.rgb[i]):a.kind==='point'&&b.kind==='point'&&a.coordinates.every((n,i)=>n===b.coordinates[i]);
}
export interface ElementOrigin {readonly argument:number;readonly index:number}
export interface CollectionResult {readonly value:RuntimeValue;readonly origins?:readonly ElementOrigin[];readonly scalarOrigin?:ElementOrigin}
export interface CollectionMeter {readonly check:()=>void;readonly charge:()=>void}
export function listValue(value:RuntimeValue):NumericList{
 if(typeof value==='number'||value.kind!=='list')fail('invalid-type','Потрібний типізований список.');return value;
}
export function makeList(values:readonly ListElement[],keys:readonly string[],check:()=>void=()=>{},emptyType:ListElementType='empty',slots?:ColumnSlots):NumericList{
 if(values.length>COLLECTION_LIMITS.maxElements)fail('operation-budget','Перевищено ліміт 4096 елементів списку.');
 if(keys.length!==values.length)fail('invalid-input','Кожний елемент потребує власного ключа.');
 const seen=new Set<string>();let elementType=emptyType;
 const copy=values.map((value,i)=>{
  check();if(typeof keys[i]!=='string'||!keys[i]||keys[i].length>COLLECTION_LIMITS.maxKeyLength||seen.has(keys[i]))fail('invalid-input','Ключі елементів мають бути унікальними.');seen.add(keys[i]);
  const type=typeof value==='number'?'scalar':value?.kind;
  if(type!=='scalar'&&type!=='point'&&type!=='color')fail('invalid-type','Список містить числа, точки або кольори одного типу.');
  if(elementType!=='empty'&&elementType!==type)fail('invalid-type','Не можна змішувати різні типи в одному списку.');elementType=type;
  if(typeof value==='number'){if(!Number.isFinite(value))fail('nonfinite-number','Елемент списку не є скінченним.');return value;}
  if(value.kind==='color')return copyColor(value);
  if(!Array.isArray(value.coordinates)||value.coordinates.length!==2||!value.coordinates.every(Number.isFinite))fail('invalid-type','Елемент має бути скінченною двовимірною точкою.');
  return Object.isFrozen(value)&&Object.isFrozen(value.coordinates)?value:Object.freeze({kind:'point' as const,coordinates:Object.freeze([...value.coordinates]) as readonly [number,number]});
 });
 return Object.freeze({kind:'list',...(slots?{slots:copyColumnSlots(slots,copy.length)}:{}),elementType,values:Object.freeze(copy),keys:Object.freeze([...keys])});
}
function numbers(list:NumericList):readonly number[]{
 if(list.elementType!=='empty'&&list.elementType!=='scalar')fail('invalid-type','Потрібний числовий список.');return list.values as readonly number[];
}
function index(value:RuntimeValue,length:number):number{
 if(typeof value!=='number'||!Number.isSafeInteger(value)||value<1||value>length)fail('domain-error','Індекс має бути цілим числом від 1 до довжини списку.');return value-1;
}
export function collectionOperation(operator:'At'|'Join'|'Sort'|'Unique'|'Repeat',args:readonly RuntimeValue[],meter:CollectionMeter):CollectionResult{
 const input=listValue(args[0]),origins:ElementOrigin[]=[],values:ListElement[]=[],keys:string[]=[];
 const push=(list:NumericList,i:number,argument:number,key=list.keys[i])=>{
  meter.charge();if(values.length>=COLLECTION_LIMITS.maxElements)fail('operation-budget','Результат списку перевищує 4096 елементів.');
  values.push(list.values[i]);keys.push(key);origins.push({argument,index:i});
 };
 if(operator==='At'){
  if(typeof args[1]!=='number'&&args[1].kind==='list'){
   const indices=numbers(args[1]);const selector=listValue(args[1]);indices.forEach((n,i)=>{const position=index(n,input.slots?.length??input.values.length),j=columnIndex(input,position);if(j===undefined)fail('domain-error','Комірка цього рядка порожня або невизначена.',{reason:'missing-cell'});push(input,j,0,'I:'+selector.keys[i]);});
  }else{const position=index(args[1],input.slots?.length??input.values.length),i=columnIndex(input,position);if(i===undefined)fail('domain-error','Комірка цього рядка порожня або невизначена.',{reason:'missing-cell'});return {value:input.values[i],scalarOrigin:{argument:0,index:i}};}
 }else if(operator==='Join'){
  let type:ListElementType='empty';
  args.forEach((value,argument)=>{const list=listValue(value);if(type!=='empty'&&list.elementType!=='empty'&&list.elementType!==type)fail('invalid-type','join потребує списків одного типу.');if(list.elementType!=='empty')type=list.elementType;
   list.values.forEach((_,i)=>push(list,i,argument,'J'+argument+':'+list.keys[i]));
  });
  return {value:makeList(values,keys,meter.check,type),origins};
 }else if(operator==='Sort'){
  const sortKeys=args.length===2?numbers(listValue(args[1])):numbers(input);if(sortKeys.length!==input.values.length)fail('invalid-type','Ключі сортування та список мають однакову довжину.');
  const order=input.values.map((_,i)=>i);order.sort((a,b)=>{meter.charge();return sortKeys[a]<sortKeys[b]?-1:sortKeys[a]>sortKeys[b]?1:a-b;});order.forEach(i=>push(input,i,0));
 }else if(operator==='Unique'){
  const seen=new Set<string>();input.values.forEach((value,i)=>{meter.charge();const key=typeof value==='number'?'n:'+String(value):value.kind==='color'?'c:'+value.rgb.map(String).join(','):'p:'+value.coordinates.map(String).join(',');if(!seen.has(key)){seen.add(key);push(input,i,0);}});
 }else{
  const counts=numbers(listValue(args[1]));if(counts.length!==input.values.length)fail('invalid-type','repeat потребує двох списків однакової довжини.');
  let total=0;for(const n of counts){meter.charge();if(!Number.isSafeInteger(n)||n<0)fail('domain-error','Кількість повторів має бути невід’ємним цілим числом.');total+=n;if(total>COLLECTION_LIMITS.maxElements)fail('operation-budget','Результат repeat перевищує 4096 елементів.');}
  counts.forEach((n,i)=>{for(let k=0;k<n;k++)push(input,i,0,'R'+k+':'+input.keys[i]);});
 }
 return {value:makeList(values,keys,meter.check,input.elementType),origins};
}
export function applyStoredShuffle(input:NumericList,order:readonly string[],meter:CollectionMeter):CollectionResult{
 if(order.length!==input.keys.length||new Set(order).size!==order.length)fail('invalid-input','Перестановка більше не відповідає елементам списку.',{reason:'stale-shuffle'});
 const indices=new Map(input.keys.map((key,i)=>[key,i])),origins:ElementOrigin[]=[];
 const values=order.map(key=>{meter.charge();const i=indices.get(key);if(i===undefined)fail('invalid-input','Перестановка більше не відповідає елементам списку.',{reason:'stale-shuffle'});origins.push({argument:0,index:i});return input.values[i];});
 return {value:makeList(values,order,meter.check,input.elementType),origins};
}
/** Called only by an explicit realization action; the actual order is saved. */
export function drawShuffleOrder(keys:readonly string[],meter:CollectionMeter,nextUint32?:()=>number):readonly string[]{
 if(keys.length>COLLECTION_LIMITS.maxElements||new Set(keys).size!==keys.length)fail('invalid-input','Некоректні ключі перемішування.');
 let pool=new Uint32Array(0),cursor=0;
 const next=()=>{meter.charge();if(nextUint32)return nextUint32();if(cursor===pool.length){pool=crypto.getRandomValues(new Uint32Array(256));cursor=0;}return pool[cursor++];};
 const order=[...keys];for(let i=order.length-1;i>0;i--){
  const bound=i+1,ceiling=2**32-(2**32%bound);let n:number,attempts=0;
  do{if(++attempts>256)fail('operation-budget','Не вдалося отримати bounded випадковий індекс.');n=next();if(!Number.isInteger(n)||n<0||n>=2**32)fail('invalid-input','Потрібне випадкове uint32.');}while(n>=ceiling);
  const j=n%bound;[order[i],order[j]]=[order[j],order[i]];
 }
 return Object.freeze(order);
}
