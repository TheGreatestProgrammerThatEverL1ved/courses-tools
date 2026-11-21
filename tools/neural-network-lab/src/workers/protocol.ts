import {copyPresentationSources,presentationSourceLength,isPresentationValue,PRESENTATION_FIELDS} from '../plot/presentation/model.ts';
import type {PresentationField} from '../plot/presentation/model.ts';
import {copyTableCell,copyTableColumn,tableRowCounts,TABLE_LIMITS} from '../calculator/tables/row-contract.ts';
import {copyColumnSlots} from '../math/column-slots.ts';
import {isCurveInspection,isInspectionOutcome} from './inspection-protocol.ts';
import {isFeatureBinding,featureSource} from '../math/analysis/feature-binding.ts';
import type {CurveInspection,InspectionOutcome} from '../math/analysis/inspection.ts';
import {copyShuffleOrders,shuffleOrdersLength} from '../math/shuffle-orders.ts';
import {copyRandomSamples,randomSamplesLength} from '../math/analysis/random-state.ts';
import {COLLECTION_LIMITS} from '../math/collections-operators.ts';
import { copySliderBounds, copyResolvedSliderBounds, sliderBoundsLength } from '../calculator/sliders/bounds.ts';
import { copyParameterBounds } from '../plot/coordinates/parameter-bounds.ts';
import { bindingValue } from '../network/compute.ts';
import { bindingExists, bindingSource, isNetworkBinding, parameterInNetwork } from '../network/bindings.ts';
import { isNetwork,isOwnedNetwork } from '../network/model.ts';
import type { NetworkRequest, NetworkFrame } from '../network/compute.ts';
import type { CalculatorDocument, CalculatorResult, CalculatorRow, CalculatorDiagnostic } from '../calculator/dependencies.ts';
import { DOCUMENT_LIMITS } from '../calculator/limits.ts';
import type { DocumentBudget } from '../calculator/limits.ts';
import type { NumericPoint } from '../math/contract.ts';
import { REAL_LIMITS, REAL_OPERATORS } from '../math/contract.ts';
import { ACTIVATIONS, isActivationName } from '../math/activations.ts';
import { isViewport, PLOT_LIMITS, SAMPLING_LIMITS, SAMPLING_POLICY, samplingLimits } from '../plot/sampling/contract.ts';
import type { PlotViewport, SampledCurve, SamplingBudget, SamplingLimits } from '../plot/sampling/contract.ts';
import {isAnalysisValue,isComplexValue} from './analysis-values.ts';
import type {AnalysisEntry} from '../math/analysis/memo.ts';
import {ANALYSIS_LIMITS} from '../math/analysis/values.ts';

// У E2.5 усі чотири версії перевіряються консервативно; часткових кешів немає.
export type DocumentVersions = Readonly<{
  documentEpoch: number;
  mathRevision: number;
  inputRevision: number;
  viewportRevision: number;
}>;

export type ComputationMetadata = DocumentVersions & Readonly<{ requestId: string }>;

// Перевірка зв'язку E1.1 не є обчисленням документа.
export type ReadinessRequest = { type: 'ping'; token: string };
export type ReadinessResponse = { type: 'pong'; token: string };

export function isReadinessResponse(value: unknown, token: string): value is ReadinessResponse {
  return typeof value === 'object' && value !== null
    && 'type' in value && value.type === 'pong'
    && 'token' in value && value.token === token;
}

export const COMPUTE_PROTOCOL_VERSION = 1;
export const WIRE_LIMITS = Object.freeze({ maxNodes: 400_000, maxStringUnits: 2_000_000, maxDepth: 160, maxBytes: 8_000_000 });
export interface PlotSnapshot { readonly curves: readonly CalculatorRow[]; readonly viewport: PlotViewport; readonly budget?: SamplingBudget; readonly automatic?: true }
export interface PlotGeometry {
  readonly viewport: PlotViewport;
  readonly limits: SamplingLimits;
  readonly automatic?: true;
  readonly diagnostic?: CalculatorDiagnostic;
  // Existing plot input slots can hold a sampled curve or an atomic point.
  readonly curves: readonly (CalculatorRow & { readonly result: CalculatorResult<SampledCurve | NumericPoint> })[];
}
export interface ComputeSnapshot {readonly inspection?:CurveInspection; readonly network?:NetworkRequest; readonly rows: readonly CalculatorRow[]; readonly budget?: DocumentBudget; readonly plot?: PlotSnapshot;readonly realizeShuffle?:string;readonly realizeRandom?:string;readonly environment?:PlotViewport;readonly complexMode?:true;readonly analysis?:readonly AnalysisEntry[];readonly analysisFailure?:CalculatorDiagnostic }
export type ComputeInit = Readonly<{ type: 'init'; protocol: 1; sessionId: string }>;
export type ComputeRequest = ComputationMetadata & Readonly<{
  type: 'evaluate'; sessionId: string; snapshot: ComputeSnapshot;
}>;
export type ComputeCancel = ComputationMetadata & Readonly<{ type: 'cancel'; sessionId: string }>;
export type ComputeInput = ComputeInit | ComputeRequest | ComputeCancel;
export type ComputeResponse = Readonly<{ type: 'ready'; protocol: 1; sessionId: string }>
  | (ComputationMetadata & Readonly<{
    type: 'result'; sessionId: string; result: CalculatorResult<CalculatorDocument>; geometry?: PlotGeometry; network?:NetworkFrame;inspection?:InspectionOutcome;
  }>)
  | (ComputationMetadata & Readonly<{ type: 'cancelled'; sessionId: string }>)
  | Readonly<{ type: 'fault'; sessionId: string; code: 'protocol-error' }>
  | (ComputationMetadata & Readonly<{ type: 'fault'; sessionId: string; code: 'runtime-error' }>);

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const token = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 128;
const text = (value: unknown): value is string => typeof value === 'string';
const counter = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(text);
const keys = (value: Record<string, unknown>, required: string[], optional: string[] = []) =>
  required.every(key => Object.hasOwn(value, key)) && Object.keys(value).every(key => required.includes(key) || optional.includes(key));

