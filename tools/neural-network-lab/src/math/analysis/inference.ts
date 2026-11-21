import {fail} from '../contract.ts';
import {createDistribution,distributionCdf,distributionQuantile,distributionSf,distributionTwoSided,symmetricCentralCutoff} from './distributions/index.ts';
import {add,sub,mul,div,exact,rounded} from '../../plot/viewport-exact.ts';
import type {Rational} from '../../plot/viewport-exact.ts';

export type Alternative=-1|0|1;
type Data=number|readonly number[];
export interface Confidence {
  readonly kind:'confidence';
  readonly level:number;
  readonly lower?:number;
  readonly upper?:number;
}
type ExactRatio={readonly n:string;readonly d:string};
type MeanModel={readonly kind:'z'|'t'|'welch'|'paired';readonly center:ExactRatio;readonly variance:ExactRatio;readonly dof?:number};
type ProportionModel={readonly kind:'proportion';readonly successes:number;readonly n:number}
  |{readonly kind:'proportion-two';readonly successes:number;readonly n:number;readonly successes2:number;readonly n2:number};
export type HypothesisModel=MeanModel|ProportionModel;
export interface LocationTest {
  readonly kind:'test-result';
  readonly mode:'location';
  readonly model:HypothesisModel;
  readonly score:number;readonly p:number;readonly pleft:number;readonly pright:number;
  readonly estimate:number;readonly null:number;readonly stderr:number;readonly dof?:number;
  readonly alternative:Alternative;readonly conf:Confidence;
}
export interface ChiTest {
  readonly kind:'test-result';
  readonly mode:'contingency'|'goodness-of-fit';
  readonly score:number;readonly p:number;readonly dof:number;
  readonly observed:readonly (readonly number[])[];
  readonly expected:readonly (readonly number[])[];
}
export type TestResult=LocationTest|ChiTest;
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
const probability=(v:unknown):v is number=>finite(v)&&v>=0&&v<=1;
const count=(v:unknown):v is number=>finite(v)&&Number.isSafeInteger(v)&&v>=0;
const levelOk=(v:unknown):v is number=>finite(v)&&v>0&&v<1;
const alternativeOk=(v:unknown):v is Alternative=>v===-1||v===0||v===1;
const plain=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&Object.getPrototypeOf(v)===Object.prototype;
const read=(v:Record<string,unknown>,key:string)=>Object.getOwnPropertyDescriptor(v,key)?.value;
const fields=(v:Record<string,unknown>,required:readonly string[],optional:readonly string[]=[])=>{
  const keys=Reflect.ownKeys(v);
  return keys.length>=required.length&&required.every(k=>Object.hasOwn(v,k))&&keys.every(k=>typeof k==='string'
    &&(required.includes(k)||optional.includes(k))&&(()=>{const d=Object.getOwnPropertyDescriptor(v,k)!;return d.enumerable&&'value'in d;})());
};
const solid=(v:unknown,max:number):v is unknown[]=>Array.isArray(v)&&Object.getPrototypeOf(v)===Array.prototype
  &&v.length<=max&&Reflect.ownKeys(v).length===v.length+1&&Array.from({length:v.length},(_,i)=>{
    const d=Object.getOwnPropertyDescriptor(v,i);return !!d&&d.enumerable&&'value'in d;
  }).every(Boolean);
