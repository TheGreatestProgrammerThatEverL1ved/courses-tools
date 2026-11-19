import {COLLECTION_LIMITS} from './collections-operators.ts';
export interface ShuffleOrder {readonly site:string;readonly order:readonly string[]}
export type ShuffleOrders=readonly ShuffleOrder[];
export const SHUFFLE_LIMITS=Object.freeze({maxOrders:32,maxUnits:100_000,maxSiteLength:1024});
/** Data-only persisted outcomes. A site can have several distinct input key
 * sets (e.g. calls to a user function); each retains its actual permutation. */
export function copyShuffleOrders(value:unknown):ShuffleOrders{
 if(!Array.isArray(value)||value.length>SHUFFLE_LIMITS.maxOrders)throw Error('Некоректний перелік перестановок shuffle.');
 let units=0;const seen=new Set<string>();
 const result=Array.from(value,(raw,index)=>{
  const descriptor=Object.getOwnPropertyDescriptor(value,String(index));if(!descriptor||!('value' in descriptor))throw Error('Некоректний перелік shuffle.');
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).length!==2||!Object.hasOwn(raw,'site')||!Object.hasOwn(raw,'order'))throw Error('Некоректна збережена перестановка.');
  const site=Object.getOwnPropertyDescriptor(raw,'site'),order=Object.getOwnPropertyDescriptor(raw,'order');
  if(!site||!('value' in site)||typeof site.value!=='string'||site.value.length>SHUFFLE_LIMITS.maxSiteLength||!order||!('value' in order)||!Array.isArray(order.value)||order.value.length>COLLECTION_LIMITS.maxElements)throw Error('Некоректна збережена перестановка.');
  const keys=Array.from(order.value,(key,i)=>{const d=Object.getOwnPropertyDescriptor(order.value,String(i));if(!d||!('value' in d)||typeof key!=='string'||!key||key.length>COLLECTION_LIMITS.maxKeyLength)throw Error('Некоректний ключ shuffle.');units+=key.length;return key;});
  units+=site.value.length;if(units>SHUFFLE_LIMITS.maxUnits||new Set(keys).size!==keys.length)throw Error('Перевищено бюджет або повторено ключ shuffle.');
  const identity=JSON.stringify([site.value,[...keys].sort()]);if(seen.has(identity))throw Error('Повторено перестановку для того самого набору ключів.');seen.add(identity);
  return Object.freeze({site:site.value,order:Object.freeze(keys)});
 });return Object.freeze(result);
}
export function shuffleOrdersLength(value:ShuffleOrders|undefined):number{return value?.reduce((n,v)=>n+v.site.length+v.order.reduce((s,k)=>s+k.length,0),0)??0;}
export function sameShuffleKeys(a:readonly string[],b:readonly string[]):boolean{if(a.length!==b.length)return false;const set=new Set(a);return b.every(k=>set.has(k));}
/** Duplicate items get new owners while references to external lists keep
 * their existing identity. Keys are inert structured namespaces, never code. */
export function remapShuffleOrders(value:ShuffleOrders,ids:ReadonlyMap<string,string>):ShuffleOrders{
 const namespace=(value:string)=>{try{const data:unknown=JSON.parse(value);if(Array.isArray(data)&&data.length===2&&typeof data[0]==='string'&&typeof data[1]==='string'&&ids.has(data[0]))return JSON.stringify([ids.get(data[0]),data[1]]);}catch{}return value;};
 const remap=(key:string,depth=0):string=>{
  if(depth>128)return key;
  try{const tuple:unknown=JSON.parse(key);if(Array.isArray(tuple)&&tuple.length>=2&&tuple.length<=3&&typeof tuple[0]==='string'&&ids.has(tuple[0]))return JSON.stringify(tuple.map((part,i)=>i===0||typeof part==='string'&&ids.has(part)?ids.get(part as string):part));}catch{}
  const prefix=/^(?:(?:J|R)\d+:|I:)*/.exec(key)![0],base=key.slice(prefix.length);
  if(base[0]==='G'){
   const fields:string[]=[];let index=1;
   while(index<base.length){const length=/^(\d+):/.exec(base.slice(index));if(!length)return key;const n=Number(length[1]);index+=length[0].length;if(!Number.isSafeInteger(n)||n<1||index+n>base.length)return key;fields.push(base.slice(index,index+n));index+=n;}
   if(!fields.length)return key;const mapped=[namespace(fields[0]),...fields.slice(1).map(part=>remap(part,depth+1))];return prefix+'G'+mapped.map(part=>part.length+':'+part).join('');
  }
  const end=base.lastIndexOf('#');if(end<0||!/^#\d+$/.test(base.slice(end)))return key;
  return prefix+namespace(base.slice(0,end))+base.slice(end);
 };
 return copyShuffleOrders(value.map(entry=>({site:entry.site,order:entry.order.map(key=>remap(key))})));
}
