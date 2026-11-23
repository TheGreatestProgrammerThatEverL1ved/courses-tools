import { exact } from '../persistence/schema.ts';

export type SliderAnimation = Readonly<{itemId:string; mode:'loop'|'once'|'bounce'; stepsPerSecond:number}>;
export type Assignment = Readonly<{targetId:string|null; operation:'set'|'add'|'multiply'; operand:Readonly<{value:number}|{itemId:string}>}>;
export type ClickSource = Readonly<{kind:'plot'|'image'; id:string}>;
export type Action = Readonly<{id:string; label:string; assignments:readonly Assignment[]; clickSource?:ClickSource}>;
export type TickerSettings = Readonly<{actionId:string|null; intervalMs:number}>;
export type ToneParameters = Readonly<{waveform:'sine'|'triangle'|'square'|'sawtooth'; frequency:number; volume:number; duration:number}>;
export type ToneSettings = ToneParameters & Readonly<{frequencyItemId?:string; volumeItemId?:string}>;
export type InteractionSettings = Readonly<{
  animations:readonly SliderAnimation[];
  actions:readonly Action[];
  ticker:TickerSettings|null;
  tone:ToneSettings|null;
}>;

export const emptyInteraction:InteractionSettings=Object.freeze({animations:Object.freeze([]),actions:Object.freeze([]),ticker:null,tone:null});
export const defaultTone:ToneSettings=Object.freeze({waveform:'sine',frequency:440,volume:0.15,duration:0.5});
export const MAX_ANIMATIONS=16, MAX_ACTIONS=32, MAX_ASSIGNMENTS=16;

function plain(value:unknown, keys:readonly string[], optional:readonly string[]=[]):asserts value is Record<string,unknown>{
  // Do not execute accessors or admit prototype-based command fields at the
  // store boundary, even when the input did not come through portable JSON.
  if(!value||Object.getPrototypeOf(value)!==Object.prototype||
    Reflect.ownKeys(value).some(k=>typeof k!=='string'||!Object.getOwnPropertyDescriptor(value,k)?.enumerable||
      !('value' in Object.getOwnPropertyDescriptor(value,k)!)))throw Error('Очікуються звичайні дані інтерактивності.');
  exact(value,keys,optional);
}
function array<T>(value:unknown,max:number,copy:(value:unknown)=>T):readonly T[]{
  if(!Array.isArray(value)||Object.getPrototypeOf(value)!==Array.prototype||value.length>max||Reflect.ownKeys(value).length!==value.length+1)throw Error('Некоректний список інтерактивності.');
  return Object.freeze(Array.from({length:value.length},(_,i)=>{
    const d=Object.getOwnPropertyDescriptor(value,i);
    if(!d?.enumerable||!('value' in d))throw Error('Некоректний елемент списку інтерактивності.');
    return copy(d.value);
  }));
}
function id(value:unknown):string{
  if(typeof value!=='string'||!value.trim()||value.length>128)throw Error('Некоректний ідентифікатор інтерактивності.');
  return value;
}
function number(value:unknown,min:number,max:number,name:string):number{
  if(typeof value!=='number'||!Number.isFinite(value)||value<min||value>max)throw Error(`Некоректне значення: ${name} (${min}…${max}).`);
  return value===0?0:value;
}
function oneOf<const T extends string>(value:unknown,values:readonly T[]):T{
  if(!values.some(v=>v===value))throw Error('Невідомий режим інтерактивності.');
  return value as T;
}
function unique<T>(values:readonly T[], key:(value:T)=>string):readonly T[]{
  if(new Set(values.map(key)).size!==values.length)throw Error('Повторений ідентифікатор інтерактивності.');
  return values;
}
export const hasToneBinding=(tone:ToneSettings|null|undefined)=>tone?.frequencyItemId!==undefined||tone?.volumeItemId!==undefined;
export function toneSignal(frequency:unknown,volume:unknown){
  return {frequency:number(frequency,20,12000,'частота (Гц)'),volume:number(volume,0,1,'гучність')};
}
export function copyTone(value:unknown):ToneSettings{
  plain(value,['waveform','frequency','volume','duration'],['frequencyItemId','volumeItemId']);
  return Object.freeze({waveform:oneOf(value.waveform,['sine','square','sawtooth','triangle']),
    ...toneSignal(value.frequency,value.volume),duration:number(value.duration,0.02,10,'тривалість (с)'),
    ...(Object.hasOwn(value,'frequencyItemId')?{frequencyItemId:id(value.frequencyItemId)}:{}),
    ...(Object.hasOwn(value,'volumeItemId')?{volumeItemId:id(value.volumeItemId)}:{})});
}
function copyAssignment(value:unknown):Assignment{
  plain(value,['targetId','operation','operand']);const operand=value.operand;
  plain(operand,[],['value','itemId']);
  if(Object.keys(operand).length!==1)throw Error('Оберіть один операнд дії.');
  return Object.freeze({targetId:value.targetId===null?null:id(value.targetId),operation:oneOf(value.operation,['set','add','multiply']),
    operand:Object.freeze(Object.hasOwn(operand,'itemId')?{itemId:id(operand.itemId)}:{value:number(operand.value,-Number.MAX_VALUE,Number.MAX_VALUE,'операнд')})});
}
function copyClickSource(value:unknown):ClickSource{
  plain(value,['kind','id']);
  return Object.freeze({kind:oneOf(value.kind,['plot','image']),id:id(value.id)});
}
export function copyInteraction(value:unknown):InteractionSettings{
  plain(value,['animations','actions','ticker','tone']);
  const animations=unique(array(value.animations,MAX_ANIMATIONS,raw=>{
    plain(raw,['itemId','mode','stepsPerSecond']);
    return Object.freeze({itemId:id(raw.itemId),mode:oneOf(raw.mode,['loop','once','bounce']),stepsPerSecond:number(raw.stepsPerSecond,0.1,20,'кроків/с')});
  }),a=>a.itemId);
  const actions=unique(array(value.actions,MAX_ACTIONS,raw=>{
    plain(raw,['id','label','assignments'],['clickSource']);
    if(typeof raw.label!=='string'||!raw.label.trim()||raw.label.length>100)throw Error('Назва дії має містити від 1 до 100 символів.');
    return Object.freeze({id:id(raw.id),label:raw.label,assignments:array(raw.assignments,MAX_ASSIGNMENTS,copyAssignment),
      ...(Object.hasOwn(raw,'clickSource')?{clickSource:copyClickSource(raw.clickSource)}:{})});
  }),a=>a.id);
  unique(actions.flatMap(a=>a.clickSource?[a.clickSource]:[]),source=>source.id);
  let ticker:TickerSettings|null=null;
  if(value.ticker!==null){
    plain(value.ticker,['actionId','intervalMs']);
    ticker=Object.freeze({actionId:value.ticker.actionId===null?null:id(value.ticker.actionId),intervalMs:number(value.ticker.intervalMs,100,60000,'інтервал (мс)')});
  }
  return Object.freeze({animations,actions,ticker,tone:value.tone===null?null:copyTone(value.tone)});
}