export function isConfidence(v:unknown):v is Confidence{
  return plain(v)&&fields(v,['kind','level'],['lower','upper'])&&v.kind==='confidence'&&levelOk(v.level)&&
    (Object.hasOwn(v,'lower')?finite(v.lower):Object.hasOwn(v,'upper'))&&(!Object.hasOwn(v,'upper')||finite(v.upper))
    &&(!finite(v.lower)||!finite(v.upper)||v.lower<=v.upper);
}
function isModel(v:unknown):v is HypothesisModel{
  if(!plain(v))return false;
  const kind=read(v,'kind');
  if(kind==='proportion'||kind==='proportion-two'){
    return fields(v,kind==='proportion'?['kind','successes','n']:['kind','successes','n','successes2','n2'])
      &&count(v.n)&&v.n>0&&count(v.successes)&&v.successes<=v.n
      &&(kind==='proportion'||count(v.n2)&&v.n2>0&&count(v.successes2)&&v.successes2<=v.n2);
  }
  return (kind==='z'||kind==='t'||kind==='welch'||kind==='paired')&&fields(v,kind==='z'?['kind','center','variance']:['kind','center','variance','dof'])
    &&isRatio(v.center,700)&&finite(rounded(fromRatio(v.center)))&&isRatio(v.variance,1400)&&
    /^[1-9]/.test(v.variance.n)&&(kind==='z'||finite(v.dof)&&v.dof>=1);
}
function isRatio(v:unknown,max:number):v is ExactRatio{
  return plain(v)&&fields(v,['n','d'])&&typeof v.n==='string'&&typeof v.d==='string'&&v.n.length<=max&&v.d.length<=max
    &&/^(?:0|-?[1-9]\d*)$/.test(v.n)&&/^[1-9]\d*$/.test(v.d);
}
export function isTestResult(v:unknown):v is TestResult{
  if(!plain(v)||read(v,'kind')!=='test-result')return false;
  const mode=read(v,'mode');
  if(mode==='location'){
    if(!fields(v,['kind','mode','model','score','p','pleft','pright','estimate','null','stderr','alternative','conf'],['dof'])
      ||!isModel(v.model)||!probability(v.p)||!finite(v.score)||!probability(v.pleft)||!probability(v.pright)||!finite(v.estimate)||!finite(v.null)
      ||!finite(v.stderr)||v.stderr<=0||!alternativeOk(v.alternative)||!isConfidence(v.conf))return false;
    const dof='dof'in v.model?v.model.dof:undefined;
     if(v.model.kind==='proportion'&&(!probability(v.null)||v.null===0||v.null===1)||v.model.kind==='proportion-two'&&v.null!==0)return false;
     const info=locationFields(v.model,v.null);
     if(v.estimate!==rounded(info.center)||v.stderr!==sqrtRounded(info.variance))return false;
    return (dof===undefined?!Object.hasOwn(v,'dof'):v.dof===dof)&&
      (v.alternative===-1?finite(v.conf.upper)&&!Object.hasOwn(v.conf,'lower'):v.alternative===1?finite(v.conf.lower)&&!Object.hasOwn(v.conf,'upper'):finite(v.conf.lower)&&finite(v.conf.upper));
  }
  if(mode!=='contingency'&&mode!=='goodness-of-fit'||!fields(v,['kind','mode','score','p','dof','observed','expected'])
    ||!probability(v.p)||!finite(v.score)||v.score<0||!count(v.dof)||v.dof<1||!solid(v.observed,128)||!solid(v.expected,128)||v.observed.length!==v.expected.length)return false;
  const cols=Array.isArray(v.observed[0])?v.observed[0].length:0;
  if(cols<2||v.observed.length*cols>4096||(mode==='contingency'?v.observed.length<2||v.dof!==(v.observed.length-1)*(cols-1):v.observed.length!==1||v.dof>=cols))return false;
  return v.observed.every(r=>solid(r,4096)&&r.length===cols&&r.every(count))
    &&v.expected.every(r=>solid(r,4096)&&r.length===cols&&r.every(x=>finite(x)&&x>0));
}

