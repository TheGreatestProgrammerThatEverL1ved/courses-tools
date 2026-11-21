import {fail} from '../contract.ts';
import type {NumericList,RuntimeValue} from '../contract.ts';
import {createDistribution,distributionCdf,distributionInterval,distributionPdf,distributionQuantile} from './distributions/index.ts';
import {statistic} from './statistics.ts';
import {statisticPlot} from '../../plot/statistics.ts';
import {changeNull,confidence,inference} from './inference.ts';
import {isDistributionOperator,isPlotOperator,isStatistic,isTestOperator} from './statistical-operators.ts';
import type {StatisticalOperator} from './statistical-operators.ts';
import type {AnalysisValue} from './values.ts';

const num=(v:RuntimeValue):number=>typeof v==='number'?v:fail('invalid-type','Потрібне скінченне число.');
const list=(v:RuntimeValue):NumericList=>{
  if(typeof v==='number'||v.kind!=='list'||v.elementType!=='scalar'&&v.elementType!=='empty')
    fail('invalid-type','Потрібний числовий список або стовпець.');
  if(v.slots?.errors?.length)fail('domain-error','Обчислення потребує комірок без помилок.',{reason:'statistics-cell-error'});
  return v;
};
const values=(v:RuntimeValue)=>list(v).values as readonly number[];
const data=(v:RuntimeValue)=>typeof v==='number'?v:values(v);
function paired(a:RuntimeValue,b:RuntimeValue,check:()=>void):[number[],number[]]{
  const x=list(a),y=list(b);
  if((x.slots?.length??x.values.length)!==(y.slots?.length??y.values.length))
    fail('invalid-type','Спарені дані потребують однакової довжини.');
  const lookup=new Map(y.values.map((v,i)=>{check();return [y.slots?.positions[i]??i,v as number];}));
  const left:number[]=[],right:number[]=[];
  x.values.forEach((v,i)=>{check();const w=lookup.get(x.slots?.positions[i]??i);if(w!==undefined){left.push(v as number);right.push(w);}});
  return [left,right];
}
const statFields={statminimum:'min',statmaximum:'max',statq1:'q1',statmedian:'median',statq3:'q3',
  statcount:'count',statmean:'mean',statstdev:'stdev',statstdevp:'stdevp'} as const;
const testFields={testscore:'score',teststderr:'stderr',testp:'p',testpleft:'pleft',testpright:'pright',
  testestimate:'estimate',testnull:'null',testdof:'dof'} as const;
function field(v:object,key:string):number{
  if(!Object.hasOwn(v,key))fail('invalid-type',`Поле ${key} не застосовується до цього значення.`,{reason:'unavailable-field'});
  const n=(v as Record<string,unknown>)[key];
  if(typeof n!=='number'||!Number.isFinite(n))fail('invalid-type',`Поле ${key} не має скінченного значення.`,{reason:'unavailable-field'});
  return n;
}
const alignment=(n:number)=>n===0?'center':n===1?'left':n===-1?'right':fail('domain-error','Вирівнювання бінів: 0 (центр), 1 (ліворуч), −1 (праворуч).');
const mode=(n:number)=>n===0?'count':n===1?'relative':n===2?'density':fail('domain-error','Висота гістограми: 0 (кількість), 1 (частка), 2 (щільність).');
const flag=(n:number)=>n===0?false:n===1?true:fail('domain-error','Параметр має бути 0 або 1.');

export function statisticalOperation(op:StatisticalOperator,args:readonly RuntimeValue[],check:()=>void):number|AnalysisValue{
  if(isStatistic(op)){
    const input=['cov','covp','corr','spearman'].includes(op)?paired(args[0],args[1],check):args.map(data);
    return statistic(op,input,check);
  }
  if(isDistributionOperator(op))return createDistribution(op,args.map(data),check);
  if(isPlotOperator(op)){
    const [input,...options]=args,nums=options.map(num);
    return statisticPlot(op,values(input),op==='histogram'?{width:nums[0],mode:nums[1]===undefined?undefined:mode(nums[1]),alignment:nums[2]===undefined?undefined:alignment(nums[2])}
      :op==='dotplot'?{width:nums[0],binned:nums[1]===undefined?undefined:flag(nums[1]),alignment:nums[2]===undefined?undefined:alignment(nums[2])}
      :{offset:nums[0],height:nums[1],excludeOutliers:nums[2]===undefined?undefined:flag(nums[2])},check);
  }
  if(isTestOperator(op)){
    if(op==='ttestpaired')return inference(op,[...paired(args[0],args[1],check),...args.slice(2).map(data)],check);
    if(op==='zproptest'&&typeof args[0]!=='number'&&args[0].kind==='point'&&typeof args[1]!=='number'&&args[1].kind==='point')
      return inference('zproptesttwo',[...args[0].coordinates,...args[1].coordinates,...args.slice(2).map(data)],check);
    if((op==='chisqtest'||op==='chisqgof')&&args.some(a=>typeof a!=='number'&&a.kind==='list'&&a.slots&&a.slots.length!==a.values.length))
      fail('invalid-type','Таблиця частот не може містити порожні комірки.');
    return inference(op,args.map(data),check);
  }
  const [v,x,y]=args;
  if(op==='pdf'||op==='pmf'||op==='cdf'||op==='inversecdf'){
    if(typeof v==='number'||v.kind!=='distribution')fail('invalid-type','Потрібен розподіл.');
    const n=num(x),r=op==='cdf'?(y===undefined?distributionCdf(v,n,check):distributionInterval(v,n,num(y),check)):
      op==='inversecdf'?distributionQuantile(v,n,check):distributionPdf(v,n,check);
    if(!Number.isFinite(r))fail('nonfinite-result','Результат розподілу не є скінченним.',{reason:'distribution-nonfinite'});
    return r;
  }
  if(Object.hasOwn(statFields,op)){
    if(typeof v==='number'||v.kind!=='statistics')fail('invalid-type','Потрібен статистичний підсумок stats.');
    return field(v,statFields[op as keyof typeof statFields]);
  }
  if(op==='conflower'||op==='confupper'){
    if(typeof v==='number'||v.kind!=='confidence')fail('invalid-type','Потрібен довірчий інтервал test.conf.');
    return field(v,op==='conflower'?'lower':'upper');
  }
  if(op==='testconf'||Object.hasOwn(testFields,op)){
    if(typeof v==='number'||v.kind!=='test-result')fail('invalid-type','Потрібен результат статистичного тесту.');
    if(op==='testconf'){
      if(v.mode!=='location')fail('invalid-type','Довірчий інтервал не застосовується до χ².');
      return x===undefined?v.conf:confidence(v,num(x),check);
    }
    if(op==='testnull'&&x!==undefined)return changeNull(v,num(x),check);
    return field(v,testFields[op as keyof typeof testFields]);
  }
  return fail('invalid-input','Випадковість потребує збереженої вибірки.',{reason:'unrealized-random'});
}