/** Bounded plain cloneable data, without cycles, accessors, sparse arrays or prototypes.
 * Run before structural guards, also for public API calls (not only browser clones).
 */
export function isWireData(value: unknown): boolean {
  try { return checkWireData(value); }
  catch { return false; } // Public callers can supply revoked/throwing proxies; browser clones cannot.
}
type WireCost={nodes:number;units:number;bytes:number;depth:number};
const modelWireCosts=new WeakMap<object,WireCost>();
// Summaries apply ONLY to models deeply frozen by copyNetwork. They account
// for the entire subtree against the same envelope, rather than exempting it.
function ownedModelCost(model:object):WireCost{
 let cost=modelWireCosts.get(model);if(cost)return cost;
 cost={nodes:0,units:0,bytes:0,depth:0};const stack=[{value:model as unknown,depth:0}];
 while(stack.length){const item=stack.pop()!;cost.nodes++;cost.bytes+=64;cost.depth=Math.max(cost.depth,item.depth);
  if(typeof item.value==='string'){cost.units+=item.value.length;cost.bytes+=item.value.length*2;}
  else if(item.value&&typeof item.value==='object')for(const [key,child] of Object.entries(item.value)){cost.units+=key.length;cost.bytes+=key.length*2;stack.push({value:child,depth:item.depth+1});}
 }
 modelWireCosts.set(model,cost);return cost;
}
function checkWireData(value: unknown): boolean {
  const stack: { value: unknown; depth: number; exit?: boolean }[] = [{ value, depth: 0 }];
  const seen = new Set<object>();
  let nodes = 0, units = 0, bytes = 0;
  while (stack.length) {
    const item = stack.pop()!;
    if (item.exit) { seen.delete(item.value as object); continue; }
    if (++nodes > WIRE_LIMITS.maxNodes || item.depth > WIRE_LIMITS.maxDepth) return false;
    bytes += 64; // Conservative JSON/clone envelope, including finite Float64 spelling.
    if(isOwnedNetwork(item.value)){
      const cost=ownedModelCost(item.value);nodes+=cost.nodes-1;units+=cost.units;bytes+=cost.bytes-64;
      if(nodes>WIRE_LIMITS.maxNodes||units>WIRE_LIMITS.maxStringUnits||bytes>WIRE_LIMITS.maxBytes||item.depth+cost.depth>WIRE_LIMITS.maxDepth)return false;
      continue;
    }
    if (typeof item.value === 'string') {
      units += item.value.length;
      bytes += item.value.length * 2;
      if (units > WIRE_LIMITS.maxStringUnits) return false;
    } else if (typeof item.value === 'number') {
      if (!Number.isFinite(item.value)) return false;
    } else if (typeof item.value === 'object' && item.value !== null) {
      if (seen.has(item.value)) return false;
      seen.add(item.value);
      stack.push({ ...item, exit: true });
      const array = Array.isArray(item.value);
      const prototype: unknown = Object.getPrototypeOf(item.value);
      if (prototype !== (array ? Array.prototype : Object.prototype) && !(prototype === null && !array)) return false;
      const names = Reflect.ownKeys(item.value);
      if (names.length > WIRE_LIMITS.maxNodes) return false;
      if (array && names.length !== (item.value as unknown[]).length + 1) return false;
      for (const name of names) {
        if (typeof name !== 'string') return false;
        if (array && name === 'length') continue;
        if (array && !/^(0|[1-9]\d*)$/.test(name)) return false;
        const descriptor = Object.getOwnPropertyDescriptor(item.value, name)!;
        if (!('value' in descriptor) || !descriptor.enumerable) return false;
        units += name.length;
        bytes += name.length * 2;
        if (units > WIRE_LIMITS.maxStringUnits) return false;
        stack.push({ value: descriptor.value, depth: item.depth + 1 });
      }
    } else if (item.value !== null && item.value !== undefined && typeof item.value !== 'boolean') return false;
    if (bytes > WIRE_LIMITS.maxBytes) return false;
  }
  return (JSON.stringify(value)?.length ?? 0) * 2 <= WIRE_LIMITS.maxBytes;
}

export function isDocumentVersions(value: unknown): value is DocumentVersions {
  return record(value) && ['documentEpoch', 'mathRevision', 'inputRevision', 'viewportRevision'].every(key => counter(value[key]));
}
export function isComputationMetadata(value: unknown): value is ComputationMetadata {
  return isDocumentVersions(value) && 'requestId' in value && token(value.requestId);
}
export function sameComputation(left: ComputationMetadata, right: ComputationMetadata): boolean {
  return left.requestId === right.requestId && left.documentEpoch === right.documentEpoch
    && left.mathRevision === right.mathRevision && left.inputRevision === right.inputRevision
    && left.viewportRevision === right.viewportRevision;
}
const metadataKeys = ['documentEpoch', 'mathRevision', 'inputRevision', 'viewportRevision', 'requestId'];

