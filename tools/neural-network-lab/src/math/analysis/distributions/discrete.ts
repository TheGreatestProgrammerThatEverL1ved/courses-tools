import {fail} from '../../contract.ts';
import {budget,noop,Sum,unit,type Check} from './special.ts';

const MAX_ATOMS=10_000;
export type Atom=readonly [value:number,mass:number];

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

export function createAtoms(values:unknown,weights:unknown,check:Check):readonly Atom[]{
  if(Array.isArray(values)&&values.length>MAX_ATOMS)return budget();
  if(!denseArray(values,undefined,check)||values.length===0||
    (weights!==undefined&&(!denseArray(weights,undefined,check)||weights.length!==values.length)))
    return parameterError();
  const wList=weights as readonly unknown[]|undefined;
  const groups=new Map<number,{max:number,sum:Sum}>();
  let max=0;
  for(let i=0;i<values.length;i++){
    check();
    const x=values[i],w=wList===undefined?1:wList[i];
    if(!finite(x)||!finite(w)||w<0)return parameterError();
    if(w===0)continue;
    let group=groups.get(x);
    if(!group||w>group.max)groups.set(x,group={max:w,sum:new Sum()});
    max=Math.max(max,w);
  }
  if(!max)return parameterError();
  for(let i=0;i<values.length;i++){
    check();
    const w=(wList===undefined?1:wList[i]) as number;
    if(w>0){const g=groups.get(values[i] as number)!;g.sum.add(w/g.max);}
  }
  // Divide by the maximum without overflowing either the duplicate sum
  // or the total. Preserve groups of tiny weights before dividing.
  const atoms:Atom[]=[];
  const total=new Sum();
  for(const [x,{max:local,sum}] of groups){
    check();
    const scaled=local<=Number.MAX_VALUE/sum.value?(local*sum.value)/max:(local/max)*sum.value;
    total.add(scaled);
    atoms.push([x===0?0:x,scaled]);
  }
  atoms.sort(([x],[y])=>{check();return x<y?-1:x>y?1:0;});
  const out:Atom[]=[];
  for(const [x,weight] of atoms){
    check();
    const mass=weight/total.value;
    if(mass>0)out.push(Object.freeze([x,mass]));
  }
  return Object.freeze(out);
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
function mass(atoms:readonly Atom[],i:number,j:number,check:Check):number{
  const sum=new Sum();
  for(;i<j;i++){check();sum.add(atoms[i][1]);}
  return unit(sum.value);
}
export function atomCdf(atoms:readonly Atom[],x:number,check:Check):number{
  const i=bound(atoms,x,true,check);
  return i===atoms.length?1:mass(atoms,0,i,check);
}
export function atomSf(atoms:readonly Atom[],x:number,check:Check):number{
  const i=bound(atoms,x,true,check);
  return i===0?1:mass(atoms,i,atoms.length,check);
}
export function atomInterval(atoms:readonly Atom[],l:number,r:number,check:Check):number{
  return mass(atoms,bound(atoms,l,false,check),bound(atoms,r,true,check),check);
}
export function atomQuantile(atoms:readonly Atom[],p:number,check:Check):number{
  if(p===0)return atoms[0][0];
  if(p===1)return atoms[atoms.length-1][0];
  const sum=new Sum();
  if(p<=0.5){
    for(const [x,w] of atoms){
      check();sum.add(w);
      if(sum.value>=p)return x;
    }
  }else{
    for(let i=atoms.length-1;i>=0;i--){
      check();sum.add(atoms[i][1]);
      const previous=atoms[i-1];
      if(previous&&previous[1]>4*Number.EPSILON&&Math.abs(sum.value-(1-p))<=4*Number.EPSILON){
        // Reconcile rounded, observable CDF jumps with their published
        // prefix sum. Otherwise use the better-resolved right tail.
        if(mass(atoms,0,i,check)<p)return atoms[i][0];
        continue;
      }
      if(sum.value>1-p)return atoms[i][0];
    }
    return atoms[0][0];
  }
  return budget();
}
