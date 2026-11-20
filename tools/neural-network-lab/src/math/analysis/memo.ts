import { ANALYSIS_LIMITS } from './values.ts';
import type { AnalysisValue } from './values.ts';
import type { Diagnostic, RealAst, Result } from '../contract.ts';
import { fail, MathFailure } from '../contract.ts';

export type AnalysisOutcome = Result<number | AnalysisValue>;
export interface AnalysisEntry { readonly key: string; readonly outcome: AnalysisOutcome }
export type AnalysisAccess = (node: RealAst, run: () => number | AnalysisValue) => number | AnalysisValue;
const keyOf = (node: RealAst) => {
  // Fit parameter labels are part of the public value, not alpha-renamable
  // internal binders (an authored name can itself look like n_local0).
  const retained=new Set<string>(),pending=[node];
  while(pending.length){
    const n=pending.pop()!;if(!Array.isArray(n))continue;
    if(n[0]==='FitModel')for(const p of n.slice(4,-1))retained.add(p as string);
    for(let i=1;i<n.length;i++)pending.push(n[i]);
  }
  const names=new Map<string,string>();
  return JSON.stringify(node, (_, v: unknown) => {
    if(Object.is(v,-0))return {num:'-0'};
    if(typeof v==='string'&&/^n_local\d+$/.test(v)&&!retained.has(v)){
      if(!names.has(v))names.set(v,`@${names.size}`);
      return names.get(v);
    }
    return v;
  });
};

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
  return (node, run) => {
    const outcome = map.get(keyOf(node));
    return outcome ? unwrap(outcome) : analysisUnavailable(missing)(node,run);
  };
}

/** Only the analysis Worker installs this executor. Nested operations share the
 * caller's work budget and never become independent cached publications. */
export function recordAnalysis() {
  const map = new Map<string,AnalysisOutcome>();
  let depth = 0, units = 0;
  const access: AnalysisAccess = (node, run) => {
    if (depth) return run();
    const key = keyOf(node), cached = map.get(key);
    if (cached) return unwrap(cached);
    if (map.size >= ANALYSIS_LIMITS.memoEntries || units + key.length > ANALYSIS_LIMITS.memoKeyUnits)
      fail('operation-budget','Перевищено бюджет результатів аналізу.',{reason:'analysis-output-budget'});
    let outcome: AnalysisOutcome;
    depth++;
    try { outcome = {ok:true,value:run()}; }
    catch (error) {
      if (!(error instanceof MathFailure)) throw error;
      outcome = {ok:false,diagnostic:error.diagnostic};
    } finally { depth--; }
    units += key.length; map.set(key,outcome);
    return unwrap(outcome);
  };
  return {access,entries:():readonly AnalysisEntry[]=>Array.from(map,([key,outcome])=>({key,outcome}))};
}