export function isComputeSnapshot(value: unknown): value is ComputeSnapshot {
  if (!isWireData(value) || !record(value) || !keys(value, ['rows'], ['budget', 'plot', 'network','realizeShuffle','realizeRandom','environment','inspection','complexMode','analysis','analysisFailure'])
    || !Array.isArray(value.rows) || value.rows.length > DOCUMENT_LIMITS.maxRows+2*TABLE_LIMITS.maxCells) return false;
  if(value.complexMode!==undefined&&value.complexMode!==true||value.analysis!==undefined&&!analysisEntries(value.analysis)||value.analysisFailure!==undefined&&!diagnostic(value.analysisFailure))return false;
  if(value.realizeShuffle!==undefined&&value.realizeRandom!==undefined)return false;
  const action=value.realizeShuffle??value.realizeRandom;
  if(value.inspection!==undefined&&(!isCurveInspection(value.inspection)||value.plot!==undefined||action!==undefined))return false;
  if(value.plot!==undefined&&action!==undefined)return false;
  if(value.environment!==undefined&&(!action||value.plot!==undefined||!isViewport(value.environment)))return false;
  if(value.network!==undefined&&!isNetworkRequest(value.network,value.rows))return false;
  let length = 0;
  for (const row of value.rows) {
    if (!record(row) || !keys(row, ['id', 'source'],['legacySyntax','preStatistics','parameterBounds','sliderBounds','shuffleOrders','randomSamples','connectPoints','featureBinding','tableCell','tableColumn','presentation']) || !token(row.id) || !text(row.source)||row.legacySyntax!==undefined&&row.legacySyntax!==true||Object.hasOwn(row,'preStatistics')&&row.preStatistics!==true) return false;
    try{if(row.tableCell!==undefined)copyTableCell(row.tableCell);if(row.tableColumn!==undefined)copyTableColumn(row.tableColumn);}catch{return false;}
    if(row.featureBinding!==undefined&&(!isFeatureBinding(row.featureBinding)||row.source!==featureSource(row.featureBinding)||row.legacySyntax!==undefined||row.parameterBounds!==undefined||row.sliderBounds!==undefined))return false;
    if(row.parameterBounds!==undefined){try{copyParameterBounds(row.parameterBounds as never);}catch{return false;}}
    if(row.connectPoints!==undefined&&row.connectPoints!==true)return false;
    if(row.shuffleOrders!==undefined){try{copyShuffleOrders(row.shuffleOrders);}catch{return false;}}
    if(Object.hasOwn(row,'randomSamples')&&!validRandomSamples(row.randomSamples))return false;
    if(row.sliderBounds!==undefined){try{copySliderBounds(row.sliderBounds as never);}catch{return false;}}
    if(row.presentation!==undefined&&!validPresentationSources(row.presentation))return false;
    length += presentationSourceLength(row.presentation as never)+shuffleOrdersLength(row.shuffleOrders as never)+randomSamplesLength(row.randomSamples as never)+sliderBoundsLength(row.sliderBounds as never)+row.source.length+(row.parameterBounds?(row.parameterBounds as {min:string;max:string}).min.length+(row.parameterBounds as {min:string;max:string}).max.length:0);
  }
  try{if(tableRowCounts(value.rows as unknown as CalculatorRow[]).ordinary>DOCUMENT_LIMITS.maxRows)return false;}catch{return false;}
  if (length > DOCUMENT_LIMITS.maxTotalSourceLength) return false;
  if(action!==undefined&&(!token(action)||!value.rows.some(row=>row.id===action)))return false;
  if (value.budget !== undefined) {
    if (!record(value.budget)) return false;
    const limits: Record<string, number> = { ...REAL_LIMITS, ...DOCUMENT_LIMITS };
    if (!Object.entries(value.budget).every(([key, limit]) => Object.hasOwn(limits, key)
      && counter(limit) && limit > 0 && limit <= limits[key])) return false;
  }
  if (value.plot !== undefined) {
    if (!record(value.plot) || !keys(value.plot, ['curves', 'viewport'], ['budget','automatic']) || !isViewport(value.plot.viewport)
      || !Array.isArray(value.plot.curves) || (value.plot.automatic===true?value.plot.curves.length!==0:value.plot.curves.length<1) || value.plot.curves.length > PLOT_LIMITS.maxCurves) return false;
    if(value.plot.automatic!==undefined&&value.plot.automatic!==true)return false;
    const ids = new Set<string>();
    for (const curve of value.plot.curves) {
      if (!record(curve) || !keys(curve, ['id', 'source']) || !token(curve.id) || !text(curve.source) || ids.has(curve.id)) return false;
      ids.add(curve.id); length += curve.source.length;
    }
    if (length > DOCUMENT_LIMITS.maxTotalSourceLength) return false;
    try { samplingLimits(value.plot.budget as SamplingBudget); } catch { return false; }
  }
  return true;
}

export function isComputeInput(value: unknown): value is ComputeInput {
  if (!isWireData(value) || !record(value) || !token(value.sessionId)) return false;
  if (value.type === 'init') return keys(value, ['type', 'protocol', 'sessionId']) && value.protocol === COMPUTE_PROTOCOL_VERSION;
  if (value.type === 'cancel') return keys(value, ['type', 'sessionId', ...metadataKeys]) && isComputationMetadata(value);
  return value.type === 'evaluate' && keys(value, ['type', 'sessionId', 'snapshot', ...metadataKeys])
    && isComputeSnapshot(value.snapshot) && isComputationMetadata(value);
}

