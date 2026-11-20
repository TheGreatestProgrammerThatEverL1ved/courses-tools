import {fail} from '../../math/contract.ts';
import type {CalculatorValue,CalculatorResult} from '../../calculator/dependencies.ts';
import type {NumericColor,NumericList,ColumnSlots} from '../../math/contract.ts';
import {copyColumnSlots} from '../../math/column-slots.ts';
import {colorHex} from '../../math/colors.ts';
export const PRESENTATION_FIELDS=Object.freeze({
 curveColor:'color',pointColor:'color',curveWidth:'number',curveOpacity:'number',curveLine:'number',
 pointSize:'number',pointOpacity:'number',pointFilled:'condition',visible:'condition',
 curveLabel:'template',pointLabel:'template',curveLabelVisible:'condition',pointLabelVisible:'condition',
} as const);
export type PresentationField=keyof typeof PRESENTATION_FIELDS;
export type PresentationSources=Readonly<Partial<Record<PresentationField,string>>>;
export interface PresentationLabels {readonly kind:'labels';readonly values:readonly string[];readonly keys:readonly string[];readonly slots?:ColumnSlots}
export type PresentationValue=number|string|NumericColor|NumericList|PresentationLabels;
export type PresentationResults=Readonly<Partial<Record<PresentationField,CalculatorResult<PresentationValue>>>>;
export const PRESENTATION_LIMITS=Object.freeze({sourceLength:1000,templateLength:4000,templateExpressions:16,labelLength:120});
export function copyPresentationSources(input:unknown):PresentationSources{
 if(!input||typeof input!=='object'||Array.isArray(input)||![Object.prototype,null].includes(Object.getPrototypeOf(input)))throw Error('Потрібні формули вигляду.');
 const ds=Object.getOwnPropertyDescriptors(input),copy:Partial<Record<PresentationField,string>>={};
 for(const key of Reflect.ownKeys(ds)){
  if(typeof key!=='string'||!Object.hasOwn(PRESENTATION_FIELDS,key)||!('value'in ds[key]))throw Error('Невідоме поле або getter формули вигляду.');
  const field=key as PresentationField,value=ds[key].value,limit=PRESENTATION_FIELDS[field]==='template'?PRESENTATION_LIMITS.templateLength:PRESENTATION_LIMITS.sourceLength;
  if(typeof value!=='string'||value.length>limit)throw Error('Формула вигляду перевищує ліміт source.');copy[field]=value;
 }
 return Object.freeze(copy);
}
export function presentationSourceLength(input:PresentationSources|undefined):number{return input?Object.values(input).reduce((n,s)=>n+(s?.length??0),0):0;}
export type TemplatePart={readonly kind:'literal';readonly text:string}|{readonly kind:'expression';readonly source:string};
function* templateParts(source:string):Generator<TemplatePart&{readonly unclosed?:true}>{
 let cursor=0;
 while(cursor<source.length){
   const open=source.indexOf('${',cursor);if(open<0){yield {kind:'literal',text:source.slice(cursor)};break;}
   if(open>cursor)yield {kind:'literal',text:source.slice(cursor,open)};let depth=1,end=open+2;
   for(;end<source.length&&depth;end++){if(source[end]==='{')depth++;else if(source[end]==='}')depth--;}
   yield {kind:'expression',source:source.slice(open+2,depth?end:end-1),...(depth?{unclosed:true as const}:{})};
   cursor=end;
 }
}
/** Capability discovery also sees authored draft interpolations, without
 * validating (or treating literal label text as) mathematical source. */
