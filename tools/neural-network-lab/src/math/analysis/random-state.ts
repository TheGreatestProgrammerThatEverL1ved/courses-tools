import type {ListElement,RealAst} from '../contract.ts';
import {isDistributionOperator} from './statistical-operators.ts';

export interface RandomValue {readonly scalar:boolean;readonly values:readonly ListElement[]}
export interface RandomSample extends RandomValue {readonly site:string;readonly recipe:string}
export type RandomSamples=readonly RandomSample[];
export const MAX_RANDOM_VALUES=4096;
const MAX_SITES=64;
const own=(v:unknown,keys:readonly string[]):v is Record<string,unknown>=>!!v&&typeof v==='object'&&Object.getPrototypeOf(v)===Object.prototype&&
  Reflect.ownKeys(v).length===keys.length&&keys.every(k=>{const d=Object.getOwnPropertyDescriptor(v,k);return !!d&&d.enumerable&&'value' in d;});
const finite=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n);
const canon=(n:number)=>n===0?0:n;
function numericSampleReceiver(node:unknown):boolean{
  while(Array.isArray(node)){
    if(isDistributionOperator(node[0])||node[0]==='distributionliteral')return true;
    if(node[0]==='Delimiter'||node[0]==='Restrict'||node[0]==='TableScope')node=node[1];
    else if(node[0]==='WithArguments')node=node.at(-1);
    else if(node[0]==='ScopedWith')node=node[2];
    else break;
  }
  return false;
}
function recipeShape(recipe:string,scalar:boolean,values:readonly ListElement[]):boolean{
  let node:unknown;try{node=JSON.parse(recipe);}catch{return false;}
  if(!Array.isArray(node)||node[0]!=='random'&&node[0]!=='samplerandom')return false;
  const offset=node[0]==='random'?1:2;
  if(node.length<offset||node.length>offset+2||scalar!==(node.length===offset))return false;
  if(offset===1&&values.some(n=>typeof n!=='number'||n<0||n>=1))return false;
  if(offset===2&&numericSampleReceiver(node[1])&&values.some(n=>typeof n!=='number'))return false;
  const arg=node[offset] as unknown,literal=typeof arg==='number'?arg:
    arg&&typeof arg==='object'&&'num' in arg&&typeof arg.num==='string'?Number(arg.num):undefined;
  return literal===undefined||Number.isSafeInteger(literal)&&literal>=0&&literal===values.length;
}
function copyArray(v:unknown,max:number):unknown[]{
  if(!Array.isArray(v)||Object.getPrototypeOf(v)!==Array.prototype||v.length>max||Reflect.ownKeys(v).length!==v.length+1)
    throw Error('Некоректний масив випадкової вибірки.');
  return Array.from({length:v.length},(_,i)=>{
    const d=Object.getOwnPropertyDescriptor(v,String(i));if(!d||!d.enumerable||!('value'in d))throw Error('Вибірка містить пропуск або accessor.');return d.value;
  });
}
export function copyRandomElement(v:unknown):ListElement{
  if(finite(v))return canon(v);
  if(own(v,['kind','coordinates'])&&v.kind==='point'){
    const c=copyArray(v.coordinates,2);
    if(c.length===2&&c.every(finite))return Object.freeze({kind:'point',coordinates:Object.freeze([canon(c[0]),canon(c[1])]) as readonly [number,number]});
  }
  if(own(v,['kind','rgb'])&&v.kind==='color'){
    const c=copyArray(v.rgb,3);
    if(c.length===3&&c.every(x=>finite(x)&&x>=0&&x<=1))return Object.freeze({kind:'color',rgb:Object.freeze(c.map(x=>canon(x as number))) as unknown as readonly [number,number,number]});
  }
  throw Error('Вибірка має містити скінченні числа, точки або кольори.');
}
export function copyRandomSamples(v:unknown):RandomSamples{
  let size=0;const sites=new Set<string>();
  const samples=copyArray(v,MAX_SITES).map(entry=>{
    if(!own(entry,['site','recipe','scalar','values'])||typeof entry.site!=='string'||entry.site.length>1024||! /^(?:\/[1-9]\d*)*$/.test(entry.site)
      ||typeof entry.recipe!=='string'||!entry.recipe||entry.recipe.length>20_000
      ||sites.has(entry.site)||typeof entry.scalar!=='boolean')throw Error('Некоректне джерело випадкової вибірки.');
    sites.add(entry.site);
    const values=copyArray(entry.values,MAX_RANDOM_VALUES).map(copyRandomElement);
    const kinds=new Set(values.map(x=>typeof x==='number'?'scalar':x.kind));
    size+=values.length;
    if(kinds.size>1||entry.scalar&&values.length!==1||size>MAX_RANDOM_VALUES||!recipeShape(entry.recipe,entry.scalar,values))
      throw Error('Некоректний тип або розмір випадкової вибірки.');
    return Object.freeze({site:entry.site,recipe:entry.recipe,scalar:entry.scalar,values:Object.freeze(values)});
  });
  return Object.freeze(samples);
}
export const randomSamplesLength=(samples?:RandomSamples)=>samples?.reduce((n,s)=>n+s.site.length+s.recipe.length+32+s.values.length*32,0)??0;

/** Data-only operands, embedded in the derived AST, never authored MathJSON. */
export function randomMetadata(input:string):{owner:string;site:string;recipe:string;sample?:RandomSample}{
  let raw:unknown;try{raw=JSON.parse(input);}catch{throw Error('Некоректний запис випадкового вузла.');}
  if(!Array.isArray(raw)||raw.length!==4||typeof raw[0]!=='string'||!raw[0]||raw[0].length>128||typeof raw[1]!=='string'
    ||raw[1].length>1024||! /^(?:\/[1-9]\d*)*$/.test(raw[1])||typeof raw[2]!=='string'||!raw[2]||raw[2].length>20_000)throw Error('Некоректна адреса випадкового вузла.');
  const sample=raw[3]===null?undefined:copyRandomSamples([raw[3]])[0];
  if(sample&&(sample.site!==raw[1]||sample.recipe!==raw[2]))throw Error('Вибірка належить іншому вузлу.');
  return {owner:raw[0],site:raw[1],recipe:raw[2],sample};
}
export const randomElementAst=(v:ListElement):RealAst=>typeof v==='number'?{num:String(v)}:v.kind==='point'?['Point',...v.coordinates]:['Rgb',...v.rgb.map(x=>x*255)];