const diagnosticCodes = new Set([
  'invalid-input', 'invalid-budget', 'syntax-error', 'unsupported-command', 'unsupported-node', 'invalid-type',
  'invalid-arity', 'invalid-symbol', 'unknown-symbol', 'symbol-alias-conflict', 'domain-error', 'nonfinite-number',
  'nonfinite-result', 'source-budget', 'syntax-budget', 'node-budget', 'depth-budget', 'operation-budget',
  'time-budget', 'engine-error', 'duplicate-row-id', 'invalid-definition', 'duplicate-definition',
  'symbol-kind-conflict', 'ambiguous-call-or-product', 'function-requires-call', 'cyclic-dependency',
  'dependency-error', 'document-budget',
]);
function diagnostic(value: unknown): value is CalculatorDiagnostic {
  return record(value) && keys(value, ['code', 'message'], ['path', 'symbol', 'operator', 'reason', 'rowIds', 'causes'])
    && text(value.code) && diagnosticCodes.has(value.code) && text(value.message)
    && ['symbol', 'operator', 'reason'].every(key => value[key] === undefined || text(value[key]))
    && (value.rowIds === undefined || strings(value.rowIds))
    && (value.path === undefined || (Array.isArray(value.path) && value.path.every(counter)))
    && (value.causes === undefined || (Array.isArray(value.causes) && value.causes.every(cause =>
      record(cause) && keys(cause, ['rowId', 'code']) && token(cause.rowId) && text(cause.code) && diagnosticCodes.has(cause.code))));
}

