import {fail} from '../contract.ts';
import {ANALYSIS_LIMITS} from './values.ts';

/** One call tree, one budget, no retained state. Memoization preserves the
 * recurrence's value and avoids expanding the call tree into source nodes. */
export function recurrence(input:number,body:(argument:number,recur:(n:number)=>number)=>number,check:()=>void):number{
  const pending=new Set<number>(),memo=new Map<number,number>();
  let steps=0;
  function call(n:number):number{
    check();
    if(++steps>ANALYSIS_LIMITS.recursionSteps)fail('operation-budget','Перевищено кількість рекурсивних викликів.',{reason:'recursion-steps'});
    if(!Number.isSafeInteger(n)||n<0)fail('domain-error','Рекурсивний індекс має бути невід’ємним цілим.',{reason:'recursion-index'});
    if(pending.has(n))fail('domain-error','Рекурсія повернулася до активного аргументу без базового випадку.',{reason:'recursion-cycle'});
    if(pending.size>=ANALYSIS_LIMITS.recursionDepth)fail('depth-budget','Перевищено глибину рекурсії.',{reason:'recursion-depth'});
    if(memo.has(n))return memo.get(n)!;
    pending.add(n);
    try{const value=body(n,call);memo.set(n,value);return value;}
    finally{pending.delete(n);}
  }
  return call(input);
}
