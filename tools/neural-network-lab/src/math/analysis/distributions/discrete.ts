import {fail} from '../../contract.ts';
import {floatUnits,isExactProbabilityRatio,ONE_UNITS,probabilityRatio,probabilityThreshold} from './dyadic.ts';
import {budget,noop,Sum,type Check} from './special.ts';

const MAX_ATOMS=10_000;
/** Internal AST transport, not an authored source limit. A discrete payload
 * has at most MAX_ATOMS support/mass pairs and at most MAX_ATOMS input
 * weights across all groups. Budget for three finite Float64 decimals plus
 * the JSON delimiters per input and a fixed envelope. */
export const DISTRIBUTION_LITERAL_UNITS=88*MAX_ATOMS+128;
const FIRST_NORMAL=2**-1022;
export type Atom=readonly [value:number,mass:number];
export type DiscreteParameters={
  atoms:readonly Atom[];
  /** Positive raw weights, grouped by atom, for inexact or tiny Float64 masses. */
  rawWeights?:readonly (readonly number[])[];
};
const requiresRaw=(units:bigint,total:bigint,mass:number)=>
  mass<=FIRST_NORMAL||!isExactProbabilityRatio(units,total,mass);

export function exactRecord(v:unknown,keys:readonly string[]):v is Record<string,unknown>{
  return v!==null&&typeof v==='object'&&Object.getPrototypeOf(v)===Object.prototype&&
    Reflect.ownKeys(v).length===keys.length&&keys.every(key=>ownData(v,key));
}
function ownData(v:object,key:string):boolean{
  const d=Object.getOwnPropertyDescriptor(v,key);
  return d?.enumerable===true&&Object.hasOwn(d,'value');
}
export function denseArray(v:unknown,size?:number,check:Check=noop):v is readonly unknown[]{
  if(!Array.isArray(v)||Object.getPrototypeOf(v)!==Array.prototype||v.length>(size??MAX_ATOMS)||
    (size!==undefined&&v.length!==size)||Reflect.ownKeys(v).length!==v.length+1)return false;
  for(let i=0;i<v.length;i++){check();if(!ownData(v,String(i)))return false;}
  return true;
}
export const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
export const canonical=(v:unknown):v is number=>finite(v)&&!Object.is(v,-0);
export const parameterError=()=>fail('domain-error','Неприпустимі параметри розподілу.',{reason:'distribution-parameters'});

export function createAtoms(values:unknown,weights:unknown,check:Check):DiscreteParameters{
  if(Array.isArray(values)&&values.length>MAX_ATOMS)return budget();
  if(!denseArray(values,undefined,check)||values.length===0||
    (weights!==undefined&&(!denseArray(weights,undefined,check)||weights.length!==values.length)))
    return parameterError();
  const wList=weights as readonly unknown[]|undefined;
  const groups=new Map<number,{weights:number[];units:bigint}>();
  let total=0n;
  for(let i=0;i<values.length;i++){
    check();
    const x=values[i],w=wList===undefined?1:wList[i];
    if(!finite(x)||!finite(w)||w<0)return parameterError();
    if(w===0)continue;
    let group=groups.get(x);
    if(!group)groups.set(x,group={weights:[],units:0n});
    const units=floatUnits(w);
    group.weights.push(w);group.units+=units;total+=units;
  }
  if(!total)return parameterError();
  const sorted=[...groups].sort(([x],[y])=>{check();return x<y?-1:x>y?1:0;});
  const atoms:Atom[]=[];
  let needsRaw=false;
  for(const [x,{units}] of sorted){
    check();
    const mass=probabilityRatio(units,total);
    needsRaw||=requiresRaw(units,total,mass);
    atoms.push(Object.freeze([x===0?0:x,mass]));
  }
  return needsRaw?{atoms:Object.freeze(atoms),rawWeights:Object.freeze(sorted.map(([,group])=>
    Object.freeze(group.weights.sort((a,b)=>{check();return a<b?-1:a>b?1:0;}))))}:{atoms:Object.freeze(atoms)};
}

