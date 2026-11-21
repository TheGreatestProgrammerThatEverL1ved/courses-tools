import {distributionQuantile,isDistribution} from './distributions/index.ts';
import {copyRandomElement,MAX_RANDOM_VALUES} from './random-state.ts';
import type {RandomValue} from './random-state.ts';
import type {GeometryValue} from '../geometry.ts';
import {fail} from '../contract.ts';

/** The only callers allowed to invoke this function are explicit proposal
 * evaluators. A seeded action uses a fresh, local stream; nothing is consumed
 * by rendering, evaluation replay, validation, or export. */
export function drawSample(method:'random'|'samplerandom',args:readonly GeometryValue[],check:()=>void):RandomValue{
  const input=method==='samplerandom'?args[0]:undefined;
  const offset=method==='samplerandom'?1:0;
  if(args.length>offset+2)fail('invalid-arity','random приймає кількість та необов’язковий seed.');
  if(input!==undefined&&!(isDistribution(input)||typeof input!=='number'&&input.kind==='list'))
    fail('invalid-type','Випадкова вибірка потребує списку або розподілу.');
  const scalar=args.length===offset,count=scalar?1:args[offset],seed=args[offset+1];
  if(typeof count!=='number'||!Number.isSafeInteger(count)||count<0)fail('domain-error','Кількість результатів має бути невід’ємним цілим числом.');
  if(count>MAX_RANDOM_VALUES)fail('operation-budget','Вибірка перевищує ліміт 4096 значень.');
  if(seed!==undefined&&(typeof seed!=='number'||!Number.isSafeInteger(seed)||seed<0||seed>0xffffffff))
    fail('domain-error','Seed має бути цілим числом від 0 до 2³²−1.');
  if(input&&typeof input!=='number'&&input.kind==='list'&&(input.slots?.errors?.length||count>0&&!input.values.length))
    fail('domain-error','Випадкова вибірка потребує непорожніх даних без помилок.');
  let state=seed as number|undefined,index=256;
  const bytes=new Uint32Array(256);
  const word=()=>{
    if(state===undefined){
      if(index===bytes.length){crypto.getRandomValues(bytes);index=0;}
      return bytes[index++];
    }
    state=(state+0x6d2b79f5)>>>0;
    let x=Math.imul(state^(state>>>15),state|1);
    x^=x+Math.imul(x^(x>>>7),x|61);
    return (x^(x>>>14))>>>0;
  };
  const uniform=()=>((word()>>>5)*67108864+(word()>>>6))/9007199254740992;
  const values=Array.from({length:count},()=>{
    check();const u=uniform();
    const value=isDistribution(input)?distributionQuantile(input,u||2**-53,check):
      input&&typeof input!=='number'&&input.kind==='list'?input.values[Math.min(input.values.length-1,Math.floor(u*input.values.length))]:u;
    if(typeof value==='number'&&!Number.isFinite(value))fail('nonfinite-result','Цей розподіл не дає скінченної вибірки.');
    return copyRandomElement(value);
  });
  return {scalar,values};
}
