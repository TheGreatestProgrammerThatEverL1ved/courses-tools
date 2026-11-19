import {fail} from '../contract.ts';
import type {RealAst,Limits} from '../contract.ts';
import type {Rational} from '../exact-exponent.ts';
import type {createExponentProof} from '../exact-exponent.ts';
import {COLLECTION_LIMITS} from '../collections-operators.ts';
export const generatorKey=(namespace:string,keys:readonly string[])=>'G'+[namespace,...keys].map(key=>key.length+':'+key).join('');
export function progressionNumber(start:number,step:number,index:number):number{
 const simple=start+step*index;if(Number.isFinite(simple))return simple;
 const scale=Math.max(Math.abs(start),Math.abs(step)),value=(start/scale+(step/scale)*index)*scale;
 if(!Number.isFinite(value))fail('nonfinite-result','Переповнення елемента діапазону.');return value;
}
/** One bounded arithmetic progression, rounded once when source p/q is proved.
 * A three-term source stores the second value, not an unexplained step. */
export function realizeRange(args:readonly RealAst[],numeric:readonly number[],proof:ReturnType<typeof createExponentProof>,scope:ReadonlyMap<string,number>,limits:Limits,charge:()=>void){
 const start=args[0],end=args.at(-1)!,step:RealAst=args.length===3?['Subtract',args[1],args[0]]:1;
 const a=proof.get(start,scope),d=proof.get(step,scope),stop=proof.get(end,scope);
 const stepValue=d?proof.toFloat64(d):numeric.length===3?numeric[1]-numeric[0]:1;
 if(!Number.isFinite(stepValue)||stepValue===0)fail('domain-error','Діапазон потребує скінченного ненульового кроку.',{reason:'range-step'});
 let count:number;
 const ratio=proof.get(['Divide',['Subtract',end,start],step],scope);
 if(ratio){
  const size=ratio.numerator<0n?0n:ratio.numerator/ratio.denominator+1n;
  if(size>BigInt(COLLECTION_LIMITS.maxElements))fail('operation-budget','Діапазон перевищує 4096 елементів.');count=Number(size);
 }else{
  const from=numeric[0],to=numeric.at(-1)!;
  if(stepValue>0?from>to:from<to)count=0;
  else{
   const span=to-from,q=Number.isFinite(span)?span/stepValue:to/stepValue-from/stepValue;
   if(!Number.isFinite(q)||q>=COLLECTION_LIMITS.maxElements)fail('operation-budget','Діапазон перевищує 4096 елементів.');
   count=Math.floor(q)+1;
   const inside=(i:number)=>stepValue>0?progressionNumber(from,stepValue,i)<=to:progressionNumber(from,stepValue,i)>=to;
   let adjustments=0;while(count>0&&!inside(count-1)&&adjustments++<4)count--;
   while(count<COLLECTION_LIMITS.maxElements&&inside(count)&&adjustments++<4)count++;
   if(adjustments>=4||count===COLLECTION_LIMITS.maxElements&&inside(count))fail('operation-budget','Не вдалося обмежити діапазон у числовому бюджеті.');
  }
 }
 const values:number[]=[],origins:RealAst[]=[];
 let common:Rational|undefined,increment=0n;
 if(a&&d&&stop){
  let x=a.denominator,y=d.denominator;while(y){charge();[x,y]=[y,x%y];}
  common={numerator:a.numerator*(d.denominator/x),denominator:a.denominator*(d.denominator/x)};increment=d.numerator*(a.denominator/x);
 }
 for(let i=0;i<count;i++){
  charge();let value:number;
  if(common){const rational={numerator:common.numerator+BigInt(i)*increment,denominator:common.denominator};if([rational.numerator,rational.denominator].some(n=>(n<0n?-n:n).toString(2).length>limits.maxRationalBits))fail('operation-budget','Перевищено точний бюджет діапазону.');value=proof.toFloat64(rational);}
  else value=progressionNumber(numeric[0],stepValue,i);
  if(!Number.isFinite(value))fail('nonfinite-result','Елемент діапазону не є скінченним.');
  if(i&&!(stepValue>0?value>values[i-1]:value<values[i-1]))fail('domain-error','Крок діапазону замалий для розрізнення елементів Float64.',{reason:'unrepresentable-range'});
  values.push(value);origins.push(['ProgressionTerm',start,step,i]);
 }
 return {values,origins,step,stepValue,end,count};
}