export function isAtoms(v:unknown):v is readonly Atom[]{
  if(!denseArray(v)||v.length===0)return false;
  const total=new Sum();
  let last=-Infinity;
  for(const atom of v){
    if(!denseArray(atom,2))return false;
    const [x,mass]=atom;
    if(!canonical(x)||x<=last||!canonical(mass)||mass<=0||mass>1)return false;
    last=x;total.add(mass);
  }
  return v.length===1?total.value===1:Math.abs(total.value-1)<=2*Number.EPSILON;
}

export function isWeightedAtoms(v:unknown,raw:unknown):boolean{
  if(!denseArray(v)||!v.length||!denseArray(raw,v.length))return false;
  let last=-Infinity,count=0,total=0n,needsRaw=false;
  const units:bigint[]=[];
  for(let i=0;i<v.length;i++){
    const atom=v[i], group=raw[i];
    if(!denseArray(atom,2)||!denseArray(group)||!group.length)return false;
    const [x,m]=atom;
    if(!canonical(x)||x<=last||!canonical(m)||m<0||m>1)return false;
    last=x;
    let sum=0n,prev=0;
    for(const w of group){
      if(!finite(w)||w<=0||w<prev||++count>MAX_ATOMS)return false;
      prev=w;sum+=floatUnits(w);
    }
    total+=sum;units.push(sum);
  }
  return units.every((u,i)=>{
    const m=(v[i] as Atom)[1];
    if(probabilityRatio(u,total)!==m)return false;
    needsRaw||=requiresRaw(u,total,m);
    return true;
  })&&needsRaw;
}

function bound(atoms:readonly Atom[],x:number,inclusive:boolean,check:Check):number{
  let lo=0,hi=atoms.length;
  while(lo<hi){
    check();
    const mid=(lo+hi)>>>1;
    const y=atoms[mid][0];
    if(y<x||(inclusive&&y===x))lo=mid+1;else hi=mid;
  }
  return lo;
}
export function atomPdf(atoms:readonly Atom[],x:number,check:Check):number{
  const atom=atoms[bound(atoms,x,false,check)];
  return atom?.[0]===x?atom[1]:0;
}
function rawSums(weights:readonly (readonly number[])[],check:Check):{sums:bigint[];total:bigint}{
  let total=0n;
  const sums=weights.map(group=>{
    let sum=0n;
    for(const w of group){check();sum+=floatUnits(w);}
    total+=sum;
    return sum;
  });
  return {sums,total};
}
function mass(d:DiscreteParameters,i:number,j:number,check:Check):number{
  if(i===j)return 0;
  if(i===0&&j===d.atoms.length)return 1;
  let part=0n;
  if(d.rawWeights){
    const {sums,total}=rawSums(d.rawWeights,check);
    for(;i<j;i++){check();part+=sums[i];}
    return probabilityRatio(part,total);
  }
  for(;i<j;i++){check();part+=floatUnits(d.atoms[i][1]);}
  return part>=ONE_UNITS?1:probabilityRatio(part,ONE_UNITS);
}
export function atomCdf(d:DiscreteParameters,x:number,check:Check):number{
  return mass(d,0,bound(d.atoms,x,true,check),check);
}
export function atomSf(d:DiscreteParameters,x:number,check:Check):number{
  return mass(d,bound(d.atoms,x,true,check),d.atoms.length,check);
}
export function atomInterval(d:DiscreteParameters,l:number,r:number,check:Check):number{
  return mass(d,bound(d.atoms,l,false,check),bound(d.atoms,r,true,check),check);
}
export function atomQuantile(d:DiscreteParameters,p:number,check:Check):number{
  const {atoms,rawWeights}=d;
  if(p===0)return atoms[0][0];
  if(p===1)return atoms[atoms.length-1][0];
  // Invert the same prefix probabilities as CDF, not their separately
  // rounded survival complements. On a rounded plateau choose its start.
  const raw=rawWeights?rawSums(rawWeights,check):undefined;
  const limit=probabilityThreshold(p,raw?.total??ONE_UNITS);
  let prefix=0n;
  for(let i=0;i<atoms.length-1;i++){
    check();
    prefix+=raw?raw.sums[i]:floatUnits(atoms[i][1]);
    if(prefix>=limit)return atoms[i][0];
  }
  return atoms[atoms.length-1][0];
}