const bad=(message:string,reason='invalid-inference')=>fail('domain-error',message,{reason});
const number=(v:Data|undefined)=>finite(v)?v:fail('invalid-type','Для тесту потрібне скінченне число.');
const list=(v:Data|undefined):readonly number[]=>Array.isArray(v)?v:fail('invalid-type','Для тесту потрібен числовий список.');
const positive=(v:number,message:string)=>v>0&&finite(v)?v:bad(message);
const value=(v:number)=>finite(v)?v:fail('nonfinite-result','Поле статистичного тесту виходить за межі скінченних чисел.');
const size=(v:number,min:number)=>count(v)&&v>=min?v:bad(`Обсяг вибірки має бути цілим числом ≥ ${min}.`,'insufficient-data');
const fromRatio=(r:ExactRatio):Rational=>({n:BigInt(r.n),d:BigInt(r.d)});
const toRatio=(r:Rational):ExactRatio=>({n:String(r.n),d:String(r.d)});
const zero:Rational={n:0n,d:1n},one:Rational={n:1n,d:1n};
const int=(n:number):Rational=>({n:BigInt(n),d:1n});
const square=(r:Rational)=>mul(r,r);
const power2=(p:number):Rational=>p>=0?{n:1n<<BigInt(p),d:1n}:{n:1n,d:1n<<BigInt(-p)};
function root(r:Rational):Rational{
  if(r.n===0n)return zero;
  const e=2*Math.floor((r.n.toString(2).length-r.d.toString(2).length)/2);
  return mul(exact(Math.sqrt(rounded(div(r,power2(e))))),power2(e/2));
}
const sqrtRounded=(r:Rational)=>rounded(root(r));
function summary(n:number,at:(i:number)=>Rational,variance:boolean,check:()=>void){
  size(n,2);
  if(n>4096)fail('operation-budget','Тест перевищує 4096 спостережень.');
  let sum=zero,squares=zero;
  const origin=at(0);
  for(let i=0;i<n;i++){
    check();const delta=sub(at(i),origin);
    sum=add(sum,delta);if(variance)squares=add(squares,square(delta));
  }
  const offset=div(sum,int(n)),mean=add(origin,offset);
  const meanVariance=variance?div(sub(squares,mul(sum,offset)),mul(int(n),int(n-1))):zero;
  return {mean,n,meanVariance};
}
const settings=(args:readonly Data[],offset:number,defaultNull=0)=>{
  if(args.length>offset+3)fail('invalid-arity','Тест приймає лише null, альтернативу та довірчий рівень після даних.');
  const h=args[offset]===undefined?defaultNull:number(args[offset]),a=args[offset+1]===undefined?0:number(args[offset+1]),c=args[offset+2]===undefined?.95:number(args[offset+2]);
  if(!alternativeOk(a)||!levelOk(c))bad('Альтернатива: −1, 0 або 1; довірчий рівень строго між 0 та 1.');
  return {h,a:a as Alternative,c};
};
function proportionFields(model:ProportionModel,h:number){
  const n=int(model.n),p=div(int(model.successes),n),binomialVariance=(p:Rational,n:Rational)=>div(mul(p,sub(one,p)),n);
  if(model.kind==='proportion'){
    if(!probability(h))bad('Нульова пропорція має належати [0,1].');
    return {center:p,variance:binomialVariance(exact(h),n),ciVariance:binomialVariance(p,n)};
  }
  if(h!==0)bad('Об’єднаний двовибірковий z-тест пропорцій перевіряє лише рівність пропорцій.');
  const m=int(model.n2),q=div(int(model.successes2),m),pooled=div(add(int(model.successes),int(model.successes2)),add(n,m));
  return {center:sub(p,q),variance:mul(mul(pooled,sub(one,pooled)),add(div(one,n),div(one,m))),
    ciVariance:add(binomialVariance(p,n),binomialVariance(q,m))};
}
const isProportion=(m:HypothesisModel):m is ProportionModel=>m.kind==='proportion'||m.kind==='proportion-two';
function locationFields(model:HypothesisModel,h:number){
  if(isProportion(model))return proportionFields(model,h);
  const variance=fromRatio(model.variance);
  return {center:fromRatio(model.center),variance,ciVariance:variance};
}
const reference=(dof:number|undefined)=>createDistribution(dof===undefined?'normaldist':'tdist',dof===undefined?[0,1]:[dof]);
export function confidence(test:TestResult,level:number,check:()=>void):Confidence{
  if(test.mode!=='location')return bad('Для χ²-тесту цей довірчий інтервал не застосовується.');
  if(!levelOk(level))bad('Довірчий рівень має бути строго між 0 та 1.');
  const info=locationFields(test.model,test.null);
  const d=reference(test.dof),a=test.alternative;
  // At levels this small the central mass is linear (relative cubic
  // correction < 1e-19 for these reference laws, all with df >= 1).
  // Keep the scale factor rational so a subnormal cutoff is never rounded.
  const small=1e-10,cutoff=a===0&&level<small?mul(exact(symmetricCentralCutoff(d,small,check)),div(exact(level),exact(small)))
    :exact(value(a===0?symmetricCentralCutoff(d,level,check):distributionQuantile(d,level,check)));
  const margin=mul(root(info.ciVariance),cutoff);
  const lo=()=>value(rounded(sub(info.center,margin))),hi=()=>value(rounded(add(info.center,margin)));
  return {kind:'confidence',level,...(a!==-1?{lower:lo()}:{}),...(a!==1?{upper:hi()}:{})};
}
function finish(model:HypothesisModel,h:number,a:Alternative,c:number,check:()=>void):LocationTest{
  const dof=isProportion(model)?undefined:model.dof;
  const info=locationFields(model,h),delta=sub(info.center,exact(h));
  const scale=root(info.variance),stderr=positive(rounded(scale),'Стандартна похибка має бути додатною.');
  const score=value(rounded(div(delta,scale)));
  const d=reference(dof),pleft=distributionCdf(d,score,check),pright=distributionSf(d,score,check);
  const test:LocationTest={kind:'test-result',mode:'location',model,score,p:a===-1?pleft:a===1?pright:distributionTwoSided(d,score,check),
    pleft,pright,estimate:value(rounded(info.center)),null:h,stderr,...(dof===undefined?{}:{dof}),alternative:a,conf:{kind:'confidence',level:c}};
  return {...test,conf:confidence(test,c,check)};
}
export function changeNull(test:TestResult,h:number,check:()=>void):TestResult{
  return test.mode==='location'?finish(test.model,h,test.alternative,test.conf.level,check):bad('Нульове числове значення не застосовується до χ²-тесту.');
}
function means(op:'ztest'|'ztesttwo'|'ttest'|'ttesttwo'|'ttestpaired',args:readonly Data[],check:()=>void):LocationTest{
  const z=op==='ztest'||op==='ztesttwo';
  if(op==='ttestpaired'){
    const x=list(args[0]),y=list(args[1]);
    if(x.length!==y.length)bad('Парний t-тест потребує пар однакової довжини.');
    const s=summary(x.length,i=>sub(exact(number(x[i])),exact(number(y[i]))),true,check),{h,a,c}=settings(args,2);
    return finish({kind:'paired',center:toRatio(s.mean),variance:toRatio(s.meanVariance),dof:s.n-1},h,a,c,check);
  }
  const firstList=Array.isArray(args[0]);
  const two=op==='ztesttwo'||op==='ttesttwo'||Array.isArray(args[z?2:1]);
  type Moment={mean:Rational;n:number;meanVariance:Rational};
  const known=(mean:Rational,n:number,sd:number):Moment=>{
    if(sd<0||z&&sd===0)bad('Стандартне відхилення має бути допустимим для цього тесту.');
    return {mean,n,meanVariance:div(square(exact(sd)),int(n))};
  };
  const authored=(sample:Data|undefined,sd?:Data):Moment=>{
    const x=list(sample),s=summary(x.length,i=>exact(number(x[i])),!z,check);
    return z?known(s.mean,s.n,number(sd)):s;
  };
  let first:Moment,second:Moment|undefined,offset:number;
  if(firstList){
    first=authored(args[0],args[1]);offset=z?2:1;
    if(two){second=authored(args[offset],args[offset+1]);offset+=z?2:1;}
  }else{
    first=known(exact(number(args[0])),size(number(args[1]),2),number(args[2]));offset=3;
    if(two){second=known(exact(number(args[3])),size(number(args[4]),2),number(args[5]));offset=6;}
  }
  const {h,a,c}=settings(args,offset);
  if(!second)return finish({kind:z?'z':'t',center:toRatio(first.mean),variance:toRatio(first.meanVariance),...(z?{}:{dof:first.n-1})},h,a,c,check);
  const v1=first.meanVariance,v2=second.meanVariance,v=add(v1,v2);
  if(v.n<=0n)bad('Спільна стандартна похибка має бути додатною.');
  const dof=z?undefined:value(rounded(div(square(v),add(div(square(v1),int(first.n-1)),div(square(v2),int(second.n-1))))));
  return finish({kind:z?'z':'welch',center:toRatio(sub(first.mean,second.mean)),variance:toRatio(v),...(dof===undefined?{}:{dof})},h,a,c,check);
}
function proportions(two:boolean,args:readonly Data[],check:()=>void):LocationTest{
  const n=size(number(args[1]),1),success=(s:number,n:number)=>count(s)&&s<=n?s:bad('Число успіхів має бути цілим у межах від 0 до n.');
  const successes=success(number(args[0]),n),{h,a,c}=settings(args,two?4:2,two?0:.5);
  if(!two)return finish({kind:'proportion',successes,n},h,a,c,check);
  const n2=size(number(args[3]),1),successes2=success(number(args[2]),n2);
  return finish({kind:'proportion-two',successes,n,successes2,n2},h,a,c,check);
}
function chi(op:'chisqtest'|'chisqgof',args:readonly Data[],check:()=>void):ChiTest{
  if(op==='chisqtest'&&args.length>128||op==='chisqgof'&&args.length>3)fail('invalid-arity','Забагато аргументів χ².');
  const observed=(op==='chisqgof'?[list(args[0])]:args.map(list)).map(r=>[...r]);
  const cols=observed[0]?.length??0;
  if(cols<2||op==='chisqtest'&&observed.length<2||observed.some(r=>r.length!==cols))
    return bad('Потрібні щонайменше дві категорії та однакові довжини.');
  if(observed.length*cols>4096)fail('operation-budget','χ² перевищує 4096 комірок.');
  const sum=(r:readonly number[])=>r.reduce((s,n)=>{check();return s+n;},0);
  if(observed.some(r=>r.some(n=>{check();return !count(n);})))bad('Спостережені частоти мають бути невід’ємними цілими.');
  const totals=observed.map(sum),grand=sum(totals);
  if(!Number.isSafeInteger(grand)||grand<=0)bad('Сума спостережених частот має бути додатним безпечним цілим.');
  let ideal:Rational[][],dof:number;
  if(op==='chisqgof'){
    const specified=args[1]===undefined?[]:list(args[1]);
    if(specified.length&&specified.length!==cols)bad('Спостережені й очікувані частоти потребують однакової довжини.');
    if(specified.length&&Math.abs(sum(specified)-grand)>8*Number.EPSILON*grand*cols)bad('Суми спостережених та очікуваних частот мають збігатися.');
    const estimated=args[2]===undefined?0:number(args[2]);
    if(!count(estimated)||estimated>=cols-1)bad('Від’ємні або нульові ступені свободи χ².');
    dof=cols-1-estimated;
    ideal=[specified.length?specified.map(n=>{check();return exact(positive(n,'Очікувана частота має бути строго додатною.'));})
      :Array<Rational>(cols).fill(div(int(grand),int(cols)))];
  }else{
    const sums=Array<number>(cols).fill(0);
    for(const row of observed)for(let j=0;j<cols;j++){check();sums[j]+=row[j];}
    ideal=totals.map(n=>sums.map(s=>{check();return div(mul(int(n),int(s)),int(grand));}));
    dof=(observed.length-1)*(cols-1);
  }
  let score=0,correction=0;const expected=ideal.map(()=>[] as number[]);
  for(let i=0;i<observed.length;i++)for(let j=0;j<cols;j++){
    check();const e=ideal[i][j];
    expected[i].push(positive(rounded(e),'Очікувана частота має бути строго додатною.'));
    const residual=sub(int(observed[i][j]),e);
    const term=value(rounded(div(square(residual),e)))-correction,next=score+term;
    correction=(next-score)-term;score=next;
  }
  return {kind:'test-result',mode:op==='chisqtest'?'contingency':'goodness-of-fit',score:value(score),dof,
    p:distributionSf(createDistribution('chisqdist',[dof]),score,check),observed,expected};
}
export function inference(op:import('./statistical-operators.ts').TestOperator,args:readonly Data[],check:()=>void):TestResult{
  if(op==='chisqtest'||op==='chisqgof')return chi(op,args,check);
  if(op==='zproptest'||op==='zproptesttwo')return proportions(op==='zproptesttwo',args,check);
  return means(op,args,check);
}
