import { ANALYSIS_LIMITS } from '../math/analysis/values.ts';
import type { AnalysisValue, Complex } from '../math/analysis/values.ts';
import { normalizeSymbol } from '../math/symbols.ts';
import {isDistribution} from '../math/analysis/distributions/index.ts';
import {isStatistics} from '../math/analysis/statistics.ts';
import {isStatisticPlot} from '../plot/statistics.ts';
import {isConfidence,isTestResult} from '../math/analysis/inference.ts';

export const record = (v:unknown):v is Record<string,unknown> => !!v && typeof v==='object' && !Array.isArray(v);
export const exact = (v:Record<string,unknown>, names:readonly string[]) =>
  Object.keys(v).length===names.length && names.every(k=>Object.hasOwn(v,k));
export const finite = (v:unknown):v is number => typeof v==='number' && Number.isFinite(v);

export function isAnalysisValue(v:unknown):v is AnalysisValue {
  if (!record(v)) return false;
  if(v.kind==='distribution')return isDistribution(v);
  if(v.kind==='statistics')return isStatistics(v);
  if(v.kind==='statistic-plot')return isStatisticPlot(v);
  if(v.kind==='confidence')return isConfidence(v);
  if(v.kind==='test-result')return isTestResult(v);
  if (v.kind==='measurement') return exact(v,['kind','value','error']) && finite(v.value) && finite(v.error) && v.error>=0;
  if (v.kind!=='regression' || !exact(v,['kind','method','parameters','residuals','rmse','rSquared'])
      || (v.method!=='linear'&&v.method!=='nonlinear') || !Array.isArray(v.parameters)
      || !v.parameters.length || v.parameters.length>ANALYSIS_LIMITS.fitParameters
      || !Array.isArray(v.residuals) || v.residuals.length<v.parameters.length
      || v.residuals.length>ANALYSIS_LIMITS.fitSamples || !v.residuals.every(finite)
      || !finite(v.rmse) || v.rmse<0 || v.rSquared!==null && (!finite(v.rSquared)||v.rSquared>1)) return false;
  return v.parameters.every(p=>record(p)&&exact(p,['name','value'])&&typeof p.name==='string'
    && normalizeSymbol(p.name)===p.name && finite(p.value))
    && new Set(v.parameters.map(p=>p.name)).size===v.parameters.length;
}
export function isComplexValue(v:unknown):v is Complex {
  return record(v)&&v.kind==='complex'&&exact(v,['kind','re','im'])&&finite(v.re)&&finite(v.im);
}
