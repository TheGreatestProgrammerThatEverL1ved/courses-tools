import {isAnalysisEntries,isCalculatorDiagnostic,isComputationMetadata,isComputeSnapshot,isWireData} from './protocol.ts';
import type {ComputationMetadata,ComputeSnapshot} from './protocol.ts';
import {isViewport} from '../plot/sampling/contract.ts';
import type {PlotViewport} from '../plot/sampling/contract.ts';
import type {CalculatorDiagnostic,CalculatorRow} from '../calculator/dependencies.ts';
import type {AnalysisEntry} from '../math/analysis/memo.ts';
import {exact,record} from './analysis-values.ts';

export interface AnalysisSnapshot extends Pick<ComputeSnapshot,'network'|'complexMode'> {
  readonly rows: readonly CalculatorRow[];
  readonly viewport: PlotViewport;
}
type Session = Readonly<{purpose:'analysis';protocol:1;sessionId:string}>;
export type AnalysisIdentity = Session & ComputationMetadata;
export type AnalysisRequest = AnalysisIdentity & Readonly<{type:'run';snapshot:AnalysisSnapshot}>;
export type AnalysisInput = Session & Readonly<{type:'init'}> | AnalysisRequest;
export type AnalysisResult = AnalysisIdentity & Readonly<{type:'result';entries:readonly AnalysisEntry[];diagnostic?:CalculatorDiagnostic}>;
export type AnalysisResponse = Session & Readonly<{type:'ready'|'protocol-error'}>
  | AnalysisResult | AnalysisIdentity & (Readonly<{type:'task-error'}>|Readonly<{type:'started'}>);
const session = ['purpose','protocol','sessionId','type'];
const job = [...session,'requestId','documentEpoch','mathRevision','inputRevision','viewportRevision'];
const version = (v:Record<string,unknown>) => v.protocol===1&&v.purpose==='analysis'
  && typeof v.sessionId==='string'&&v.sessionId.length>0&&v.sessionId.length<=128;
// Browser messages are already clones. Public test/API inputs can include a
// transparent Proxy, which descriptor checks alone cannot distinguish.
function cloneable(v:unknown):boolean{
  try{structuredClone(v);return true;}catch{return false;}
}

export function isAnalysisSnapshot(v:unknown):v is AnalysisSnapshot {
  if(!isWireData(v)||!record(v)||!Object.hasOwn(v,'rows')||!Object.hasOwn(v,'viewport')||!isViewport(v.viewport))return false;
  if(Object.hasOwn(v,'complexMode')&&v.complexMode!==true||Object.hasOwn(v,'network')&&v.network===undefined)return false;
  const {viewport:_,...source}=v;
  if(Object.keys(source).some(key=>!['rows','network','complexMode'].includes(key)))return false;
  return isComputeSnapshot(source)&&new Set(source.rows.map(r=>r.id)).size===source.rows.length;
}
export function isAnalysisInput(v:unknown):v is AnalysisInput {
  return isWireData(v)&&cloneable(v)&&record(v)&&version(v)&&(v.type==='init'?exact(v,session)
    :v.type==='run'&&exact(v,[...job,'snapshot'])&&isAnalysisSnapshot(v.snapshot)&&isComputationMetadata(v));
}
export function isAnalysisResponse(v:unknown):v is AnalysisResponse {
  return isWireData(v)&&cloneable(v)&&record(v)&&version(v)&&(v.type==='ready'||v.type==='protocol-error'?exact(v,session)
    :(v.type==='task-error'||v.type==='started'?exact(v,job)
      :v.type==='result'&&exact(v,Object.hasOwn(v,'diagnostic')?[...job,'entries','diagnostic']:[...job,'entries'])
        && isAnalysisEntries(v.entries)&&(!Object.hasOwn(v,'diagnostic')||isCalculatorDiagnostic(v.diagnostic)&&v.entries.length===0))&&isComputationMetadata(v));
}
export function analysisIdentity({type:_,snapshot:__,...identity}:AnalysisRequest):AnalysisIdentity { return identity; }