/** Спільна bounded перевірка діагностики для незалежних wire-контрактів. */
export function isCalculatorDiagnostic(value: unknown): value is CalculatorDiagnostic {
  return isWireData(value) && diagnostic(value);
}
function ast(value: unknown): boolean {
  if (text(value) || typeof value === 'number') return true;
  if (record(value)) return keys(value, ['num']) && text(value.num);
  if (!Array.isArray(value) || !value.length) return false;
  if (value[0] === 'Call') return value.length >= 2 && token(value[1]) && value.slice(2).every(ast);
  if (value[0] === 'PrimeCall') return value.length === 3 && token(value[1]) && ast(value[2]);
  if (value[0] === 'Regression') return value.length === 3 && value.slice(1).every(ast);
  if(value[0]==='Polar')return value.length===4&&value.slice(1).every(ast);
  if(value[0]==='Parametric')return value.length===5&&value.slice(1).every(ast);
  if (value[0] === 'Point') return value.length === 3 && value.slice(1).every(ast);
  if (isActivationName(value[0])) return value.length === ACTIVATIONS[value[0]].arity + 1 && value.slice(1).every(ast);
  return text(value[0]) && (value[0] === 'Delimiter' || Object.hasOwn(REAL_OPERATORS, value[0])) && value.slice(1).every(ast);
}
function validColumnSlots(slots:unknown,values:unknown):boolean{
 if(!record(slots)||!keys(slots,['length','positions'],['errors'])||!Array.isArray(values))return false;
 if(slots.errors!==undefined&&(!Array.isArray(slots.errors)||!slots.errors.every(e=>record(e)&&keys(e,['position','diagnostic'])&&diagnostic(e.diagnostic))))return false;
 try{copyColumnSlots(slots as never,values.length);return true;}catch{return false;}
}
function numericColor(value:unknown):boolean{
 return record(value)&&keys(value,['kind','rgb'])&&value.kind==='color'&&Array.isArray(value.rgb)&&value.rgb.length===3&&[0,1,2].every(i=>typeof (value.rgb as unknown[])[i]==='number'&&Number.isFinite((value.rgb as number[])[i])&&(value.rgb as number[])[i]>=0&&(value.rgb as number[])[i]<=1);
}
function calculatorValue(value: unknown): boolean {
  if (numericPoint(value)||numericColor(value)||isAnalysisValue(value)||isComplexValue(value)) return true;
  if(record(value)&&value.kind==='list')return keys(value,['kind','elementType','values','keys'],['slots'])&&(value.slots===undefined||validColumnSlots(value.slots,value.values))&&['empty','scalar','point','color'].includes(value.elementType as string)&&Array.isArray(value.values)&&Array.isArray(value.keys)&&value.values.length<=COLLECTION_LIMITS.maxElements&&value.keys.length===value.values.length&&value.keys.every(k=>typeof k==='string'&&k.length>0&&k.length<=COLLECTION_LIMITS.maxKeyLength)&&new Set(value.keys).size===value.keys.length&&(value.elementType==='empty'?value.values.length===0:value.elementType==='scalar'?value.values.every(n=>typeof n==='number'&&Number.isFinite(n)):value.elementType==='color'?value.values.every(numericColor):value.values.every(numericPoint));
  if(record(value)&&value.kind==='polygon')return keys(value,['kind','vertices','degenerate'])&&typeof value.degenerate==='boolean'&&Array.isArray(value.vertices)&&value.vertices.length>=3&&value.vertices.length<=1000&&value.vertices.every(p=>Array.isArray(p)&&p.length===2&&p.every(n=>typeof n==='number'&&Number.isFinite(n)));
  return record(value) && (value.kind === 'scalar'
    ? keys(value, ['kind', 'value']) && typeof value.value === 'number' && Number.isFinite(value.value)
    : value.kind === 'function' && keys(value, ['kind', 'symbol', 'parameters']) && token(value.symbol) && strings(value.parameters));
}
function result(value: unknown, valid: (value: unknown) => boolean): boolean {
  return record(value) && (value.ok === true ? keys(value, ['ok', 'value']) && valid(value.value)
    : value.ok === false && keys(value, ['ok', 'diagnostic']) && diagnostic(value.diagnostic));
}
function analysisEntries(value:unknown):boolean {
  if(!Array.isArray(value)||value.length>ANALYSIS_LIMITS.memoEntries)return false;
  let units=0;const seen=new Set<string>();
  return value.every(entry=>{
    if(!record(entry)||!keys(entry,['key','outcome'])||!text(entry.key)||!entry.key||seen.has(entry.key))return false;
    seen.add(entry.key);units+=entry.key.length;
    return units<=ANALYSIS_LIMITS.memoKeyUnits&&result(entry.outcome,v=>typeof v==='number'&&Number.isFinite(v)||isAnalysisValue(v));
  });
}
export function isAnalysisEntries(value:unknown):value is readonly AnalysisEntry[] {
  return isWireData(value)&&analysisEntries(value);
}
function validSliderSources(value:unknown):boolean{try{copySliderBounds(value as never);return true;}catch{return false;}}
function validResolvedSlider(value:unknown):boolean{
  if(!record(value)||!keys(value,['min','max','step']))return false;
  try{copyResolvedSliderBounds(value as never);return true;}catch{return false;}
}
function validShuffleOrders(value:unknown):boolean{try{copyShuffleOrders(value);return true;}catch{return false;}}
function validRandomSamples(value:unknown):boolean{try{return copyRandomSamples(value).length>0;}catch{return false;}}
function validTableRowMetadata(row:Record<string,unknown>):boolean{try{if(row.tableCell!==undefined)copyTableCell(row.tableCell);if(row.tableColumn!==undefined)copyTableColumn(row.tableColumn);return !(row.tableCell&&row.tableColumn);}catch{return false;}}
function validPresentationSources(value:unknown):boolean{try{copyPresentationSources(value);return true;}catch{return false;}}
function validPresentationLabels(v:unknown):boolean{
 return record(v)&&keys(v,['kind','values','keys'],['slots'])&&v.kind==='labels'&&Array.isArray(v.values)&&Array.isArray(v.keys)&&v.values.length<=COLLECTION_LIMITS.maxElements&&v.keys.length===v.values.length&&v.values.every(s=>typeof s==='string'&&s.length<=120)&&v.keys.every(k=>typeof k==='string'&&k.length>0&&k.length<=COLLECTION_LIMITS.maxKeyLength)&&new Set(v.keys).size===v.keys.length&&(v.slots===undefined||validColumnSlots(v.slots,v.values));
}
function validPresentationPublication(row:Record<string,unknown>):boolean{
 if(row.presentation===undefined)return row.presentationResult===undefined&&row.presentationDependencies===undefined&&row.presentationHasShuffle===undefined;
 if(!validPresentationSources(row.presentation)||!record(row.presentationResult)||!record(row.presentationDependencies)||row.presentationHasShuffle!==undefined&&row.presentationHasShuffle!==true)return false;
 const fields=Object.keys(row.presentation as object);
 if(!keys(row.presentationResult,fields)||!keys(row.presentationDependencies,fields))return false;
 return fields.every(field=>Object.hasOwn(PRESENTATION_FIELDS,field)&&strings((row.presentationDependencies as Record<string,unknown>)[field])&&result((row.presentationResult as Record<string,unknown>)[field],v=>
  (typeof v==='string'||typeof v==='number'||validPresentationLabels(v)||numericColor(v)||record(v)&&v.kind==='list'&&calculatorValue(v))&&isPresentationValue(field as PresentationField,v)));
}
function calculatorDocument(value: unknown): boolean {
  return record(value) && keys(value, ['rows', 'symbols'],['shuffleProposal','randomProposal']) && Array.isArray(value.rows)
     && (value.shuffleProposal===undefined||Array.isArray(value.shuffleProposal)&&value.shuffleProposal.length<=DOCUMENT_LIMITS.maxRows&&value.shuffleProposal.every(entry=>record(entry)&&keys(entry,['rowId','orders'])&&token(entry.rowId)&&validShuffleOrders(entry.orders))&&new Set(value.shuffleProposal.map(entry=>entry.rowId)).size===value.shuffleProposal.length)
     && (!Object.hasOwn(value,'randomProposal')||Array.isArray(value.randomProposal)&&value.randomProposal.length<=1&&value.randomProposal.every(entry=>record(entry)&&keys(entry,['rowId','samples'])&&token(entry.rowId)&&validRandomSamples(entry.samples)))
    && value.rows.length <= DOCUMENT_LIMITS.maxRows+2*TABLE_LIMITS.maxCells && value.rows.every(row =>
        record(row) && keys(row, ['id', 'source', 'kind', 'parameters', 'dependencies', 'result'], ['recursive','tableExpression','symbol', 'ast','legacySyntax','preStatistics','parameterBounds','sliderBounds','sliderResult','sliderDependencies','shuffleOrders','randomSamples','connectPoints','featureBinding','tableCell','tableColumn','presentation','presentationResult','presentationDependencies','presentationHasShuffle'])
      && (row.tableExpression===undefined||typeof row.tableExpression==='string'&&row.tableExpression.length>0&&row.tableExpression.length<=REAL_LIMITS.maxSourceLength)
        && token(row.id) && text(row.source) && (row.legacySyntax===undefined||row.legacySyntax===true) && (!Object.hasOwn(row,'preStatistics')||row.preStatistics===true) && ['expression', 'variable', 'function', 'curve', 'point', 'invalid','regression'].includes(row.kind as string)
       && (row.recursive===undefined||row.recursive===true&&row.kind==='function')
      && strings(row.parameters) && strings(row.dependencies) && result(row.result, calculatorValue)
      && validTableRowMetadata(row) && validPresentationPublication(row)
      && (row.featureBinding===undefined||isFeatureBinding(row.featureBinding)&&row.source===featureSource(row.featureBinding))
      && (row.connectPoints===undefined||row.connectPoints===true)
       && (row.shuffleOrders===undefined||validShuffleOrders(row.shuffleOrders))
       && (!Object.hasOwn(row,'randomSamples')||validRandomSamples(row.randomSamples))
      && (row.sliderBounds===undefined?row.sliderResult===undefined&&row.sliderDependencies===undefined:validSliderSources(row.sliderBounds)&&result(row.sliderResult,validResolvedSlider)&&strings(row.sliderDependencies))
      && (row.symbol === undefined || token(row.symbol)) && (row.ast === undefined || ast(row.ast)))
    && Array.isArray(value.symbols) && value.symbols.length <= DOCUMENT_LIMITS.maxRows+2*TABLE_LIMITS.maxCells && value.symbols.every(symbol =>
      record(symbol) && keys(symbol, ['symbol', 'kind', 'rowIds']) && token(symbol.symbol)
      && ['variable', 'function', 'conflict'].includes(symbol.kind as string) && strings(symbol.rowIds));
}

