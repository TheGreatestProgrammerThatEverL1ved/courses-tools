import {remapShuffleOrders} from '../shuffle-orders.ts';
import {COLLECTION_LIMITS} from '../collections-operators.ts';
export type FeatureKind='root'|'intersection'|'minimum'|'maximum';
export type FeatureBranches=readonly (string|null)[];
interface FeatureBase {readonly secondInterval?:readonly [number,number];readonly spatial?:readonly [number,number];readonly branches?:FeatureBranches;readonly parameter?:true;readonly symbol:string;readonly sources:readonly string[]}
export type FeatureBinding=FeatureBase & ({readonly kind:'trace';readonly x:number;readonly ordinal?:number;readonly expectedCount?:number}|{readonly kind:FeatureKind;readonly interval:readonly [number,number];readonly ordinal:number;readonly expectedCount:number});
function data(value:unknown,required:readonly string[],optional:readonly string[]=[]):Record<string,unknown>{
 if(!value||typeof value!=='object'||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))throw Error('Некоректна прив’язка характерної точки.');
 const entries=Object.getOwnPropertyDescriptors(value);if(Reflect.ownKeys(entries).some(k=>typeof k!=='string'||!required.includes(k)&&!optional.includes(k)||!('value'in entries[k]))||required.some(k=>!entries[k]))throw Error('Некоректні поля прив’язки точки.');return value as Record<string,unknown>;
}
function array(value:unknown,max:number):unknown[]{
 if(!Array.isArray(value)||Object.getPrototypeOf(value)!==Array.prototype||value.length>max||Reflect.ownKeys(value).length!==value.length+1)throw Error('Некоректний список прив’язки точки.');
 const out:unknown[]=[];for(let i=0;i<value.length;i++){const descriptor=Object.getOwnPropertyDescriptor(value,String(i));if(!descriptor||!('value'in descriptor))throw Error('Некоректні дані прив’язки точки.');out.push(descriptor.value);}return out;
}
export function copyFeatureBinding(value:unknown):FeatureBinding {
 const kind=Object.getOwnPropertyDescriptor(value??{},'kind')?.value,trace=kind==='trace',spatial=Object.getOwnPropertyDescriptor(value??{},'spatial')?.value,v=data(value,trace?['kind','symbol','sources','x',...(spatial?['ordinal','expectedCount']:[])]:['kind','symbol','sources','interval','ordinal','expectedCount'],['parameter','branches','spatial','secondInterval']);
 if(Object.hasOwn(v,'parameter')&&v.parameter!==true)throw Error('Некоректний простір параметричної точки.');
 if(!trace&&!['root','intersection','minimum','maximum'].includes(kind))throw Error('Невідомий тип характерної точки.');
 if(typeof v.symbol!=='string'||!/^[A-Z](?:_[A-Za-z0-9]+)?$/.test(v.symbol)||v.symbol.length>64)throw Error('Некоректний символ характерної точки.');
 const sources=array(v.sources,2);if(sources.length!==(kind==='intersection'?2:1)||sources.some(id=>typeof id!=='string'||!id.trim()||id.length>128)||new Set(sources).size!==sources.length)throw Error('Некоректні джерела характерної точки.');
 const branches=Object.hasOwn(v,'branches')?copyFeatureBranches(v.branches,sources.length):undefined;
 if(spatial&&v.parameter)throw Error('Несумісні простори характерної точки.');
 const range=Object.hasOwn(v,'spatial')?copyFeatureInterval(v.spatial):undefined;
 if(range||!trace)validateOrdinal(v.ordinal,v.expectedCount);
 const secondInterval=Object.hasOwn(v,'secondInterval')?copyFeatureInterval(v.secondInterval):undefined;if(secondInterval&&(!v.parameter||kind!=='intersection'))throw Error('Некоректний простір другого параметра.');
 const base={...(secondInterval?{secondInterval}:{}),...(range?{spatial:range}:{}),...(branches?{branches}:{}),...(v.parameter?{parameter:true as const}:{}),kind,symbol:v.symbol,sources:Object.freeze([...sources]) as readonly string[]};
 if(trace){if(typeof v.x!=='number'||!Number.isFinite(v.x))throw Error('Координата trace має бути скінченною.');return Object.freeze({...base,kind:'trace',x:v.x,...(range?{ordinal:v.ordinal as number,expectedCount:v.expectedCount as number}:{})});}
 const interval=array(v.interval,2);if(interval.length!==2||interval.some(n=>typeof n!=='number'||!Number.isFinite(n))||!((interval[0] as number)<(interval[1] as number))||!Number.isFinite((interval[1] as number)-(interval[0] as number)))throw Error('Потрібний скінченний search interval.');
 if(!Number.isSafeInteger(v.ordinal)||!Number.isSafeInteger(v.expectedCount)||(v.expectedCount as number)<1||(v.expectedCount as number)>64||(v.ordinal as number)<0||(v.ordinal as number)>=(v.expectedCount as number))throw Error('Некоректна гілка характерної точки.');
 return Object.freeze({...base,kind,interval:Object.freeze([...interval]) as readonly [number,number],ordinal:v.ordinal as number,expectedCount:v.expectedCount as number});
}
export function copyFeatureInterval(value:unknown):readonly [number,number]{const range=array(value,2);if(range.length!==2||range.some(n=>typeof n!=='number'||!Number.isFinite(n))||!((range[0] as number)<(range[1] as number))||!Number.isFinite((range[1] as number)-(range[0] as number)))throw Error('Некоректний інтервал дослідження.');return Object.freeze([...range]) as readonly [number,number];}
function validateOrdinal(ordinal:unknown,count:unknown){if(!Number.isSafeInteger(ordinal)||!Number.isSafeInteger(count)||(count as number)<1||(count as number)>64||(ordinal as number)<0||(ordinal as number)>=(count as number))throw Error('Некоректна гілка характерної точки.');}
export function copyFeatureBranches(value:unknown,count:number):FeatureBranches{
 const branches=array(value,2);if(branches.length!==count||!branches.some(key=>key!==null)||branches.some(key=>key!==null&&(typeof key!=='string'||!key||key.length>COLLECTION_LIMITS.maxKeyLength)))throw Error('Некоректні ключі гілок характерної точки.');
 return Object.freeze([...branches]) as FeatureBranches;
}
export function sameFeatureBranches(a:FeatureBranches|undefined,b:FeatureBranches|undefined):boolean{return a===b||!!a&&!!b&&a.length===b.length&&a.every((key,i)=>key===b[i]);}
export function isFeatureBinding(value:unknown):value is FeatureBinding{try{copyFeatureBinding(value);return true;}catch{return false;}}
export function featureSymbol(symbol:string):string {const [head,index]=symbol.split('_');return index?`${head}_{${index}}`:head;}
export function featureSource(binding:FeatureBinding):string{return `${featureSymbol(binding.symbol)}=\\operatorname{livepoint}`;}
export function featurePointSource(symbol:string,point:readonly [number,number]):string{return `${featureSymbol(symbol)}=(${point[0]},${point[1]})`;}

export function remapFeatureBranches(branches:FeatureBranches,ids:ReadonlyMap<string,string>):FeatureBranches{return Object.freeze(branches.map(key=>key===null?null:remapShuffleOrders([{site:'',order:[key]}],ids)[0].order[0]));}
