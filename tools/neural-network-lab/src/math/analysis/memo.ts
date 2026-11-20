import { ANALYSIS_LIMITS } from './values.ts';
import type { AnalysisValue } from './values.ts';
import type { Diagnostic, RealAst, Result } from '../contract.ts';
import { fail, MathFailure } from '../contract.ts';

export type AnalysisOutcome = Result<number | AnalysisValue>;
export interface AnalysisEntry { readonly key: string; readonly outcome: AnalysisOutcome }
export type AnalysisCapture = readonly [name:string,value:number,origin:RealAst];
interface AnalysisContext {readonly row?:string;readonly captures:readonly AnalysisCapture[];readonly check?:()=>void}
export type AnalysisAccess = (node: RealAst, run: () => number | AnalysisValue, context?:AnalysisContext) => number | AnalysisValue;
const outputBudget=()=>fail('operation-budget','Перевищено бюджет результатів аналізу.',{reason:'analysis-output-budget'});
const keyOf = (node: RealAst,context:AnalysisContext|undefined) => {
  const captures=context?.captures,check=context?.check;
  // Fit parameter labels are part of the public value, not alpha-renamable
  // internal binders (an authored name can itself look like n_local0).
  const retained=new Set<string>(),visited=new Set<RealAst>(),pending=[node,...(captures?.map(c=>c[2])??[])];
  while(pending.length){
    const n=pending.pop()!;if(!Array.isArray(n)||visited.has(n))continue;
    if(visited.size%64===0)check?.();
    visited.add(n);
    if(n[0]==='FitModel')for(const p of n.slice(4,-1))retained.add(p as string);
    for(let i=1;i<n.length;i++)pending.push(n[i]);
  }
  const names=new Map<string,string>();
  let units=0,visits=0;
  const canonicalize=(_:string,v:unknown)=>{
    // Captures can share a large provenance tree. Limit the actual expanded
    // serialization work before allocating a string larger than the memo.
    if(++visits%64===0)check?.();
    if(Object.is(v,-0)){units+=10;v={num:'-0'};}
    if(typeof v==='string'&&/^n_local\d+$/.test(v)&&!retained.has(v)){
      if(!names.has(v))names.set(v,`@${names.size}`);
      v=names.get(v);
    }
    units+=typeof v==='string'?v.length+2:1;
    if(units>ANALYSIS_LIMITS.memoKeyUnits)outputBudget();
    return v;
  };
  const tree=JSON.stringify(node,canonicalize);
  if(!captures?.length)return tree;
  // Traverse the authored tree first so key order is alpha-invariant even
  // when generated names cross a decimal index boundary (e.g. 9 → 10).
  const rank=new Map([...names.keys()].map((name,i)=>[name,i]));
  const sorted=[...captures].sort((a,b)=>(rank.get(a[0])??-1)-(rank.get(b[0])??-1)||a[0].localeCompare(b[0]));
  return `captures:${tree}:${JSON.stringify(sorted,canonicalize)}`;
};
const rowKey=(row:string,key:string)=>`row-budget:${JSON.stringify(row)}:${key}`;

export const analysisUnavailable = (diagnostic?: Diagnostic): AnalysisAccess => () => {
  if (diagnostic) throw new MathFailure(diagnostic.code, diagnostic.message, {reason:diagnostic.reason});
  fail('invalid-input', 'Очікується результат фонового аналізу.', {reason:'analysis-pending'});
};
const unwrap = (outcome: AnalysisOutcome) => {
  if (!outcome.ok) throw new MathFailure(outcome.diagnostic.code, outcome.diagnostic.message, outcome.diagnostic);
  return outcome.value;
};
export function readAnalysis(entries: readonly AnalysisEntry[], missing?: Diagnostic): AnalysisAccess {
  missing ??= {code:'invalid-input',message:'Аналіз не повернув значення для цього контексту.',reason:'analysis-missing'};
  const map = new Map(entries.map(e => [e.key,e.outcome]));
  return (node, run, context) => {
    const key=keyOf(node,context),row=context?.row;
    const outcome = (row===undefined?undefined:map.get(rowKey(row,key)))??map.get(key);
    return outcome ? unwrap(outcome) : analysisUnavailable(missing)(node,run);
  };
}

/** Only the analysis Worker installs this executor. Nested operations share the
 * caller's work budget and never become independent cached publications. */
export function recordAnalysis() {
  const map = new Map<string,AnalysisOutcome>();
  let depth = 0, units = 0;
  const ensureRoom=(key:string)=>{
    if(map.size>=ANALYSIS_LIMITS.memoEntries||units+key.length>ANALYSIS_LIMITS.memoKeyUnits)
      outputBudget();
  };
  const access: AnalysisAccess = (node, run, context) => {
    if (depth) return run();
    const key = keyOf(node,context),row=context?.row,scoped=row===undefined?undefined:rowKey(row,key);
    const cached = (scoped===undefined?undefined:map.get(scoped))??map.get(key);
    if (cached) return unwrap(cached);
    ensureRoom(key);
    let outcome: AnalysisOutcome;
    depth++;
    try { outcome = {ok:true,value:run()}; }
    catch (error) {
      if (!(error instanceof MathFailure)) throw error;
      outcome = {ok:false,diagnostic:error.diagnostic};
    } finally { depth--; }
    // A resource refusal can depend on work before this node. Publish it
    // only to its own row, ahead of any success another row later records.
    const publication=!outcome.ok&&outcome.diagnostic.code.endsWith('-budget')?scoped:key;
    if(publication!==undefined){ensureRoom(publication);units+=publication.length;map.set(publication,outcome);}
    return unwrap(outcome);
  };
  return {access,entries:():readonly AnalysisEntry[]=>Array.from(map,([key,outcome])=>({key,outcome}))};
}