function numericPoint(value: unknown): value is NumericPoint {
  return record(value) && keys(value, ['kind', 'coordinates']) && value.kind === 'point'
    && Array.isArray(value.coordinates) && value.coordinates.length === 2
    && value.coordinates.every(n => typeof n === 'number' && Number.isFinite(n));
}

export function isPlotGeometry(value: unknown): value is PlotGeometry {
  if (!isWireData(value) || !record(value) || !keys(value, ['viewport', 'limits', 'curves'], ['automatic','diagnostic']) || !isViewport(value.viewport)
    || !record(value.limits) || Object.keys(value.limits).length !== Object.keys(SAMPLING_LIMITS).length
    || !Array.isArray(value.curves) || (value.curves.length<1&&value.automatic!==true) || value.curves.length > PLOT_LIMITS.maxCurves) return false;
  if(value.automatic!==undefined&&value.automatic!==true||value.diagnostic!==undefined&&(value.automatic!==true||!diagnostic(value.diagnostic)))return false;
  let limits: SamplingLimits;
  try { limits = samplingLimits(value.limits); } catch { return false; }
  const viewport = value.viewport;
  let totalEvaluations = 0, totalVertices = 0;
  const sampled = (sample: unknown): boolean => {
    if (numericPoint(sample)) {
      totalEvaluations++; totalVertices++;
      return totalEvaluations <= limits.maxEvaluations && totalVertices <= limits.maxVertices;
    }
    if (!record(sample) || !keys(sample, ['status', 'segments', 'gaps', 'diagnostics', 'stats', 'tolerancePx'],['statistic','markers','topology','elementPositions','elementIndices','connectionPairs','elementKeys','branchKeys','connectionSegments','boundary','boundarySegments','boundaryKinds'])
      || !['sampled', 'unresolved', 'budget-exhausted'].includes(sample.status as string)
      || sample.tolerancePx !== SAMPLING_POLICY.tolerancePx || !record(sample.stats)
      || !keys(sample.stats, ['evaluations', 'vertices', 'depth', 'yields', 'elapsedMs'])
      || !['evaluations', 'vertices', 'depth', 'yields'].every(key => counter((sample.stats as Record<string, unknown>)[key]))
      || typeof sample.stats.elapsedMs !== 'number' || !Number.isFinite(sample.stats.elapsedMs) || sample.stats.elapsedMs < 0
      || (sample.stats.depth as number) > limits.maxDepth
      || !Array.isArray(sample.segments) || !Array.isArray(sample.gaps) || sample.gaps.length > limits.maxIntervals + 1
      || !Array.isArray(sample.diagnostics) || sample.diagnostics.length > 8 || !sample.diagnostics.every(diagnostic)) return false;
    if(sample.topology!==undefined&&!['path','region','points'].includes(sample.topology as string)||sample.boundary!==undefined&&(sample.topology!=='region'||!['strict','inclusive'].includes(sample.boundary as string)))return false;
    if(Object.hasOwn(sample,'statistic')&&!(sample.statistic==='histogram'&&sample.topology==='region'||sample.statistic==='dotplot'&&sample.topology==='points'||sample.statistic==='boxplot'&&sample.topology==='path'))return false;
    if(sample.topology==='points'?!Array.isArray(sample.elementKeys)||sample.elementKeys.length!==sample.segments.length||new Set(sample.elementKeys).size!==sample.elementKeys.length||sample.elementKeys.some(k=>typeof k!=='string'||!k||k.length>COLLECTION_LIMITS.maxKeyLength):sample.elementKeys!==undefined)return false;
    if(sample.branchKeys!==undefined&&(sample.topology!=='path'||!Array.isArray(sample.branchKeys)||sample.branchKeys.length!==sample.segments.length||sample.branchKeys.some(k=>typeof k!=='string'||!k||k.length>COLLECTION_LIMITS.maxKeyLength)))return false;
    if(sample.elementIndices!==undefined&&(!['points','path'].includes(String(sample.topology))||!Array.isArray(sample.elementIndices)||sample.elementIndices.length!==sample.segments.length||sample.elementIndices.some(n=>!counter(n)||n>=COLLECTION_LIMITS.maxElements)))return false;
    if(sample.elementPositions!==undefined&&(!['points','path'].includes(String(sample.topology))||!Array.isArray(sample.elementPositions)||sample.elementPositions.length!==sample.segments.length||sample.elementPositions.some(n=>!counter(n)||n>=COLLECTION_LIMITS.maxElements)))return false;
    if(sample.connectionPairs!==undefined&&(!Array.isArray(sample.connectionSegments)||!Array.isArray(sample.connectionPairs)||sample.connectionPairs.length!==sample.connectionSegments.length||sample.connectionPairs.some(pair=>!Array.isArray(pair)||pair.length!==2||pair.some(k=>typeof k!=='string'||!(sample.elementKeys as unknown[]|undefined)?.includes(k)))))return false;
    let vertices = 0, lastX = -Infinity;
    const edges: [number, number][] = [];
    for (const segment of sample.segments) {
      if (!Array.isArray(segment) || (sample.topology==='points'?segment.length!==1:segment.length<2)) return false;
      let x = -Infinity;
      for (const point of segment) {
        if (!Array.isArray(point) || point.length !== 2 || !point.every(v => typeof v === 'number' && Number.isFinite(v))
          || !sample.topology&&(point[0] < viewport.xMin || point[0] > viewport.xMax || point[0] <= x)) return false;
        x = point[0]; vertices++;
      }
      if (!sample.topology&&segment[0][0] < lastX) return false;
      if(sample.topology==='region'&&(segment.length<4||segment[0][0]!==segment.at(-1)[0]||segment[0][1]!==segment.at(-1)[1]))return false;
      lastX = x; edges.push([segment[0][0], x]);
    }
    if(sample.boundaryKinds!==undefined&&(!Array.isArray(sample.boundaryKinds)||!Array.isArray(sample.boundarySegments)||sample.boundaryKinds.length!==sample.boundarySegments.length||sample.boundaryKinds.some(k=>k!=='strict'&&k!=='inclusive')))return false;
    if(sample.boundarySegments!==undefined){
      if(sample.topology!=='region'||!Array.isArray(sample.boundarySegments))return false;
      for(const path of sample.boundarySegments){if(!Array.isArray(path)||path.length<2)return false;for(const p of path){if(!Array.isArray(p)||p.length!==2||!p.every(n=>typeof n==='number'&&Number.isFinite(n)))return false;vertices++;}}
    }
    if(sample.connectionSegments!==undefined){if(sample.topology!=='points'||!Array.isArray(sample.connectionSegments))return false;for(const path of sample.connectionSegments){if(!Array.isArray(path)||path.length<2)return false;for(const p of path){if(!Array.isArray(p)||p.length!==2||!p.every(n=>typeof n==='number'&&Number.isFinite(n)))return false;vertices++;}}}
    if(sample.markers!==undefined){if(!Array.isArray(sample.markers)||sample.markers.length>limits.maxVertices||new Set(sample.markers.map(m=>record(m)?m.key:undefined)).size!==sample.markers.length)return false;for(const marker of sample.markers){if(!record(marker)||!keys(marker,['key','coordinates','closed'],['elementIndex','elementPosition'])||typeof marker.key!=='string'||!marker.key||marker.key.length>COLLECTION_LIMITS.maxKeyLength||marker.elementIndex!==undefined&&(!counter(marker.elementIndex)||marker.elementIndex>=COLLECTION_LIMITS.maxElements)||marker.elementPosition!==undefined&&(!counter(marker.elementPosition)||marker.elementPosition>=COLLECTION_LIMITS.maxElements)||typeof marker.closed!=='boolean'||!Array.isArray(marker.coordinates)||marker.coordinates.length!==2||!marker.coordinates.every(n=>typeof n==='number'&&Number.isFinite(n)))return false;vertices++;}}
    let gapX = viewport.xMin;
    for (const gap of sample.gaps) {
      if (!record(gap) || !keys(gap, ['xMin', 'xMax', 'reason']) || typeof gap.xMin !== 'number' || typeof gap.xMax !== 'number'
        || gap.xMin < gapX || gap.xMax <= gap.xMin || gap.xMax > viewport.xMax
        || !['domain', 'offscreen', 'unresolved', 'depth', 'evaluations', 'vertices', 'time', 'intervals', 'message'].includes(gap.reason as string)) return false;
      gapX = gap.xMax;
    }
    const coverage = [...edges, ...sample.gaps.map(g => [g.xMin as number, g.xMax as number])].sort((a, b) => a[0] - b[0]);
    let cursor = viewport.xMin;
    for (const [a, b] of sample.topology?[]:coverage) { if (a !== cursor) return false; cursor = b; }
    if (!sample.topology&&cursor !== viewport.xMax) return false;
    if (sample.status === 'sampled' && sample.gaps.some(gap => gap.reason !== 'domain' && gap.reason !== 'offscreen')) return false;
    if (sample.status !== 'sampled' && sample.gaps.length === 0) return false;
    totalEvaluations += sample.stats.evaluations as number; totalVertices += vertices;
    return vertices === sample.stats.vertices && totalEvaluations <= limits.maxEvaluations && totalVertices <= limits.maxVertices;
  };
  if (!value.curves.every(curve => record(curve) && keys(curve, ['id', 'source', 'result']) && token(curve.id) && text(curve.source)
    && result(curve.result, sampled))) return false;
  if (new Set(value.curves.map(curve => curve.id)).size !== value.curves.length
    || value.curves.reduce((n, curve) => n + curve.source.length, 0) > DOCUMENT_LIMITS.maxTotalSourceLength) return false;
  return JSON.stringify(value).length * 2 <= PLOT_LIMITS.maxGeometryBytes;
}