export function* presentationExpressions(sources?:PresentationSources):Generator<string>{
 for(const [field,source] of Object.entries(sources??{})){
  if(PRESENTATION_FIELDS[field as PresentationField]!=='template')yield source;
  else for(const part of templateParts(source))if(part.kind==='expression')yield part.source;
 }
}
export function presentationTemplate(source:string):readonly TemplatePart[]{
 const parts:TemplatePart[]=[];let count=0;
 for(const part of templateParts(source)){
  if(part.unclosed)fail('syntax-error','Незакритий вираз ${…} у підписі.');
  if(part.kind==='expression'){
   if(!part.source.trim())fail('syntax-error','Порожній вираз ${…} у підписі.');
   if(++count>PRESENTATION_LIMITS.templateExpressions||part.source.length>PRESENTATION_LIMITS.sourceLength)fail('source-budget','Завеликий шаблон підпису.');
  }
  parts.push(part);
 }
 return parts;
}
function numberAllowed(field:PresentationField,n:number):boolean{
 if(!Number.isFinite(n))return false;
 switch(field){
  case 'curveWidth':return n>=1&&n<=12;
  case 'pointSize':return n>=1&&n<=20;
  case 'curveOpacity':case 'pointOpacity':return n>=0&&n<=1;
  case 'curveLine':return Number.isInteger(n)&&n>=0&&n<=2;
  default:return n===0||n===1;
 }
}
export function isPresentationValue(field:PresentationField,value:unknown):value is PresentationValue{
 const type=PRESENTATION_FIELDS[field];
 if(type==='template')return typeof value==='string'&&value.length<=PRESENTATION_LIMITS.labelLength||!!value&&typeof value==='object'&&'kind'in value&&value.kind==='labels';
 if(type==='color'&&value&&typeof value==='object'&&'kind'in value&&value.kind==='color')return true;
 if(type!=='color'&&typeof value==='number')return numberAllowed(field,value);
 if(!value||typeof value!=='object'||!('kind'in value)||value.kind!=='list')return false;
 const list=value as NumericList;if(!Array.isArray(list.values))return false;
 return type==='color'?(list.elementType==='color'||list.elementType==='empty'):(list.elementType==='scalar'||list.elementType==='empty')&&list.values.every(n=>typeof n==='number'&&numberAllowed(field,n));
}
export function presentationValue(field:PresentationField,value:CalculatorValue):PresentationValue{
 const result=value.kind==='scalar'?value.value:value;
 if(!isPresentationValue(field,result))fail('invalid-type',PRESENTATION_FIELDS[field]==='color'?'Формула кольору потребує color або списку кольорів.':'Значення вигляду має неправильний тип або виходить за межі налаштування.',{reason:field});return result;
}
export function formatLabelValue(value:CalculatorValue):string{
 switch(value.kind){
  case 'scalar':return String(value.value);
  case 'point':return '('+value.coordinates.join(', ')+')';
  case 'color':return colorHex(value);
  case 'list':return '['+value.values.slice(0,8).map(v=>typeof v==='number'?String(v):v.kind==='color'?colorHex(v):'('+v.coordinates.join(', ')+')').join(', ')+(value.values.length>8?', …':'')+']';
  default:return fail('invalid-type','У підпис можна підставити значення, а не функцію чи полігон.');
 }
}
export function presentationLabel(parts:readonly TemplatePart[],values:readonly CalculatorValue[],check:()=>void=()=>{}):string|PresentationLabels{
 const lists=values.filter((value):value is NumericList=>value.kind==='list');
 const format=(selected:readonly CalculatorValue[])=>{let i=0;const text=parts.map(part=>part.kind==='literal'?part.text:formatLabelValue(selected[i++])).join('');if(text.length>PRESENTATION_LIMITS.labelLength)fail('source-budget','Обчислений підпис перевищує 120 символів.');return text;};
 if(!lists.length)return format(values);
 const length=Math.max(...lists.map(list=>list.slots?.length??list.values.length));
 if(lists.some(list=>!list.slots&&list.values.length!==length))fail('invalid-type','Списки в шаблоні підпису потребують однакових довжин.');
 const positions=new Map(lists.map(list=>[list,list.slots?new Map(list.slots.positions.map((p,i)=>[p,i])):undefined]));
 const texts:string[]=[],keys:string[]=[],kept:number[]=[];
 for(let position=0;position<length;position++){check();
  const index=new Map(lists.map(list=>[list,list.slots?positions.get(list)!.get(position):position]));if(lists.some(list=>index.get(list)===undefined))continue;
  const selected=values.map(value=>{if(value.kind!=='list')return value;const element=value.values[index.get(value)!];return typeof element==='number'?{kind:'scalar' as const,value:element}:element;});
  texts.push(format(selected));keys.push(lists[0].keys[index.get(lists[0])!]);kept.push(position);
 }
 return Object.freeze({kind:'labels',values:Object.freeze(texts),keys:Object.freeze(keys),...(lists.some(l=>l.slots)?{slots:copyColumnSlots({length,positions:kept},texts.length)}:{})});
}