export function isComputeResponse(value: unknown): value is ComputeResponse {
  if (!isWireData(value) || !record(value) || !token(value.sessionId)) return false;
  if (value.type === 'ready') return keys(value, ['type', 'protocol', 'sessionId']) && value.protocol === COMPUTE_PROTOCOL_VERSION;
  if (value.type === 'cancelled') return keys(value, ['type', 'sessionId', ...metadataKeys]) && isComputationMetadata(value);
  if (value.type === 'fault') return value.code === 'protocol-error'
    ? keys(value, ['type', 'sessionId', 'code'])
    : value.code === 'runtime-error' && keys(value, ['type', 'sessionId', 'code', ...metadataKeys]) && isComputationMetadata(value);
  return value.type === 'result' && keys(value, ['type', 'sessionId', 'result', ...metadataKeys], ['geometry','network','inspection'])
    && (value.network===undefined||isNetworkFrame(value.network))
    && result(value.result, calculatorDocument)
    && (value.inspection===undefined||isInspectionOutcome(value.inspection))
    && (value.geometry === undefined || isPlotGeometry(value.geometry)) && isComputationMetadata(value);
}

/** structuredClone removes freeze; restore immutable atomic publications on the main thread. */
export function freezeWire<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freezeWire(child);
    Object.freeze(value);
  }
  return value;
}

export function isNetworkRequest(value:unknown,rows:readonly unknown[]):value is NetworkRequest {
  if(!record(value)||!keys(value,['bindings'],['model'])||value.model!==undefined&&!isNetwork(value.model)||!Array.isArray(value.bindings)||value.bindings.length>DOCUMENT_LIMITS.maxRows)return false;
  const seen=new Set<string>();return value.bindings.every(entry=>{
    if(!record(entry)||!keys(entry,['rowId','binding'])||!token(entry.rowId)||seen.has(entry.rowId)||!isNetworkBinding(entry.binding))return false;
    seen.add(entry.rowId);const b=entry.binding;
    return rows.some(row=>record(row)&&row.id===entry.rowId&&row.source===bindingSource(b));
  });
}
export function isNetworkFrame(value:unknown):value is NetworkFrame {
  if(!record(value)||!keys(value,['networkId','forward','formulas','points'])||value.networkId!==null&&!token(value.networkId)||!record(value.formulas)||!Object.values(value.formulas).every(text)||!record(value.points)||!Object.values(value.points).every(numericPoint))return false;
  if(value.forward===null)return value.networkId===null;
  return token(value.networkId)&&record(value.forward)&&keys(value.forward,['inputs','neurons'])&&record(value.forward.inputs)&&Object.values(value.forward.inputs).every(n=>typeof n==='number'&&Number.isFinite(n))&&record(value.forward.neurons)&&Object.values(value.forward.neurons).every(n=>record(n)&&keys(n,['z','a'])&&['z','a'].every(k=>result(n[k],v=>typeof v==='number'&&Number.isFinite(v))));
}
export function networkFrameMatches(frame:NetworkFrame|undefined,request:NetworkRequest|undefined):boolean {
  if(!request)return frame===undefined;if(!frame||frame.networkId!==(request.model?.id??null))return false;
  const sameKeys=(value:object,ids:readonly string[])=>Object.keys(value).sort().join('|')===[...ids].sort().join('|');
  if(!sameKeys(frame.formulas,request.bindings.map(b=>b.rowId))||Object.keys(frame.points).some(id=>!request.bindings.some(b=>b.rowId===id)))return false;
  if(!request.model)return frame.forward===null&&Object.keys(frame.points).length===0;
  if(!frame.forward||!sameKeys(frame.forward.inputs,request.model.inputs.map(i=>i.id))||!sameKeys(frame.forward.neurons,request.model.layers.flatMap(l=>l.neurons.map(n=>n.id)))||request.model.inputs.some(i=>!Object.is(frame.forward!.inputs[i.id],i.value)))return false;
  const expected=request.bindings.filter(({binding})=>bindingExists(request.model,binding)&&bindingValue(frame.forward!,binding).ok);
  if(!sameKeys(frame.points,expected.map(b=>b.rowId)))return false;
  const sweep=request.model.inputs.find(i=>i.id===request.model!.sweepInputId)!.value;
  return expected.every(({rowId,binding})=>{const value=bindingValue(frame.forward!,binding),argument=binding.parameterId?parameterInNetwork(request.model!,binding.parameterId)!.value:sweep;return value.ok&&Object.is(frame.points[rowId].coordinates[0],argument)&&Object.is(frame.points[rowId].coordinates[1],value.value);});
}
