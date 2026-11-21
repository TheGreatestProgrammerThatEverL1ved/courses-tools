import {copyPresentationSources,presentationSourceLength,presentationTemplate,presentationValue,presentationLabel,PRESENTATION_FIELDS} from '../plot/presentation/model.ts';
import type {PresentationSources,PresentationResults,PresentationField,TemplatePart,PresentationValue} from '../plot/presentation/model.ts';
import {COLOR_NAMES,isColorOperator} from '../math/color-operators.ts';
import {copyTableCell,copyTableColumn,tableRowCounts,tableKeys,TABLE_LIMITS} from './tables/row-contract.ts';
import type {TableCellInput,TableColumnInput} from './tables/row-contract.ts';
import type {FeatureBinding} from '../math/analysis/feature-binding.ts';
import {hasContinuousAst} from '../math/continuous.ts';
import {isRegionCondition} from '../math/region-condition.ts';
import type {ContinuousDomain} from '../math/continuous.ts';
import {generatorBinder} from '../math/generator-operators.ts';
import {hasGeneratorSource} from './syntax/generator-keyword.ts';
import {copyShuffleOrders,shuffleOrdersLength,sameShuffleKeys} from '../math/shuffle-orders.ts';
import type {ShuffleOrders,ShuffleOrder} from '../math/shuffle-orders.ts';
import {drawShuffleOrder} from '../math/collections.ts';
import {COLLECTION_NAMES,isCollectionOperator} from '../math/collections-operators.ts';
import { analyzeValueTypes } from '../math/value-types.ts';
import type { GeometryValue } from '../math/geometry.ts';
import { GEOMETRY_NAMES, isGeometryOperator } from '../math/geometry.ts';
import { copySliderBounds, copyResolvedSliderBounds, sliderBoundsLength, SLIDER_BOUND_KEYS } from './sliders/bounds.ts';
import type { SliderBounds, ResolvedSliderBounds } from './sliders/bounds.ts';
import { scalarLiteral } from './scalar-literal.ts';
import { copyParameterBounds } from '../plot/coordinates/parameter-bounds.ts';
import type { ParameterBounds } from '../plot/coordinates/parameter-bounds.ts';
import { VIEWPORT_SYMBOLS, copyViewportDimensions } from '../math/viewport-symbols.ts';
import type { ViewportDimensions } from '../math/viewport-symbols.ts';
import { definitionEqual } from './syntax/conditions.ts';
import { SCALAR_NAMES, isScalarFunction } from '../math/catalog/scalar.ts';
import { createEngineAdapter, symbolsIn, validateRealAst } from '../math/engine-adapter.ts';
import { createRealRuntime } from '../math/runtime.ts';
import { checkTime, guarded, MathFailure, REAL_CONSTANTS, REAL_OPERATORS, resolveLimits } from '../math/contract.ts';
import type { Diagnostic, DiagnosticCode, Limits, NumericPoint, NumericPolygon, NumericList, NumericColor, RealAst, RealExpression, RealNumberLiteral, RealOperator, Result } from '../math/contract.ts';
import { normalizeSymbol } from '../math/symbols.ts';
import { prepareRealSource } from './syntax/real-source.ts';
import { DOCUMENT_LIMITS } from './limits.ts';
import type { DocumentBudget } from './limits.ts';
import { ACTIVATIONS, isActivationName } from '../math/activations.ts';
import type { ActivationName } from '../math/activations.ts';
import type { AnalysisValue, Complex } from '../math/analysis/values.ts';
import {analysisUnavailable} from '../math/analysis/memo.ts';
import type { AnalysisAccess } from '../math/analysis/memo.ts';
import { ANALYSIS_LIMITS } from '../math/analysis/values.ts';
import { hasAnalysisSource, hasLongAnalysisAst, regressionBody, regressionSeparator } from './syntax/analysis-source.ts';
import { COMPLEX_NAMES } from '../math/complex.ts';
import { substituteLocal } from '../math/analysis/derivative.ts';
import {isStatisticalOperator} from '../math/analysis/statistical-operators.ts';
import {copyRandomSamples,randomElementAst,randomSamplesLength} from '../math/analysis/random-state.ts';
import type {RandomSample,RandomSamples} from '../math/analysis/random-state.ts';
import {drawSample} from '../math/analysis/random.ts';
export { DOCUMENT_LIMITS } from './limits.ts';
export type { DocumentLimits, DocumentBudget } from './limits.ts';

export interface CalculatorRow {readonly presentation?:PresentationSources;readonly tableCell?:TableCellInput;readonly tableColumn?:TableColumnInput;readonly featureBinding?:FeatureBinding; readonly id: string; readonly source: string;readonly legacySyntax?:true;readonly preStatistics?:true;readonly parameterBounds?:ParameterBounds;readonly sliderBounds?:SliderBounds;readonly shuffleOrders?:ShuffleOrders;readonly randomSamples?:RandomSamples;readonly connectPoints?:true }
export type CalculatorAst = number | string | RealNumberLiteral
  | readonly [RealOperator | ActivationName | 'Delimiter', ...CalculatorAst[]]
  | readonly ['Point', CalculatorAst, CalculatorAst]
  | readonly ['Parametric',CalculatorAst,CalculatorAst,CalculatorAst,CalculatorAst]
  | readonly ['Polar',CalculatorAst,CalculatorAst,CalculatorAst]
  | readonly ['Call', string, ...CalculatorAst[]]
  | readonly ['PrimeCall',string,CalculatorAst]
  | readonly ['Regression',CalculatorAst,CalculatorAst];
export type CalculatorDiagnosticCode = DiagnosticCode | 'duplicate-row-id' | 'invalid-definition'
  | 'duplicate-definition' | 'symbol-kind-conflict' | 'ambiguous-call-or-product'
  | 'function-requires-call' | 'cyclic-dependency' | 'dependency-error' | 'document-budget';
export interface CalculatorDiagnostic extends Omit<Diagnostic, 'code'> {
  readonly code: CalculatorDiagnosticCode;
  readonly rowIds?: readonly string[];
  readonly causes?: readonly { readonly rowId: string; readonly code: CalculatorDiagnosticCode }[];
}
export type CalculatorResult<T> = { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly diagnostic: CalculatorDiagnostic };
export type CalculatorValue = { readonly kind: 'scalar'; readonly value: number }
  | NumericPoint | NumericPolygon | NumericList | NumericColor | AnalysisValue | Complex
  | { readonly kind: 'function'; readonly symbol: string; readonly parameters: readonly string[] };
export interface EvaluatedRow extends CalculatorRow {
  readonly tableExpression?:string;
  readonly kind: 'expression' | 'variable' | 'function' | 'curve' | 'point' | 'invalid' | 'regression';
  readonly symbol?: string;
  readonly parameters: readonly string[];
  readonly dependencies: readonly string[];
  readonly ast?: CalculatorAst;
  readonly presentationResult?:PresentationResults;
  readonly presentationDependencies?:Readonly<Partial<Record<PresentationField,readonly string[]>>>;
  readonly presentationHasShuffle?:true;
  readonly sliderResult?: CalculatorResult<ResolvedSliderBounds>;
  readonly sliderDependencies?: readonly string[];
  readonly result: CalculatorResult<CalculatorValue>;
  readonly recursive?: true;
}
export interface CalculatorDocument {
  readonly shuffleProposal?:readonly {readonly rowId:string;readonly orders:ShuffleOrders}[];
  readonly randomProposal?:readonly {readonly rowId:string;readonly samples:RandomSamples}[];
  readonly rows: readonly EvaluatedRow[];
  readonly symbols: readonly { readonly symbol: string; readonly kind: 'variable' | 'function' | 'conflict'; readonly rowIds: readonly string[] }[];
}
/** Derived snapshot for point evaluation; authoritative sources stay intact.
 * No engine objects, bindings, callbacks or mutable caches cross this boundary.
 */
export interface PreparedExplicitCurve extends CalculatorRow, RealExpression {
  readonly kind: 'explicit-curve';
  readonly parameter: 'x';
  readonly dependencies: readonly string[];
  readonly definitions: readonly CalculatorRow[];
  readonly limits: Limits;
}
export interface PreparedSpatialCurve extends CalculatorRow,RealExpression {readonly kind:'implicit-curve'|'inequality';readonly dependencies:readonly string[];readonly limits:Limits}
export interface PreparedParametricCurve extends CalculatorRow,RealExpression {readonly kind:'parametric-curve'|'polar-curve';readonly interval:readonly [number,number];readonly parameter:'t';readonly coordinates:readonly [RealAst,RealAst];readonly limits:Limits;readonly dependencies:readonly string[]}
export interface PreparedCurveFamily extends CalculatorRow,RealExpression {readonly kind:'curve-family';readonly dependencies:readonly string[];readonly limits:Limits}
export interface PreparedGeneratedCurve extends CalculatorRow,RealExpression {readonly kind:'generated-curve';readonly domains:readonly ContinuousDomain[];readonly site:string;readonly dependencies:readonly string[];readonly limits:Limits}
export type PreparedPlot = PreparedGeneratedCurve | PreparedCurveFamily | PreparedExplicitCurve | PreparedSpatialCurve | PreparedParametricCurve | (CalculatorRow & NumericPolygon & {readonly dependencies:readonly string[];readonly limits:Limits}) | (CalculatorRow & NumericPoint & { readonly dependencies: readonly string[];readonly limits?:Limits }) | (CalculatorRow & NumericList & {readonly dependencies:readonly string[];readonly limits:Limits});
class CalculatorFailure extends Error {
  readonly diagnostic: CalculatorDiagnostic;
  constructor(diagnostic: CalculatorDiagnostic) { super(diagnostic.message); this.diagnostic = diagnostic; }
}
function reject(code: CalculatorDiagnosticCode, message: string, detail: Omit<CalculatorDiagnostic, 'code' | 'message'> = {}): never {
  throw new CalculatorFailure({ code, message, ...detail });
}
function attempt<T>(action: () => T): CalculatorResult<T> {
  try { return { ok: true, value: action() }; }
  catch (error) {
    if (error instanceof CalculatorFailure || error instanceof MathFailure) return { ok: false, diagnostic: error.diagnostic };
    return guarded(() => { throw error; });
  }
}
function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new CalculatorFailure(result.diagnostic);
  return result.value;
}
const sorted = (values: Iterable<string>) => [...new Set(values)].sort();
const constants = new Set([...Object.keys(REAL_CONSTANTS), 'ImaginaryUnit']);
const reserved = new Set([...constants, 'x', 'y', ...VIEWPORT_SYMBOLS]);
function definitionSymbol(raw: unknown): string {
  if(typeof raw==='string'&&(Object.hasOwn(COMPLEX_NAMES,raw)||['measurementValue','measurementError'].includes(raw)))reject('invalid-definition','Вбудовану функцію не можна перевизначати.');
  if (isStatisticalOperator(raw)||isColorOperator(raw)||isCollectionOperator(raw)||typeof raw==='string'&&(Object.hasOwn(COLOR_NAMES,raw)||Object.hasOwn(COLLECTION_NAMES,raw))||isGeometryOperator(raw)||typeof raw==='string'&&Object.hasOwn(GEOMETRY_NAMES,raw)||isScalarFunction(raw)||typeof raw==='string'&&Object.hasOwn(SCALAR_NAMES,raw)) reject('invalid-definition','Вбудовану функцію не можна перевизначати.');
  if (isActivationName(raw)) reject('invalid-definition', 'Вбудовану функцію не можна перевизначати.', { symbol: raw });
  const symbol = typeof raw === 'string' ? normalizeSymbol(raw) : undefined;
  if (!symbol || reserved.has(symbol)) reject('invalid-definition', 'Недопустимий символ визначення.', { symbol: typeof raw === 'string' ? raw : undefined });
  return symbol;
}
function freeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}
interface WorkingRow {
  input: CalculatorRow;
  explicit: boolean;
  boundOwner?:string;
  boundKey?:'min'|'max'|'step';
  boundPath?:string;
  presentationField?:PresentationField;
  contextual?:true;
  deferredReference?:CalculatorDiagnostic;
  spatial?:'implicit-curve'|'inequality'|'parametric-curve'|'polar-curve'|'generated-curve';
  kind: EvaluatedRow['kind'];
  symbol?: string;
  parameters: string[];
  body: string;
  ast?: CalculatorAst;
  regression?:{predictors:string[];names:string[];lhs:string};
  recursive?:true;
  dependencies: Set<string>;
  diagnostic?: CalculatorDiagnostic;
  headerError?: CalculatorDiagnostic;
  remainingTimeMs: number;
  result?: CalculatorResult<CalculatorValue>;
}
interface Definition { symbol: string; kind: 'variable' | 'function' | 'conflict'; rows: WorkingRow[] }

/** evaluate/prepareExplicitCurve rebuild from authoritative sources. Point
 * evaluation consumes that immutable snapshot. No retained document, numeric
 * bindings, CE definitions, executable closures, or stale-value cache.
 */
export interface CalculatorRuntimeOptions {readonly analysis?:AnalysisAccess;readonly complexMode?:true;readonly collectAnalysis?:true}
export function createCalculatorRuntime(angle:'radians'|'degrees'='radians',initialDimensions?:ViewportDimensions,mode:CalculatorRuntimeOptions={}) {
  let dimensions=initialDimensions?copyViewportDimensions(initialDimensions):undefined;
  const numericCache=new Map<string,{key:string;value:GeometryValue}>();
  const parser = createEngineAdapter(angle);
  const runtime = createRealRuntime();
  const expression=(source:string,rawAst:RealAst,symbols:readonly string[]=[])=>({source,rawAst,symbols,...(mode.complexMode?{complexMode:true as const}:{})});
  function setMode(next:CalculatorRuntimeOptions) {
    if(mode!==next&&(mode.analysis!==next.analysis||mode.complexMode!==next.complexMode||mode.collectAnalysis!==next.collectAnalysis))numericCache.clear();
    mode=next;
  }

  function resolveOnce(input: readonly CalculatorRow[], budget: DocumentBudget, preparing?: 'curve' | 'plot', includeBounds=true,realizeShuffle?:string,shuffleProbes:readonly import('../math/runtime.ts').NumericBindings[]=[{x:0,y:0},{x:1,y:1},{x:-1,y:-1}],columnExtents:ReadonlyMap<string,number>=new Map(),realized=new Map<string,ShuffleOrder[]>(),realizeRandom?:string,randomized=new Map<string,RandomSamples>()): CalculatorResult<{
    document: CalculatorDocument; curve?: CalculatorResult<PreparedPlot>;
  }> {
    return attempt(() => {
      if (!budget || typeof budget !== 'object' || Array.isArray(budget)) reject('invalid-budget', 'Потрібний об’єкт лімітів.');
      const documentLimits = { ...DOCUMENT_LIMITS };
      const realOverrides: Partial<Record<keyof Limits, number>> = Object.create(null);
      for (const key of Object.keys(budget)) {
        const descriptor = Object.getOwnPropertyDescriptor(budget, key)!;
        if (!('value' in descriptor)) reject('invalid-budget', 'Accessors у лімітах не підтримуються.');
        const value: unknown = descriptor.value;
        if (Object.hasOwn(documentLimits, key)) {
          const name = key as keyof typeof DOCUMENT_LIMITS;
          if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1 || value > DOCUMENT_LIMITS[name]) {
            reject('invalid-budget', 'Ліміт документа поза межами запобіжника.');
          }
          documentLimits[name] = value;
        } else realOverrides[key as keyof Limits] = value as number;
      }
      const limits = resolveLimits(realOverrides);
      const documentDeadline = performance.now() + documentLimits.maxDocumentTimeMs;
      const checkDocument = () => {
        if (performance.now() >= documentDeadline) reject('document-budget', 'Перевищено час обробки документа.');
      };
      if (!Array.isArray(input)) reject('invalid-input', 'Потрібний набір рядків.');
      if (input.length > documentLimits.maxRows+2*TABLE_LIMITS.maxCells) reject('document-budget', 'Перевищено кількість рядків.');
      const rows: WorkingRow[] = [];
      const byId = new Map<string, WorkingRow>();
      let totalSource = 0,totalTableUnits=0;
      for (let index = 0; index < input.length; index++) {
        checkDocument();
        const element = Object.getOwnPropertyDescriptor(input, String(index));
        const item: unknown = element && 'value' in element ? element.value : undefined;
        if (!item || typeof item !== 'object' || Array.isArray(item)) reject('invalid-input', 'Некоректний рядок документа.');
        const id = Object.getOwnPropertyDescriptor(item, 'id');
        const source = Object.getOwnPropertyDescriptor(item, 'source');
        if (!id || !source || !('value' in id) || !('value' in source)
          || typeof id.value !== 'string' || !id.value || id.value.length > 128 || typeof source.value !== 'string') {
          reject('invalid-input', 'Рядок потребує власних id і source без accessors.');
        }
        const meta=(key:string)=>{const d=Object.getOwnPropertyDescriptor(item,key);if(d&&!('value'in d))reject('invalid-input','Accessors у метаданих таблиці не підтримуються.');return d?.value;};
        const cellInput=meta('tableCell'),columnInput=meta('tableColumn'),tableCell=cellInput===undefined?undefined:copyTableCell(cellInput),tableColumn=columnInput===undefined?undefined:copyTableColumn(columnInput);
        totalTableUnits+=(tableCell?tableCell.tableId.length+tableCell.columnId.length+tableCell.rowId.length:0)+(tableColumn?tableColumn.tableId.length+[...tableColumn.rowIds,...tableColumn.cellIds??[]].reduce((n,id)=>n+id.length,0):0);if(totalTableUnits>1_000_000)reject('document-budget','Метадані таблиць перевищують бюджет.');
         const legacy=Object.getOwnPropertyDescriptor(item,'legacySyntax');if(legacy&&(!('value' in legacy)||legacy.value!==true))reject('invalid-input','Некоректний синтаксичний профіль.');
         const pre=Object.getOwnPropertyDescriptor(item,'preStatistics');if(pre&&(!('value'in pre)||pre.value!==true))reject('invalid-input','Некоректний статистичний профіль.');
        const bounds=Object.getOwnPropertyDescriptor(item,'parameterBounds');if(bounds&&!('value' in bounds))reject('invalid-input','Accessors у межах параметра не підтримуються.');
        const parameterBounds=bounds?copyParameterBounds(bounds.value):undefined;
        const connect=Object.getOwnPropertyDescriptor(item,'connectPoints');if(connect&&(!('value' in connect)||connect.value!==true))reject('invalid-input','Некоректне з’єднання точок.');
         const shuffle=Object.getOwnPropertyDescriptor(item,'shuffleOrders');if(shuffle&&!('value' in shuffle))reject('invalid-input','Accessors у shuffle не підтримуються.');const shuffleOrders=shuffle?copyShuffleOrders(shuffle.value):undefined;
         const random=Object.getOwnPropertyDescriptor(item,'randomSamples');if(random&&!('value' in random))reject('invalid-input','Accessors у random не підтримуються.');const randomSamples=random?copyRandomSamples(random.value):undefined;
        const slider=Object.getOwnPropertyDescriptor(item,'sliderBounds');if(slider&&!('value' in slider))reject('invalid-input','Accessors у межах слайдера не підтримуються.');
        const sliderBounds=slider?copySliderBounds(slider.value):undefined;
        const presentationInput=Object.getOwnPropertyDescriptor(item,'presentation');if(presentationInput&&!('value'in presentationInput))reject('invalid-input','Getters у формулах вигляду не підтримуються.');const presentation=presentationInput?copyPresentationSources(presentationInput.value):undefined;
        if (byId.has(id.value)) reject('duplicate-row-id', 'ID рядка має бути унікальним.', { rowIds: [id.value] });
         totalSource += presentationSourceLength(presentation)+shuffleOrdersLength(shuffleOrders)+randomSamplesLength(randomSamples)+sliderBoundsLength(sliderBounds)+source.value.length+(parameterBounds?parameterBounds.min.length+parameterBounds.max.length:0);
        if (totalSource > documentLimits.maxTotalSourceLength) reject('document-budget', 'Перевищено сумарну довжину source.');
         const row: WorkingRow = { input: { id: id.value, source: source.value,...(tableCell?{tableCell}:{}),...(tableColumn?{tableColumn}:{}),...(legacy?{legacySyntax:true as const}:{}),...(pre?{preStatistics:true as const}:{}),...(parameterBounds?{parameterBounds}:{}),...(sliderBounds?{sliderBounds}:{}),...(presentation?{presentation}:{}),...(shuffleOrders?{shuffleOrders}:{}),...(randomSamples?{randomSamples}:{}),...(connect?{connectPoints:true as const}:{}) }, explicit: !!preparing && index === 0,
          kind: 'expression', parameters: [],
          body: source.value, dependencies: new Set(), remainingTimeMs: limits.maxTimeMs };
        rows.push(row); byId.set(id.value, row);
      }
      const tableCounts=tableRowCounts(rows.map(row=>row.input));if(tableCounts.ordinary>documentLimits.maxRows)reject('document-budget','Перевищено кількість mathematical items.');
      const tableGroups=new Map<string,WorkingRow[]>();for(const row of rows){const col=row.input.tableColumn;if(col)tableGroups.set(col.tableId,[...tableGroups.get(col.tableId)??[],row]);}
      function rowWork<T>(row: WorkingRow, action: (deadline: number) => T): CalculatorResult<T> {
        const start = performance.now();
        const deadline = start + row.remainingTimeMs;
        const result = attempt(() => {
          checkTime(deadline);
          const value = action(deadline);
          checkTime(deadline);
          return value;
        });
        // Charge only work on this row, not time waiting for the other rows in
        // the two passes. Parsing, expansion and evaluation share its budget.
        row.remainingTimeMs -= performance.now() - start;
        return result;
      }
      function remainingBudget(deadline: number): Limits {
        const remaining = Math.floor(deadline - performance.now());
        if (remaining < 1) reject('time-budget', 'Перевищено час обробки рядка.');
        return { ...limits, maxTimeMs: Math.min(limits.maxTimeMs, remaining) };
      }

      // Pass 1: collect definition heads even when their body is incomplete.
      // Parsing a head does not require a declaration of its symbol.
      const definitions = new Map<string, Definition>();
      for (const row of rows) {
        checkDocument();
        const header = rowWork(row, deadline => {
          if (row.input.source.length > limits.maxSourceLength) reject('source-budget', 'Рядок перевищує ліміт source.');
          const sep=row.input.legacySyntax?-1:regressionSeparator(row.input.source);
          if(sep>=0){
            if(row.explicit)reject('invalid-type','Рядок регресії є результатом підбору, не кривою.');
            row.kind='regression';row.body=regressionBody(row.input.source,sep);
            row.regression={lhs:row.input.source.slice(0,sep),names:[],predictors:[]};return;
          }
          const equal = definitionEqual(row.input.source);
          if (equal < 0) return;
           const head = unwrap(parser.parseRow(row.input.source.slice(0, equal), new Set(), remainingBudget(deadline),row.input.legacySyntax,row.input.preStatistics)).rawAst;
          if(head==='r'&&!row.input.legacySyntax&&preparing!=='curve'){row.kind='curve';row.spatial='polar-curve';row.parameters=['theta'];row.body=row.input.source.slice(equal+1);return;}
          const hasCoordinate=(node:unknown):boolean=>node==='x'||node==='y'||Array.isArray(node)&&node.slice(1).some(hasCoordinate);
          const hasY=(node:unknown):boolean=>node==='y'||Array.isArray(node)&&(node[0]==='Restrict'?hasY(node[1]):node.slice(1).some(hasY));
           if(preparing!=='curve'&&(head==='x'||Array.isArray(head)&&Object.hasOwn(REAL_OPERATORS,head[0])&&hasCoordinate(head)||head==='y'&&hasY(unwrap(parser.parseRow(row.input.source.slice(equal+1),new Set(['x','y']),remainingBudget(deadline),row.input.legacySyntax,row.input.preStatistics)).rawAst))){
            row.kind='curve';row.spatial='implicit-curve';row.body=row.input.source;return;
          }
          if (row.explicit) {
            if (head !== 'y') reject('unsupported-node', 'Потрібна явна крива y=E(x) або E(x).');
          } else if(head==='y'){row.kind='curve';
          } else if (typeof head === 'string') {
            row.symbol = definitionSymbol(head); row.kind = 'variable';
          } else if (Array.isArray(head)) {
            row.symbol = definitionSymbol(head[0]); row.kind = 'function';
          } else reject('invalid-definition', 'Ліва частина має бути символом або заголовком функції.');
          row.body = row.input.source.slice(equal + 1);
          if (!row.explicit&&row.kind!=='curve') {
            const previous = definitions.get(row.symbol!);
            if (previous) {
              previous.rows.push(row);
              if (previous.kind !== row.kind) previous.kind = 'conflict';
            } else definitions.set(row.symbol!, { symbol: row.symbol!, kind: row.kind as 'variable' | 'function', rows: [row] });
          }
          if (row.kind === 'function') {
            const parameters = (head as unknown[]).slice(1);
            if (parameters.length > documentLimits.maxParameters) reject('operation-budget', 'Забагато параметрів функції.');
            row.parameters = parameters.map(parameter => {
              const name = typeof parameter === 'string' ? normalizeSymbol(parameter) : undefined;
              if (!name || constants.has(name) || VIEWPORT_SYMBOLS.some(s=>s===name) || isActivationName(parameter)) reject('invalid-definition', 'Параметр має бути дозволеним локальним символом.');
              return name;
            });
            if (new Set(row.parameters).size !== row.parameters.length) reject('invalid-definition', 'Локальні параметри мають бути різними.');
          }
           if (row.body.includes('=') && !/[<>!]=|[{}]|^\s*cases\(/.test(row.body)&&!(!row.input.legacySyntax&&(hasGeneratorSource(row.body)||hasAnalysisSource(row.body)))) reject('unsupported-node', 'Підтримується лише одне визначення на рядок.');
        });
        if (!header.ok) { row.diagnostic = row.headerError = header.diagnostic; if (!row.symbol) row.kind = 'invalid'; }
        else {
          // Keep the original whole-row lexical budget despite splitting the
          // definition head and body. A bad body still leaves its kind known.
           const lexical = rowWork(row, deadline => prepareRealSource(row.input.source, limits, deadline,row.input.legacySyntax,row.input.preStatistics));
          if (!lexical.ok) row.diagnostic = lexical.diagnostic;
        }
      }
      // Register model outputs before resolving any consumer, regardless of order.
      const authoredDefinitions=new Set(definitions.keys());
      for(const row of rows){
        if(!row.regression||row.diagnostic)continue;
        const fit=row.regression;
        const header=rowWork(row,deadline=>{
          const raw=unwrap(parser.parseRow(row.body,new Set([...authoredDefinitions,...constants,...VIEWPORT_SYMBOLS]),remainingBudget(deadline))).rawAst;
          const leaves=new Set<string>(),pending=[raw];
          while(pending.length){
            checkTime(deadline);checkDocument();const n=pending.pop();
            if(typeof n==='string'){
              const s=normalizeSymbol(n);if(s&&!constants.has(s)&&!VIEWPORT_SYMBOLS.some(v=>v===s))leaves.add(s);
            }else if(Array.isArray(n))pending.push(...n.slice(1));
          }
          for(const s of leaves)(authoredDefinitions.has(s)?fit.predictors:fit.names).push(s);
          if(!fit.predictors.length||!fit.names.length||fit.names.length>ANALYSIS_LIMITS.fitParameters)
            reject('invalid-definition','Регресія потребує джерела прогнозу й 1–4 невизначених параметри.');
          fit.names=fit.names.map(definitionSymbol);
          for(const name of fit.names){
            const old=definitions.get(name);if(old)old.rows.push(row);
            else definitions.set(name,{symbol:name,kind:'variable',rows:[row]});
          }
        });
        if(!header.ok)row.diagnostic=header.diagnostic;
      }
      for (const definition of definitions.values()) {
        if (definition.rows.length < 2) continue;
        const code = definition.kind === 'conflict' ? 'symbol-kind-conflict' : 'duplicate-definition';
        for (const row of definition.rows) row.diagnostic = { code,
          message: code === 'symbol-kind-conflict' ? 'Символ визначено як scalar і функцію.' : 'Символ визначено кілька разів.',
          symbol: definition.symbol, rowIds: sorted(definition.rows.map(item => item.input.id)) };
      }

      // Bounds are scalar expressions in the same parser, graph, expansion and
      // budget as authored rows. They do not replace the variable's value: an
      // invalid bound disables its slider while ordinary dependents stay usable.
      const boundRows=new Map<string,WorkingRow[]>();
      if(!preparing&&includeBounds)for(const owner of [...rows])if(owner.input.sliderBounds){
        const virtual:WorkingRow[]=[];
        for(const key of SLIDER_BOUND_KEYS){
          let id='@slider:'+byId.size;while(byId.has(id))id+=':';
           const row:WorkingRow={input:{id,source:owner.input.sliderBounds[key],...(owner.input.legacySyntax?{legacySyntax:true as const}:{}),...(owner.input.preStatistics?{preStatistics:true as const}:{})},
            explicit:false,boundOwner:owner.input.id,boundKey:key,boundPath:'slider/'+key,kind:'expression',parameters:[],body:owner.input.sliderBounds[key],dependencies:new Set(),remainingTimeMs:limits.maxTimeMs};
          if(definitionEqual(row.body)>=0)row.diagnostic={code:'invalid-definition',message:'Межа слайдера — вираз, а не визначення.'};
          virtual.push(row);rows.push(row);byId.set(id,row);
        }
        boundRows.set(owner.input.id,virtual);
      }

      type PresentationBinding={parts:readonly TemplatePart[];rows:WorkingRow[];error?:CalculatorDiagnostic};
      const presentationRows=new Map<string,Map<PresentationField,PresentationBinding>>();
      if(!preparing&&includeBounds)for(const owner of [...rows])if(owner.input.presentation){
        const fields=new Map<PresentationField,PresentationBinding>();
        for(const [field,source] of Object.entries(owner.input.presentation) as [PresentationField,string][]){
          checkDocument();const parsed=attempt(()=>PRESENTATION_FIELDS[field]==='template'?presentationTemplate(source):[{kind:'expression' as const,source}]);
          if(!parsed.ok){fields.set(field,{parts:[],rows:[],error:parsed.diagnostic});continue;}
          const virtual:WorkingRow[]=[];
          for(const part of parsed.value){if(part.kind!=='expression')continue;
            let id='@presentation:'+byId.size;while(byId.has(id))id+=':';
             const row:WorkingRow={input:{id,source:part.source,...(owner.input.preStatistics?{preStatistics:true as const}:{})},explicit:false,boundOwner:owner.input.id,boundPath:'presentation/'+field+'/'+virtual.length,presentationField:field,kind:'expression',parameters:[],body:part.source,dependencies:new Set(),remainingTimeMs:limits.maxTimeMs};
            if(PRESENTATION_FIELDS[field]!=='condition'&&definitionEqual(part.source)>=0)row.diagnostic={code:'invalid-definition',message:'Формула вигляду — вираз, а не визначення.'};
            virtual.push(row);rows.push(row);byId.set(id,row);
          }
          fields.set(field,{parts:parsed.value,rows:virtual});
        }
        presentationRows.set(owner.input.id,fields);
      }

      // Pass 2: reparse under the complete kind table and lexical parameters.
      for(const row of rows)for(const id of row.input.tableColumn?.cellIds??[])row.dependencies.add(id);
      // Scalar application retains CE's multiplication precedence; unknown
      // heads retain call syntax and get the profile's ambiguity diagnostic.
      let totalNodes = 0;
      let totalDependencies = 0;
      for (const row of rows) {
        checkDocument();
        if (row.diagnostic) continue;
        const parsed = rowWork(row, deadline => {
          const locals = new Set(row.parameters);
          if (row.explicit||row.kind==='curve') locals.add('x');
          if(row.spatial==='implicit-curve'||row.spatial==='inequality')locals.add('y');
          const scalars = new Set([...constants, ...locals, ...VIEWPORT_SYMBOLS]);
          for (const definition of definitions.values()) if (definition.kind === 'variable') scalars.add(definition.symbol);
           let parsedRaw = unwrap(parser.parseRow(row.body, scalars, remainingBudget(deadline),row.input.legacySyntax,row.input.preStatistics)).rawAst;
          const containsSelf=(node:unknown):boolean=>Array.isArray(node)&&(node[0]===row.symbol||node.slice(1).some(containsSelf));
          let cases=parsedRaw;while(Array.isArray(cases)&&cases[0]==='Delimiter'&&cases.length===2)cases=cases[1];
          if(!row.input.legacySyntax&&row.kind==='function'&&Array.isArray(cases)&&cases[0]==='Which'&&containsSelf(cases)){
            if(row.parameters.length!==1)reject('invalid-arity','Рекурсія підтримує один індекс.');
            if(!cases.slice(2).some((n,i)=>i%2===0&&!containsSelf(n)))
              reject('domain-error','Рекурсивне визначення потребує базової гілки.',{reason:'recursion-no-base'});
            row.recursive=true;
          }
          if(Array.isArray(parsedRaw)&&parsedRaw[0]==='PrimeFunction'&&parsedRaw.length===2)
            parsedRaw=['PrimeCall',parsedRaw[1],'x'];
          const raw=row.spatial==='polar-curve'?['Delimiter',parsedRaw]:parsedRaw;
          if(Array.isArray(raw)&&raw[0]==='Restrict')locals.add('y');
          if(!row.boundOwner&&preparing!=='curve'&&isRegionCondition(raw)){
            row.kind='curve';row.spatial='inequality';locals.add('x');locals.add('y');
          }
          // Only a top-level round tuple is a point. Ordinary Delimiter nodes
          // remain scalar grouping; tuples inside calls/arithmetic stay invalid.
          const point = Array.isArray(raw) && raw[0] === 'Delimiter' && Array.isArray(raw[1]) && raw[1][0] === 'Sequence';
          if (!row.boundOwner && point && row.kind === 'expression' && row.body === row.input.source && preparing !== 'curve') {
            if (raw[1].length !== 3) reject('invalid-arity', 'Точка потребує рівно двох координат.');
            const hasT=(node:unknown):boolean=>node==='t'||Array.isArray(node)&&node.slice(1).some(hasT);
            if(hasT(raw)&&(!row.input.legacySyntax||!definitions.has('t'))){row.kind='curve';row.spatial='parametric-curve';row.parameters=['t'];locals.add('t');}
            else row.kind = 'point'; locals.delete('x');
          }
          let nodes = row.kind === 'function' ? row.parameters.length + 2 : row.kind === 'variable' ? 2 : 0;
          totalNodes += nodes;
          if (totalNodes > documentLimits.maxTotalNodes) reject('document-budget', 'Перевищено сумарний розмір AST.');
          function reference(symbol: string, application: boolean): Definition | undefined {
            if (locals.has(symbol) || constants.has(symbol) || VIEWPORT_SYMBOLS.some(s=>s===symbol)) return undefined;
            const definition = definitions.get(symbol);
            if(!definition){row.deferredReference??={code:application?'ambiguous-call-or-product':'unknown-symbol',message:application?'Визначте вид символу або запишіть явне множення s*E.':'Символ не визначено.',symbol};return;}
            if(!row.deferredReference)for(const dependency of definition.rows)if(!(row.recursive&&application&&dependency===row))row.dependencies.add(dependency.input.id);
            return definition;
          }
          function walk(node: unknown, depth: number): CalculatorAst {
            checkTime(deadline); checkDocument();
            if (++nodes > limits.maxNodes) reject('node-budget', 'Перевищено розмір дерева рядка.');
            if (++totalNodes > documentLimits.maxTotalNodes) reject('document-budget', 'Перевищено сумарний розмір AST.');
            if (depth > limits.maxDepth) reject('depth-budget', 'Перевищено глибину AST рядка.');
            if (!Array.isArray(node)) {
              const leaf = validateRealAst(node, limits, deadline);
              if (typeof leaf === 'string' && leaf!=='True' && leaf!=='False') {
                if(!row.boundOwner&&!row.explicit&&leaf==='x'&&!locals.has(leaf)&&(row.kind==='expression'||row.kind==='curve')){row.kind='curve';locals.add('x');}
                const definition = reference(leaf, false);
                if(definition?.kind==='function')row.deferredReference??={code:'function-requires-call',message:'Функцію потрібно викликати з аргументами.',symbol:leaf};
              }
              return leaf as CalculatorAst;
            }
            const [original, ...args] = node;
            const operator = original === 'InvisibleOperator' ? 'Multiply' : original;
            if(operator==='PrimeCall'){
              const name=typeof args[0]==='string'?normalizeSymbol(args[0]):undefined;
              if(!name||args.length!==2)reject('invalid-arity','Prime потребує імені функції та одного аргументу.');
              const d=reference(name,true);
              if(d&&d.kind!=='function')reject('invalid-type','Prime застосовується до функції.',{symbol:name});
              return ['PrimeCall',name,walk(args[1],depth+1)];
            }
            if(['ScopedWith','Differentiate','Integral','SumOver','ProductOver'].includes(operator)){
              const name=generatorBinder(args[0]),had=locals.has(name);
              if(operator==='ScopedWith'&&had)reject('invalid-symbol','with не може захопити активний параметр.',{reason:'with-capture',symbol:name});
              if(operator==='ScopedWith'&&!definitions.has(name)&&usesFreeName(args[2],name))
                reject('cyclic-dependency','Права частина with не бачить власного локального визначення.',{reason:'with-cycle',symbol:name});
              const bounds=args.slice(2).map(arg=>walk(arg,depth+1));
              if(operator==='Differentiate'&&!bounds.length){
                if(name==='x'&&!had&&(row.kind==='expression'||row.explicit)){row.kind='curve';locals.add('x');}
                else if(!had)reference(name,false);
              }
              const keep=locals.has(name);locals.add(name);
              let body:CalculatorAst;
              try{body=walk(args[1],depth+1);}finally{if(!keep)locals.delete(name);}
              return [operator,name,body,...bounds] as CalculatorAst;
            }
            if(depth===0&&row.spatial==='polar-curve'){
              const radius=walk(node,depth+1);locals.delete('theta');
               try{const bounds=row.input.parameterBounds??{min:'0',max:angle==='degrees'?'360':'2π'};return ['Polar',radius,walk(unwrap(parser.parseRow(bounds.min,scalars,remainingBudget(deadline),row.input.legacySyntax,row.input.preStatistics)).rawAst,depth+1),walk(unwrap(parser.parseRow(bounds.max,scalars,remainingBudget(deadline),row.input.legacySyntax,row.input.preStatistics)).rawAst,depth+1)];}finally{locals.add('theta');}
            }
            if(depth===0&&row.spatial==='parametric-curve'){
              const x=walk(args[0][1],depth+1),y=walk(args[0][2],depth+1);locals.delete('t');
              try{const bounds=row.input.parameterBounds??{min:'0',max:angle==='degrees'?'360':'2π'};
                 return ['Parametric',x,y,walk(unwrap(parser.parseRow(bounds.min,scalars,remainingBudget(deadline),row.input.legacySyntax,row.input.preStatistics)).rawAst,depth+1),walk(unwrap(parser.parseRow(bounds.max,scalars,remainingBudget(deadline),row.input.legacySyntax,row.input.preStatistics)).rawAst,depth+1)];
              }finally{locals.add('t');}
            }
            if (depth === 0 && row.kind === 'point') {
              return ['Point', walk(args[0][1], depth + 1), walk(args[0][2], depth + 1)];
            }
            if (operator === 'Delimiter' && Array.isArray(args[0]) && args[0][0] === 'Sequence') {
              if(row.input.legacySyntax)reject('invalid-type','Legacy tuple не є scalar-аргументом.',{operator});
              if(args[0].length!==3)reject('invalid-arity','Точка потребує двох координат.');
              return ['Point',walk(args[0][1],depth+1),walk(args[0][2],depth+1)];
            }
            if(row.input.legacySyntax&&(isGeometryOperator(operator)||isCollectionOperator(operator)))reject('unsupported-node','Typed geometry не входить до legacy profile.',{operator});
            if(operator==='Restrict'){
              const value=walk(args[0],depth+1),hadY=locals.has('y');locals.add('y');
              try{return ['Restrict',value,walk(args[1],depth+1)];}finally{if(!hadY)locals.delete('y');}
            }
            if(operator==='For'){
              row.contextual=true;
              if(args.length<2||args.length>33)reject('invalid-arity','for потребує від 1 до 32 локальних визначень.');
              const previous=new Set(locals),names=new Set<string>(),bindings:CalculatorAst[]=[];
              try{
                for(const binding of args.slice(1)){if(!Array.isArray(binding)||binding[0]!=='Bind'||binding.length!==3)reject('invalid-type','Некоректне локальне визначення for.');const name=generatorBinder(binding[1]);if(names.has(name))reject('invalid-symbol','Повторено локальну змінну for.');bindings.push(['Bind',name,walk(binding[2],depth+1)]);names.add(name);locals.add(name);}
                return ['For',walk(args[0],depth+1),...bindings];
              }finally{locals.clear();for(const name of previous)locals.add(name);}
            }
            const arity = isActivationName(operator) ? [ACTIVATIONS[operator].arity, ACTIVATIONS[operator].arity]
              : operator === 'Delimiter' ? [1, 1] : Object.hasOwn(REAL_OPERATORS, operator)
              ? REAL_OPERATORS[operator as RealOperator] : undefined;
            if (arity) {
              if (args.length < arity[0] || args.length > arity[1]) reject('invalid-arity', 'Неправильна кількість аргументів.', { operator });
              return [operator, ...args.map(arg => walk(arg, depth + 1))] as CalculatorAst;
            }
            const symbol = typeof operator === 'string' ? normalizeSymbol(operator) : undefined;
            if (!symbol) reject('unsupported-node', 'Ця конструкція не підтримується E2.4.', { operator });
            const definition = reference(symbol, true);
            if (!definition || definition.kind === 'variable') {
              if (args.length !== 1) reject('invalid-arity', 'Scalar-множення потребує одного виразу в дужках.', { symbol });
              return ['Multiply', symbol, walk(args[0], depth + 1)];
            }
            if (definition.kind === 'function' && definition.rows.length === 1 && !definition.rows[0].headerError
              && args.length !== definition.rows[0].parameters.length) {
              reject('invalid-arity', 'Кількість аргументів не відповідає параметрам функції.', { symbol });
            }
            return ['Call', symbol, ...args.map(arg => walk(arg, depth + 1))];
          }
          function usesFreeName(node:unknown,name:string):boolean{
            checkTime(deadline);checkDocument();
            const matches=(n:unknown)=>typeof n==='string'&&normalizeSymbol(n)===name;
            if(!Array.isArray(node))return matches(node);
            const [op,...args]=node;
            const uses=(n:unknown)=>usesFreeName(n,name);
            // A binder only shadows its body, not its bounds or RHS.
            if(['ScopedWith','Differentiate','Integral','SumOver','ProductOver'].includes(op))
              return (op==='Differentiate'&&args.length===2&&matches(args[0]))||args.slice(2).some(uses)||!matches(args[0])&&uses(args[1]);
            if(op==='For'){
              for(const binding of args.slice(1)){
                if(!Array.isArray(binding)||binding[0]!=='Bind')continue;
                if(uses(binding[2]))return true;
                if(matches(binding[1]))return false;
              }
              return uses(args[0]);
            }
            if(op==='Restrict'&&name==='y')return uses(args[0]);
            return matches(op)||args.some(uses);
          }
          let ast:CalculatorAst;
          if(row.regression){
             const lhs=walk(unwrap(parser.parseRow(row.regression.lhs,scalars,remainingBudget(deadline),row.input.legacySyntax,row.input.preStatistics)).rawAst,1);
            for(const s of row.regression.names)locals.add(s);
            ast=['Regression',lhs,walk(raw,1)];
          }else ast=walk(raw, 0);
          // Presentation conditions may also return a numeric 0/1 list. Lower
          // only value positions; comparison arguments keep ordinary semantics.
          function conditionValue(node:CalculatorAst):CalculatorAst{
            checkTime(deadline);
            if(node==='True'||node==='False'||Array.isArray(node)&&['Less','LessEqual','Greater','GreaterEqual','Equal','NotEqual','And','Or','Not'].includes(node[0] as string))return ['ConditionValue',node];
            if(!Array.isArray(node))return node;
            const branch=node as readonly CalculatorAst[];
            if(node[0]==='For')return ['For',conditionValue(node[1] as CalculatorAst),...branch.slice(2)] as CalculatorAst;
            if(node[0]==='List'||node[0]==='Delimiter')return [node[0],...branch.slice(1).map(n=>conditionValue(n))] as CalculatorAst;
            if(node[0]==='Which')return ['Which',...branch.slice(1).map((n,i)=>i%2?conditionValue(n):n)] as CalculatorAst;
            return node;
          }
          return row.presentationField&&PRESENTATION_FIELDS[row.presentationField]==='condition'?conditionValue(ast):ast;
        });
        totalDependencies += row.dependencies.size;
        if (totalDependencies > documentLimits.maxDependencies) reject('document-budget', 'Перевищено кількість залежностей.');
        if(parsed.ok){row.ast=parsed.value;if(hasContinuousAst(row.ast)&&row.kind!=='function'){row.kind='curve';row.spatial='generated-curve';row.parameters=[];}if(row.deferredReference)row.diagnostic=row.deferredReference;}
        else if (parsed.diagnostic.code === 'document-budget') throw new CalculatorFailure(parsed.diagnostic);
        else row.diagnostic=row.deferredReference??parsed.diagnostic;
      }

      // Add owner→bounds edges only for the bounds-cycle check. Mixing those
      // edges into scalar evaluation would poison a valid scalar source and
      // could silently substitute a previous value after a bounds failure.
      const sliderDependencies=new Map<string,string[]>();
      for(const [owner,virtual] of boundRows){
        const seen=new Set<string>(),pending=virtual.map(r=>r.input.id);let cycle=false;
        while(pending.length){
          checkDocument();const id=pending.pop()!;
          if(id===owner){cycle=true;continue;}if(seen.has(id))continue;seen.add(id);
          pending.push(...byId.get(id)!.dependencies,...(boundRows.get(id)?.map(r=>r.input.id)??[]));
        }
        const dependencies=sorted([...seen].filter(id=>!byId.get(id)!.boundOwner));
        sliderDependencies.set(owner,dependencies);
        if(cycle)for(const row of virtual)row.diagnostic??={code:'cyclic-dependency',message:'Циклічна залежність меж слайдера.',rowIds:sorted([owner,...dependencies])};
      }

      // Iterative SCC analysis: distinguish actual cycle members from rows
      // which only depend on a cycle. Graph traversal never recurses in JS.
      // A scoped for consumes dependency source under its overrides, not an
      // already evaluated global value. Context cycles are checked during
      // bounded expansion; source edges remain in the public dependency data.
      const valueDependencies=(row:WorkingRow)=>row.contextual?[]:row.dependencies;
      const visited = new Set<string>();
      const order: string[] = [];
      for (const row of rows) {
        if (visited.has(row.input.id)) continue;
        const pending: [string, boolean][] = [[row.input.id, false]];
        while (pending.length) {
          checkDocument();
          const [id, finished] = pending.pop()!;
          if (finished) { order.push(id); continue; }
          if (visited.has(id)) continue;
          visited.add(id); pending.push([id, true]);
          for (const dependency of valueDependencies(byId.get(id)!)) if (!visited.has(dependency)) pending.push([dependency, false]);
        }
      }
      const reverse = new Map(rows.map(row => [row.input.id, [] as string[]]));
      for (const row of rows) for (const dependency of valueDependencies(row)) reverse.get(dependency)!.push(row.input.id);
      visited.clear();
      for (const id of [...order].reverse()) {
        if (visited.has(id)) continue;
        const component: string[] = [];
        const pending = [id];
        while (pending.length) {
          checkDocument();
          const current = pending.pop()!;
          if (visited.has(current)) continue;
          visited.add(current); component.push(current); pending.push(...reverse.get(current)!);
        }
        if (component.length > 1 || !byId.get(id)!.contextual&&byId.get(id)!.dependencies.has(id)) {
          for (const member of component) {
            const row = byId.get(member)!;
            row.diagnostic ??= { code: 'cyclic-dependency', message: 'Циклічна залежність; рекурсія в E2.4 не підтримується.', rowIds: sorted(component) };
          }
        }
      }
      for (const row of rows) if (row.diagnostic) row.result = { ok: false, diagnostic: row.diagnostic };

      const allowed=new Set<string>();let evaluatingRowId='',analysisRow:string|undefined,shuffleDraws=0;
       const stochasticTarget=realizeShuffle??realizeRandom;
       if(stochasticTarget){
         if(!byId.has(stochasticTarget))reject('invalid-input','Рядок випадкової дії відсутній.');
         const pending=[stochasticTarget];while(pending.length){checkDocument();const id=pending.pop()!;if(allowed.has(id))continue;allowed.add(id);pending.push(...byId.get(id)!.dependencies,...[...presentationRows.get(id)?.values()??[]].flatMap(field=>field.rows.flatMap(row=>[...row.dependencies])));}
      }
      const projectedAnalysis=mode.analysis??analysisUnavailable();
      let realizingAnalysis=false;
      // Only the separate explicit Shuffle request can revisit long nodes
      // containing a shuffle in its authorized dependency cone. Reuse the
      // accepted projection for all other long nodes, including graph probes.
      const shuffleAnalysis:AnalysisAccess=(node,run,context)=>{
        if(realizingAnalysis)return run();
        if(allowed.has(evaluatingRowId)){
          const pending=[node,...(context?.captures.map(c=>c[2])??[])];
          while(pending.length){
            checkDocument();context?.check?.();
            const part=pending.pop()!;if(!Array.isArray(part))continue;
             if(realizeShuffle&&part[0]==='KeyedShuffle'||realizeRandom&&part[0]==='randomkeyed'){
              realizingAnalysis=true;try{return run();}finally{realizingAnalysis=false;}
            }
            for(let i=1;i<part.length;i++)pending.push(part[i]);
          }
        }
        return projectedAnalysis(node,run,context);
      };
       const analysisAccess=stochasticTarget?shuffleAnalysis:mode.analysis;
       const runtimeOptions:import('../math/runtime.ts').RuntimeOptions={random:(meta,method,args,check,extentOnly)=>{
         const owner=byId.get(meta.owner);
         if(!owner)reject('invalid-input','Джерело випадкової вибірки більше не існує.');
         const proposals=randomized.get(meta.owner),fresh=proposals?.find(s=>s.site===meta.site&&s.recipe===meta.recipe);
         if(fresh)return fresh;
         // A dependency with a current sample is never silently regenerated by
         // clicking a consumer. Missing prerequisites must be materialized first.
         if(extentOnly||realizeRandom!==meta.owner||!allowed.has(evaluatingRowId))return meta.sample;
         const prior=realizingAnalysis;let sample:RandomSample;
         realizingAnalysis=true;
         try{sample={site:meta.site,recipe:meta.recipe,...drawSample(method,args(),check)};}
         finally{realizingAnalysis=prior;}
          // Only new draws count here. An old sample at another site may be
          // replaced later in this same evaluation. Merge dormant sites once
          // the entire row has finished successfully.
          const next=[...(proposals??[]).filter(s=>s.site!==meta.site),sample];
         let checked:RandomSamples;try{checked=copyRandomSamples(next);}catch{throw new MathFailure('operation-budget','Збережені випадкові вибірки перевищують бюджет.');}
         randomized.set(meta.owner,checked);return sample;
       },shuffle:(namespace:string,input:NumericList,meter:import('../math/collections.ts').CollectionMeter,extentOnly=false):readonly string[]=>{
        const [ownerId,site]=JSON.parse(namespace) as [string,string],owner=byId.get(ownerId);
        if(!owner)throw new MathFailure('invalid-input','Джерело shuffle більше не існує.');
        const proposals=realized.get(ownerId),fresh=proposals?.find(entry=>entry.site===site&&sameShuffleKeys(entry.order,input.keys));
        if(fresh)return fresh.order;
        const stored=owner.input.shuffleOrders?.find(entry=>entry.site===site&&sameShuffleKeys(entry.order,input.keys));
         if(extentOnly||!realizeShuffle||!allowed.has(ownerId)||!allowed.has(evaluatingRowId)){if(stored)return stored.order;throw new MathFailure('invalid-input','Натисніть «Перемішати», щоб зберегти фактичну перестановку.',{reason:'unrealized-shuffle'});}
        const order=drawShuffleOrder(input.keys,meter),entries=proposals??[...(owner.input.shuffleOrders??[])],next=entries.filter(entry=>entry.site!==site||!sameShuffleKeys(entry.order,input.keys));next.push({site,order});
        let checked:ShuffleOrders;try{checked=copyShuffleOrders(next);}catch{throw new MathFailure('operation-budget','Збережені перестановки shuffle перевищують бюджет.');}realized.set(ownerId,[...checked]);shuffleDraws++;return order;
      },get analysisRow(){return analysisRow;},...(analysisAccess?{analysis:analysisAccess}:{})};
      const authoredSites=new WeakMap<WorkingRow,WeakMap<object,string>>();
      function sourceSite(owner:WorkingRow,node:CalculatorAst,deadline:number):string{
        let sites=authoredSites.get(owner);if(!sites){
          sites=new WeakMap();authoredSites.set(owner,sites);const pending:[CalculatorAst,string][]=[[owner.ast!,'']];
          while(pending.length){checkTime(deadline);checkDocument();const [current,path]=pending.pop()!;if(!Array.isArray(current))continue;sites.set(current,path);for(let i=1;i<current.length;i++)pending.push([current[i] as CalculatorAst,path+'/'+i]);}
        }
        return sites.get(node as object)??'';
      }
      let generatorAuthoredNames:Set<string>|undefined;
      function expanded(row: WorkingRow, deadline: number): RealAst {
        let nodes = 0, calls = 0,localSequence=0,collectingTableDomains=false;const activeDefinitions=new Set<string>();const usedLocals=new Set<string>();
        let recursiveOwner:WorkingRow|undefined;
        const freshLocal=()=>{
          if(!generatorAuthoredNames){generatorAuthoredNames=new Set();for(const item of rows){const pending:unknown[]=[item.ast];while(pending.length){checkTime(deadline);checkDocument();const node=pending.pop();if(typeof node==='string')generatorAuthoredNames.add(node);else if(Array.isArray(node))pending.push(...node.slice(1));}}}
          let name:string;do{name='n_local'+localSequence++;}while(generatorAuthoredNames.has(name)||usedLocals.has(name));usedLocals.add(name);return name;
        };
        function count(depth: number): void {
          checkTime(deadline); checkDocument();
          if (++nodes > Math.min(limits.maxNodes, documentLimits.maxExpansionNodes)) reject('node-budget', 'Розгортання перевищує ліміт AST.');
          if (depth > limits.maxDepth) reject('depth-budget', 'Перевищено глибину розгортання.');
        }
        function copy(node: RealAst, depth: number): RealAst {
          count(depth);
          if (!Array.isArray(node)) return node;
          const branch = node as readonly RealAst[];
          return [branch[0], ...branch.slice(1).map(arg => copy(arg, depth + 1))] as RealAst;
        }
        function expand(node: CalculatorAst, locals: ReadonlyMap<string, RealAst>, depth: number,owner:WorkingRow=row,overrides:ReadonlyMap<string,RealAst>=new Map()): RealAst {
          count(depth);if(node===undefined)reject('dependency-error','Source залежності не може бути розгорнуто.',{rowIds:[owner.input.id]});
          if (typeof node === 'string') {
            if (locals.has(node)) return copy(locals.get(node)!, depth + 1);
            if(node==='width'||node==='height'){if(!dimensions)reject('unknown-symbol','Розмір площини ще недоступний.',{symbol:node});return dimensions[node];}
            if (constants.has(node)||node==='True'||node==='False') return node;
             const entry=definitions.get(node);if(!entry)reject('unknown-symbol','Символ не визначено в локальному scope.',{symbol:node});if(entry.rows.length!==1||entry.kind==='conflict')reject('dependency-error','Неоднозначне джерело визначення.',{rowIds:entry.rows.map(r=>r.input.id)});if(entry.kind==='function')reject('function-requires-call','Функцію потрібно викликати.',{symbol:node});const definition=entry.rows[0];
             const body=expandDefinition(definition,new Map(overrides),depth+1,overrides);
             return definition.regression?['FitParameter',body,definition.regression.names.indexOf(node)]:body;
          }
           if (!Array.isArray(node)) return node as number | RealNumberLiteral;
           if(['ScopedWith','Differentiate','Integral','SumOver','ProductOver'].includes(node[0])){
             const binder=node[1] as string,name=freshLocal(),op=node[0] as 'ScopedWith'|'Differentiate'|'Integral'|'SumOver'|'ProductOver';
             const operands=node.slice(3).map(arg=>expand(arg as CalculatorAst,locals,depth+1,owner,overrides));
             if(op==='Differentiate'&&!operands.length)operands.push(expand(binder,locals,depth+1,owner,overrides));
             return [op,name,expand(node[2] as CalculatorAst,new Map([...locals,[binder,name]]),depth+1,owner,overrides),...operands];
           }
           if(node[0]==='Regression'){
             const fit=owner.regression!;
             const listSources=fit.predictors.filter(s=>{
               const source=definitions.get(s)?.rows[0]?.result;
               return source?.ok&&source.value.kind==='list';
             });
             if(listSources.length!==1)reject('invalid-type','Модель регресії потребує рівно одного незалежного числового списку.');
             const predictor=listSources[0],binder=freshLocal(),names=fit.names;
             const scope=new Map<string,RealAst>([[predictor,binder],...names.map(n=>[n,n] as const)]);
             return ['FitModel',expand(predictor,locals,depth+1,owner,overrides),expand(node[1],locals,depth+1,owner,overrides),
               binder,...names,expand(node[2],scope,depth+1,owner,overrides)];
           }
           if(node[0]==='PrimeCall'){
             const entry=definitions.get(node[1] as string);
             if(!entry||entry.rows.length!==1||entry.kind!=='function')reject('dependency-error','Похідна потребує коректного визначення функції.');
             const definition=entry.rows[0],name=freshLocal();
             if(definition.parameters.length!==1||definition.recursive)reject('invalid-type','Prime потребує нерекурсивної функції одного аргументу.');
             const scope=new Map([...overrides,[definition.parameters[0],name]]);
             return ['Differentiate',name,expandDefinition(definition,scope,depth+1,overrides),expand(node[2],locals,depth+1,owner,overrides)];
           }
          if(node[0]==='For'){
            const scope=new Map(locals),context=new Map(overrides),bindings:RealAst[]=[];
            for(const binding of node.slice(2) as readonly (readonly CalculatorAst[])[]){const input=expand(binding[2],scope,depth+1,owner,context),name=freshLocal();bindings.push(['Bind',name,input]);scope.set(binding[1] as string,name);context.set(binding[1] as string,name);}
            let body=expand(node[1] as CalculatorAst,scope,depth+1,owner,context);
            if(!collectingTableDomains){
              const tables=new Set<string>(),inspect=(tree:RealAst)=>{const pending=[tree];while(pending.length){checkTime(deadline);const part=pending.pop()!;if(!Array.isArray(part))continue;if(part[0]==='Column'||part[0]==='ColumnFormula')tables.add((JSON.parse(part[1] as string) as [string,string[]])[0]);pending.push(...(part as readonly RealAst[]).slice(['Column','ColumnFormula'].includes(part[0])?2:1));}};inspect(body);
              const probes:RealAst[]=[];collectingTableDomains=true;
              try{for(const table of tables)for(const column of tableGroups.get(table)??[]){if(column.ast===undefined)continue;try{const probe=expandDefinition(column,new Map(context),depth+1,context);probes.push(probe);inspect(probe);}catch(error){if(!(error instanceof CalculatorFailure)||!['unknown-symbol','dependency-error','cyclic-dependency','invalid-type'].includes(error.diagnostic.code))throw error;}}}finally{collectingTableDomains=false;}
              if(probes.length){count(depth+1);body=['TableScope',body,...probes];}
            }
            return ['KeyedFor',JSON.stringify([owner.boundOwner??owner.input.id,(owner.boundPath??'')+sourceSite(owner,node,deadline)]),body,...bindings];
          }
          if(node[0]==='Interval')return ['KeyedInterval',JSON.stringify([owner.boundOwner??owner.input.id,(owner.boundPath??'')+sourceSite(owner,node,deadline)]),...node.slice(1).map(arg=>expand(arg as CalculatorAst,locals,depth+1,owner,overrides))] as RealAst;
          if(node[0]==='Range')return ['KeyedRange',JSON.stringify([owner.boundOwner??owner.input.id,(owner.boundPath??'')+sourceSite(owner,node,deadline)]),...node.slice(1).map(arg=>expand(arg as CalculatorAst,locals,depth+1,owner,overrides))] as RealAst;
           if(node[0]==='Restrict')return ['Restrict',expand(node[1] as CalculatorAst,locals,depth+1,owner,overrides),expand(node[2] as CalculatorAst,new Map([...locals,['y','y']]),depth+1,owner,overrides)];
           if(node[0]==='random'||node[0]==='samplerandom'){
             if(owner.boundOwner||owner.kind==='function'||owner.kind==='curve')reject('invalid-type','random потребує окремого рядка даних без вільної координати.');
             const site=sourceSite(owner,node,deadline),recipe=JSON.stringify(node),stored=owner.input.randomSamples?.find(s=>s.site===site&&s.recipe===recipe);
              const args=node.slice(1).map(a=>expand(a as CalculatorAst,locals,depth+1,owner,overrides));
              if(args.some(a=>symbolsIn(a).length))reject('invalid-type','Випадкова вибірка потребує сталих параметрів.');
              if(realizeRandom!==owner.input.id&&stored?.scalar&&typeof stored.values[0]==='number')
                return randomElementAst(stored.values[0]);
              return ['randomkeyed',JSON.stringify([owner.input.id,site,recipe,stored??null]),node[0],...args];
           }
          if(node[0]==='Shuffle'){const site=sourceSite(owner,node,deadline);return ['KeyedShuffle',JSON.stringify([owner.boundOwner??owner.input.id,(owner.boundPath??'')+site,(owner.boundOwner?byId.get(owner.boundOwner)!.input:owner.input).shuffleOrders?.filter(entry=>entry.site===(owner.boundPath??'')+site)??[]]),expand(node[1] as CalculatorAst,locals,depth+1,owner,overrides)] as RealAst;}
          if(node[0]==='List')return ['KeyedList',JSON.stringify([owner.boundOwner??owner.input.id,(owner.boundPath??'')+sourceSite(owner,node,deadline)]),...node.slice(1).map(arg=>expand(arg as CalculatorAst,locals,depth+1,owner,overrides))] as RealAst;
          if (node[0] !== 'Call') return [node[0], ...node.slice(1).map(arg => expand(arg as CalculatorAst, locals, depth + 1,owner,overrides))] as RealAst;
          if (++calls > documentLimits.maxFunctionCalls) reject('operation-budget', 'Перевищено кількість викликів функцій.');
          const entry=definitions.get(node[1] as string);if(!entry||entry.rows.length!==1||entry.kind!=='function')reject('dependency-error','Функцію не можна розгорнути в цьому scope.',{symbol:node[1] as string});const definition=entry.rows[0];
           const args = node.slice(2).map(arg => expand(arg as CalculatorAst, locals, depth + 1,owner,overrides));
           if(definition.recursive){
             if(definition===recursiveOwner)return ['Recur',args[0]];
             const name=freshLocal(),prior=recursiveOwner;
             recursiveOwner=definition;
             try{return ['Recursive',name,expandDefinition(definition,new Map([...overrides,[definition.parameters[0],name]]),depth+1,overrides),args[0]];}
             finally{recursiveOwner=prior;}
           }
          const scope = new Map([...overrides,...definition.parameters.map((parameter,index)=>[parameter,args[index]] as const)]);
          const body=expandDefinition(definition,scope,depth+1,overrides);
          // All authored call arguments are checked, even if the body omits a
          // parameter. The same raw arguments supply exact exponent provenance.
          return ['WithArguments', ...args, body];
        }
        function expandColumn(definition:WorkingRow,locals:ReadonlyMap<string,RealAst>,depth:number,overrides:ReadonlyMap<string,RealAst>):RealAst{
          const column=definition.input.tableColumn!,keys=[...tableKeys(column)],extent=overrides.size?keys.length:columnExtents.get(column.tableId)??keys.length;while(keys.length<extent){count(depth+1);keys.push(JSON.stringify([column.tableId,'virtual',keys.length]));}const metadata=JSON.stringify([column.tableId,keys]);
          if(!column.cellIds)return ['ColumnFormula',metadata,expand(definition.ast!,locals,depth+1,definition,overrides)];
          // Blank authored cells are absent; a known source failure becomes a
          // deferred diagnostic in the same slot, not silently missing data.
          const fault=(d?:CalculatorDiagnostic):RealAst=>['AnalysisFault',d?.message??'Не вдалося обчислити комірку.',`table-cell:${d?.code??'invalid-input'}`];
          const values=column.cellIds.map(id=>{const cell=byId.get(id)!;
            if(!cell.body.trim())return ['AbsentCell'] as RealAst;
            if(cell.ast===undefined||!overrides.size&&cell.diagnostic)return fault(cell.diagnostic);
            try{return expandDefinition(cell,new Map(overrides),depth+1,overrides);}catch(error){if(error instanceof CalculatorFailure&&['unknown-symbol','dependency-error','invalid-type','cyclic-dependency'].includes(error.diagnostic.code))return fault(error.diagnostic);throw error;}
          });while(values.length<keys.length){count(depth+1);values.push(['AbsentCell']);}return ['Column',metadata,...values];
        }
        function expandDefinition(definition:WorkingRow,locals:ReadonlyMap<string,RealAst>,depth:number,overrides:ReadonlyMap<string,RealAst>):RealAst{
          const key=JSON.stringify([definition.input.id,[...overrides.keys()].sort()]);if(activeDefinitions.has(key))reject('cyclic-dependency','Циклічна залежність у локальному scope.',{rowIds:[definition.input.id]});
          activeDefinitions.add(key);try{return definition.input.tableColumn?expandColumn(definition,locals,depth,overrides):expand(definition.ast!,locals,depth,definition,overrides);}finally{activeDefinitions.delete(key);}
        }

        const locals:Map<string,RealAst> = (row.explicit||row.kind==='curve') && row.kind !== 'point' ? new Map([['x', 'x'],['y','y']])
          :new Map(row.kind==='function'?row.parameters.map(s=>[s,s] as const):[]);
        // An internal real wrapper validates/charges the complete pair without
        // admitting Point as a scalar runtime operator.
        let rawAst: RealAst;
        if(row.spatial==='polar-curve'){
          count(0);const [,radius,min,max]=row.ast as readonly ['Polar',CalculatorAst,CalculatorAst,CalculatorAst],param=new Map<string,RealAst>([['theta','theta']]),r=expand(radius,param,1),theta:RealAst=angle==='degrees'?['Multiply','theta',['Divide','Pi',180]]:'theta';
          const rename=(node:RealAst):RealAst=>node==='theta'?'t':Array.isArray(node)?[node[0],...(node as readonly RealAst[]).slice(1).map(rename)] as RealAst:node;
          rawAst=['WithArguments',rename(['Multiply',r,['Cos',theta]]),rename(['Multiply',r,['Sin',theta]]),expand(min,new Map(),1),expand(max,new Map(),1)];
        }else if(row.spatial==='parametric-curve'){
          count(0);const [,x,y,min,max]=row.ast as readonly ['Parametric',CalculatorAst,CalculatorAst,CalculatorAst,CalculatorAst];
          const param=new Map<string,RealAst>([['t','t']]);rawAst=['WithArguments',expand(x,param,1),expand(y,param,1),expand(min,new Map(),1),expand(max,new Map(),1)];
        }else if (row.kind === 'point') {
          count(0);
          const [, x, y] = row.ast as readonly ['Point', CalculatorAst, CalculatorAst];
          rawAst = ['WithArguments', expand(x, locals, 1), expand(y, locals, 1)];
        } else rawAst = row.input.tableColumn||row.regression?expandDefinition(row,locals,0,new Map()):expand(row.ast!, locals, 0);
        checkTime(deadline);
        return rawAst;
      }
      function resolveClosed(tree:RealAst,source:string,deadline:number,allowFailure:boolean):RealAst{
        checkTime(deadline);checkDocument();
        if(!Array.isArray(tree))return tree;
         if(tree[0]==='randomkeyed'||tree[0]==='distributionliteral')return tree as RealAst;
         if((['Integral','SumOver','ProductOver','Recursive','FitParameter','MeasurementValue','MeasurementError','ScopedWith'].includes(tree[0])
           &&hasLongAnalysisAst(tree)||isStatisticalOperator(tree[0]))&&symbolsIn(tree as RealAst).length===0){
          const value=runtime.evaluateValue(expression(source,tree as RealAst),{},remainingBudget(deadline),runtimeOptions);
          if(!value.ok){
            if(mode.collectAnalysis)return tree as RealAst;
            if(allowFailure)return ['AnalysisFault',value.diagnostic.message,value.diagnostic.reason??value.diagnostic.code];
            throw new CalculatorFailure(value.diagnostic);
          }
           if(typeof value.value==='number')return {num:Object.is(value.value,-0)?'-0':String(value.value)};
           if(value.value.kind==='measurement')return ['MeasurementLiteral',value.value.value,value.value.error];
           if(value.value.kind==='distribution')return ['distributionliteral',JSON.stringify(value.value)];
          return tree as RealAst;
        }
        if(tree[0]==='ScopedWith'&&hasLongAnalysisAst(tree[2])){
          const input=resolveClosed(tree[3],source,deadline,allowFailure);
          if(symbolsIn(input).length===0){
            let nodes=0;
            const body=substituteLocal(tree[2],tree[1] as string,input,()=>{
              checkTime(deadline);checkDocument();if(++nodes>limits.maxNodes)reject('node-budget','Перевищено бюджет локального аналізу.');
            });
            return ['WithArguments',input,resolveClosed(body,source,deadline,allowFailure)];
          }
        }
        if(tree[0]==='Which'){
          const parts=(tree as readonly RealAst[]).slice(1);
          return ['Which',...parts.map(t=>resolveClosed(t,source,deadline,true))];
        }
        return [tree[0],...(tree as readonly RealAst[]).slice(1).map(t=>resolveClosed(t,source,deadline,allowFailure))] as RealAst;
      }
      let curve: CalculatorResult<PreparedPlot> | undefined;
      const realizeContinuous=(row:WorkingRow,rawAst:RealAst,deadline:number)=>{
         const preparedExpression=expression(row.input.source,rawAst),domains:ContinuousDomain[]=[],before=shuffleDraws;
         unwrap(runtime.evaluateValue(preparedExpression,{},remainingBudget(deadline),{...runtimeOptions,collectIntervals:domains}));
        let last:import('../math/contract.ts').Diagnostic|undefined;
        for(const domain of domains.slice(0,3)){
          const {min,max}=domain,parameter=Number.isFinite(min)&&Number.isFinite(max)?min/2+max/2:Number.isFinite(min)?min+Math.max(1,Math.abs(min)*Number.EPSILON*2):Number.isFinite(max)?max-Math.max(1,Math.abs(max)*Number.EPSILON*2):0;
           const result=runtime.evaluateValue(preparedExpression,{},remainingBudget(deadline),{...runtimeOptions,continuous:{site:domain.site,value:parameter,symbolic:{num:String(parameter)}}});
          if(result.ok||shuffleDraws>before)return;last=result.diagnostic;
        }
        if(last)throw new CalculatorFailure(last);
      };
      // The finishing order evaluates dependencies before their users. Cycles
      // already have results, so only their dependents receive dependency-error.
      for (const id of order) {
        checkDocument();
        const row = byId.get(id)!;evaluatingRowId=row.boundOwner??id;
        analysisRow=analysisAccess?JSON.stringify([evaluatingRowId,row.boundPath??'']):undefined;
        if (row.result) continue;
        const failures = sorted(row.dependencies).filter(dependency => !row.input.tableColumn?.cellIds?.includes(dependency)&&!byId.get(dependency)!.result?.ok);
        if (failures.length&&!row.contextual) {
          row.result = { ok: false, diagnostic: { code: 'dependency-error', message: 'Результат недоступний через помилку залежності.',
            rowIds: failures, causes: failures.map(rowId => {
              const result = byId.get(rowId)!.result!;
              return { rowId, code: result.ok ? 'dependency-error' : result.diagnostic.code };
            }) } };
        } else if (!row.explicit&&row.kind==='curve') {
          if(mode.collectAnalysis&&row.ast&&(hasLongAnalysisAst(row.ast)||row.dependencies.size)){
            const outcome=rowWork(row,deadline=>{resolveClosed(expanded(row,deadline),row.input.source,deadline,true);});
            if(!outcome.ok){row.result=outcome;continue;}
          }
          if(realizeShuffle&&allowed.has(row.input.id)){
            const action=rowWork(row,deadline=>{
              const rawAst=expanded(row,deadline),before=shuffleDraws;let last:CalculatorDiagnostic|undefined;
              if(hasContinuousAst(rawAst)){realizeContinuous(row,rawAst,deadline);return;}
              let probes=shuffleProbes;
              if(row.spatial==='parametric-curve'||row.spatial==='polar-curve'){
                 const tuple=rawAst as readonly RealAst[],bounds=[tuple[3],tuple[4]].map(tree=>unwrap(runtime.evaluateValue(expression(row.input.source,tree),{},remainingBudget(deadline),runtimeOptions)));
                if(bounds.some(n=>typeof n!=='number'))reject('invalid-type','Межа параметра має бути числом.');
                const [a,b]=bounds as number[];probes=[.5,.25,.75].map(u=>({x:0,y:0,t:a*(1-u)+b*u}));
              }
              for(const probe of probes.slice(0,3)){
                 const preparedExpression=expression(row.input.source,rawAst),bindings={...probe,t:probe.t??probe.x??0};
                 const value=row.spatial==='implicit-curve'||row.spatial==='inequality'?runtime.evaluateCondition(preparedExpression,bindings,remainingBudget(deadline),runtimeOptions):runtime.evaluateValue(preparedExpression,bindings,remainingBudget(deadline),runtimeOptions);
                if(value.ok||shuffleDraws>before)return;
                last=value.diagnostic;
              }
              if(last)throw new CalculatorFailure(last);
            });
            if(!action.ok){row.result=action;continue;}
          }
          row.result={ok:true,value:{kind:'function',symbol:'y',parameters:['x']}};
        } else if (row.kind === 'function') {
          if(mode.collectAnalysis&&row.ast&&!row.recursive&&row.parameters.length===1&&(hasLongAnalysisAst(row.ast)||row.dependencies.size))
            rowWork(row,deadline=>{resolveClosed(expanded(row,deadline),row.input.source,deadline,true);});
          row.result = { ok: true, value: { kind: 'function', symbol: row.symbol!, parameters: row.parameters } };
        } else if (row.kind === 'point') {
          const point = rowWork(row, deadline => {
            const ast = expanded(row, deadline) as readonly ['WithArguments', RealAst, RealAst];
            const value=unwrap(runtime.evaluateValue(expression(row.input.source,['Point',ast[1],ast[2]]),{},remainingBudget(deadline),runtimeOptions));
            if(typeof value==='number'||value.kind!=='point'&&value.kind!=='list')reject('invalid-type','Потрібна точка або список точок.');return value;
          });
          if (!point.ok && point.diagnostic.code === 'document-budget') throw new CalculatorFailure(point.diagnostic);
          if (row.explicit) {
            curve = point.ok ? { ok: true, value: { ...row.input, ...point.value, dependencies: sorted(row.dependencies),limits } } : point;
            continue;
          }
          row.result = point;
        } else if (row.explicit) {
          curve = rowWork(row, deadline => {
            const expandedTree=expanded(row,deadline);
             const rawAst = validateRealAst(hasLongAnalysisAst(expandedTree)?resolveClosed(expandedTree,row.input.source,deadline,false):expandedTree, limits, deadline);
            if(hasContinuousAst(rawAst)){
              if(symbolsIn(rawAst).length)reject('invalid-type','Неперервний for потребує одного локального параметра без іншої вільної координати.');
               const domains:ContinuousDomain[]=[],collected=runtime.evaluateValue(expression(row.input.source,rawAst),{},remainingBudget(deadline),{...runtimeOptions,collectIntervals:domains});
              if(!collected.ok)throw new CalculatorFailure(collected.diagnostic);
              const sites=new Set(domains.map(d=>d.site));if(sites.size>1)reject('invalid-type','Площина підтримує один неперервний параметр у for; інші binders мають бути скінченними списками.');
              if(domains.length){
                 analyzeValueTypes(rawAst,node=>{if(symbolsIn(node).length)return;const result=runtime.evaluateCondition(expression(row.input.source,node),{},remainingBudget(deadline));return result.ok?result.value:undefined;},()=>{checkTime(deadline);checkDocument();});
                 return {...row.input,...expression(row.input.source,rawAst),kind:'generated-curve' as const,site:domains[0].site,domains,dependencies:sorted(row.dependencies),limits};
              }
              // An inactive/empty interval is never enumerated. Its active
              // scalar/point/list branch continues through the ordinary path.
              row.spatial=undefined;
            }
             const valueTypes=analyzeValueTypes(rawAst,node=>{if(symbolsIn(node).length)return;const result=runtime.evaluateCondition(expression(row.input.source,node),{},remainingBudget(deadline));return result.ok?result.value:undefined;},()=>{checkTime(deadline);checkDocument();});
            if(row.spatial==='parametric-curve'||row.spatial==='polar-curve'){
               const tuple=rawAst as readonly RealAst[];if([tuple[1],tuple[2],tuple[3],tuple[4]].some(node=>[...valueTypes(node)].some(t=>t!=='scalar')))reject('invalid-type','Координати й межі параметричної кривої мають бути scalar-числами.');const a=unwrap(runtime.evaluate(expression(row.input.source,tuple[3]),{},remainingBudget(deadline))),b=unwrap(runtime.evaluate(expression(row.input.source,tuple[4]),{},remainingBudget(deadline)));
              if(!(a<b)||!Number.isFinite(b-a))reject('domain-error','Параметр потребує скінченних min < max.');
               return {...row.input,...expression(row.input.source,rawAst,symbolsIn(rawAst)),kind:row.spatial,coordinates:[tuple[1],tuple[2]] as const,parameter:'t' as const,interval:[a,b] as const,dependencies:sorted(row.dependencies),limits};
            }
            if(row.spatial&&row.spatial!=='generated-curve'){
              if(row.spatial==='implicit-curve'&&(!Array.isArray(rawAst)||rawAst[0]!=='Equal'||rawAst.length!==3))reject('invalid-arity','Неявне рівняння потребує двох частин.');
               return {...row.input,...expression(row.input.source,row.spatial==='implicit-curve'?['Subtract',(rawAst as readonly RealAst[])[1],(rawAst as readonly RealAst[])[2]] as RealAst:rawAst,symbolsIn(rawAst)),kind:row.spatial,dependencies:sorted(row.dependencies),limits};
            }
            const types=[...valueTypes(rawAst)];let isFamily=types.some(t=>t==='list-scalar'||t==='empty-list');
            // A scalar consumer can also change which list element it reads.
            // Keep constant literal indexing on the existing explicit/Fit path.
            const collectionNodes=[rawAst];while(!isFamily&&collectionNodes.length){checkTime(deadline);const node=collectionNodes.pop()!;if(!Array.isArray(node))continue;
              if(node[0]==='At'&&(symbolsIn(node[2]).includes('x')||symbolsIn(node[1]).includes('x')&&(!Array.isArray(node[1])||!['List','KeyedList'].includes(node[1][0]))))isFamily=true;
              collectionNodes.push(...(node as readonly RealAst[]).slice(node[0]==='KeyedList'||node[0]==='KeyedShuffle'?2:1));
            }
             if(isFamily&&types.every(t=>t==='scalar'||t==='list-scalar'||t==='empty-list')&&(preparing==='curve'||definitionEqual(row.input.source)>=0||symbolsIn(rawAst).some(s=>s==='x'||s==='y')))return {...row.input,...expression(row.input.source,rawAst,symbolsIn(rawAst)),kind:'curve-family' as const,dependencies:sorted(row.dependencies),limits};
            if(types.some(t=>t!=='scalar')&&(preparing==='curve'||definitionEqual(row.input.source)>=0||symbolsIn(rawAst).some(s=>s==='x'||s==='y')))reject('invalid-type','Потрібна scalar-крива; для параметричної пари використайте локальний t.');
            if(!symbolsIn(rawAst).some(s=>s==='x'||s==='y')){
              const typed=runtime.evaluateValue(expression(row.input.source,rawAst),{},remainingBudget(deadline),runtimeOptions);
              if(typed.ok&&typeof typed.value!=='number'&&typed.value.kind==='list'&&typed.value.elementType!=='point'&&typed.value.elementType!=='empty')reject('invalid-type','Числовий список є даними; для побудови використайте його у формулі y або в парі координат.');
              if(typed.ok&&typeof typed.value!=='number'&&typed.value.kind==='color')reject('invalid-type','Колір є даними, а не геометрією.');
              if(typed.ok&&typeof typed.value!=='number'&&(typed.value.kind==='point'||typed.value.kind==='polygon'||typed.value.kind==='list'))return {...row.input,...typed.value,dependencies:sorted(row.dependencies),limits};
              if(!typed.ok&&typed.diagnostic.code==='invalid-type')throw new CalculatorFailure(typed.diagnostic);
            }
             return { ...row.input,...expression(row.input.source,rawAst,symbolsIn(rawAst)), kind: 'explicit-curve' as const, parameter: 'x' as const,
               dependencies: sorted(row.dependencies),
              definitions: rows.slice(1).map(item => item.input), limits };
          });
          if (!curve.ok && curve.diagnostic.code === 'document-budget') throw new CalculatorFailure(curve.diagnostic);
          // A prepared curve is not a scalar value in the document API.
          continue;
        } else {
          const value=rowWork<CalculatorValue>(row,deadline=>{
            const rawAst=expanded(row,deadline),key=JSON.stringify([row.input.source,rawAst,limits.maxOperations,limits.maxAbsExponent,limits.maxRationalBits,limits.maxRationalSteps]),known=numericCache.get(row.input.id);
            const wrap=(value:GeometryValue):CalculatorValue=>typeof value==='number'?{kind:'scalar',value}:value;
             if(!stochasticTarget&&known?.key===key)return wrap(known.value);
            if(hasContinuousAst(rawAst)){if(realizeShuffle&&allowed.has(row.input.id))realizeContinuous(row,rawAst,deadline);row.kind='curve';row.spatial='generated-curve';return {kind:'function',symbol:row.symbol??'for',parameters:[]};}
            const value=unwrap(runtime.evaluateValue(expression(row.input.source,rawAst),{},remainingBudget(deadline),runtimeOptions));
             if(!row.boundOwner&&!stochasticTarget)numericCache.set(row.input.id,{key,value});return wrap(value);
          });
          if(!value.ok&&value.diagnostic.code==='document-budget')throw new CalculatorFailure(value.diagnostic);
          row.result=value;
        }
        if(row.input.tableCell&&row.result?.ok&&row.result.value.kind!=='scalar')row.result={ok:false,diagnostic:{code:'invalid-type',message:'Комірка таблиці має містити число.'}};
      }
      if (preparing && !curve) {
        const result = rows[0].result!;
        if (result.ok) reject('invalid-input', 'Криву не підготовлено.');
        curve = result;
      }
      const sliderResults=new Map<string,CalculatorResult<ResolvedSliderBounds>>();
      for(const [owner,virtual] of boundRows){
        const evaluated=attempt(()=>{
          const anchor=byId.get(owner)!;
          if(!scalarLiteral(anchor.input.source))reject('invalid-type','Слайдер потребує числового визначення змінної.');
          const numbers=virtual.map(row=>{
            if(!row.result!.ok)throw new CalculatorFailure(row.result!.diagnostic);
            if(row.result!.value.kind!=='scalar')reject('invalid-type','Межа або крок має бути scalar-числом.');
            return row.result!.value.value;
          });
          try{return copyResolvedSliderBounds({min:numbers[0],max:numbers[1],step:numbers[2]});}
          catch{reject('domain-error','Слайдер потребує скінченних min < max і додатного step у межах діапазону.');}
        });
        sliderResults.set(owner,evaluated);
      }
      const presentationResults=new Map<string,PresentationResults>(),presentationDependencies=new Map<string,Partial<Record<PresentationField,readonly string[]>>>(),presentationShuffle=new Set<string>();
      for(const [owner,fields] of presentationRows){
        const output:Partial<Record<PresentationField,CalculatorResult<PresentationValue>>>={},deps:Partial<Record<PresentationField,readonly string[]>>={};
        for(const [field,binding] of fields){
          checkDocument();const pending=binding.rows.flatMap(row=>[...row.dependencies]),seen=new Set<string>();
          while(pending.length){checkDocument();const id=pending.pop()!;if(seen.has(id))continue;seen.add(id);pending.push(...byId.get(id)!.dependencies);}
          deps[field]=sorted([...seen].filter(id=>!byId.get(id)!.boundOwner));
          for(const row of binding.rows){const trees:unknown[]=[row.ast];while(trees.length){checkDocument();const tree=trees.pop();if(!Array.isArray(tree))continue;if(tree[0]==='Shuffle')presentationShuffle.add(owner);trees.push(...tree.slice(1));}}
          output[field]=binding.error?{ok:false,diagnostic:binding.error}:attempt(()=>{
            const values=binding.rows.map(row=>{if(!row.result!.ok)throw new CalculatorFailure(row.result!.diagnostic);return row.result!.value;});
            if(PRESENTATION_FIELDS[field]!=='template')return presentationValue(field,values[0]);
            return presentationLabel(binding.parts,values,checkDocument);
          });
        }
        presentationResults.set(owner,output);presentationDependencies.set(owner,deps);
      }
        const randomProposal=[...randomized].flatMap(([rowId,fresh])=>{
          const owner=byId.get(rowId)!;
          if(!owner.result?.ok)return [];
          const replaced=new Set(fresh.map(s=>s.site)),old=(owner.input.randomSamples??[]).filter(s=>{
            if(replaced.has(s.site))return false;
            let at:CalculatorAst=owner.ast!;
            for(const i of s.site.split('/').slice(1)){
              checkDocument();if(!Array.isArray(at)||Number(i)>=at.length)return false;
              at=at[Number(i)] as CalculatorAst;
            }
            return Array.isArray(at)&&(at[0]==='random'||at[0]==='samplerandom')&&s.recipe===JSON.stringify(at);
          });
          let samples:RandomSamples;
          try{samples=copyRandomSamples([...old,...fresh].sort((a,b)=>a.site.localeCompare(b.site)));}
          catch{reject('operation-budget','Збережені випадкові вибірки перевищують бюджет.');}
          return [{rowId,samples}];
        });
        return freeze({ curve, document: { ...(realizeShuffle?{shuffleProposal:[...realized].map(([rowId,orders])=>({rowId,orders}))}:{}),...(realizeRandom?{randomProposal}:{}), rows: rows.filter(row => !row.explicit&&!row.boundOwner).map(row => ({ ...row.input, kind: row.kind, symbol: row.symbol,
         parameters: row.parameters, dependencies: sorted(row.dependencies), ast: row.ast, result: row.result!,...(row.recursive?{recursive:true as const}:{}),...(presentationResults.has(row.input.id)?{presentationResult:presentationResults.get(row.input.id),presentationDependencies:presentationDependencies.get(row.input.id),...(presentationShuffle.has(row.input.id)?{presentationHasShuffle:true as const}:{})}:{}),...(sliderResults.has(row.input.id)?{sliderResult:sliderResults.get(row.input.id),sliderDependencies:sliderDependencies.get(row.input.id)}:{}) })),
      symbols: [...definitions.values()].sort((a, b) => a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0)
        .map(definition => ({ symbol: definition.symbol, kind: definition.kind, rowIds: sorted(definition.rows.map(row => row.input.id)) })) } });
    });
  }

  /** Shared table row domains are derived from list-valued headers. Repeat the
   * existing resolver until those finite extents stabilize; every pass shares
   * the document deadline and realized shuffle choices. No partial pass is
   * published, cached failures cannot escape, and nonconvergence is explicit. */
   function resolve(input:readonly CalculatorRow[],budget:DocumentBudget,preparing?:'curve'|'plot',includeBounds=true,realizeShuffle?:string,shuffleProbes?:readonly import('../math/runtime.ts').NumericBindings[],realizeRandom?:string):ReturnType<typeof resolveOnce>{
     const start=performance.now(),extents=new Map<string,number>(),realized=new Map<string,ShuffleOrder[]>(),randomized=new Map<string,RandomSamples>();let currentBudget=budget;
    for(let pass=0;pass<=TABLE_LIMITS.maxColumns;pass++){
       const result=resolveOnce(input,currentBudget,preparing,includeBounds,realizeShuffle,shuffleProbes,extents,realized,realizeRandom,randomized);if(!result.ok)return result;
      let changed=false;for(const row of result.value.document.rows){
        const col=row.tableColumn;if(!col||!row.result.ok||row.result.value.kind!=='list')continue;
        const length=row.result.value.slots?.length??row.result.value.values.length;
        if(length>Math.max(extents.get(col.tableId)??0,col.rowIds.length)){extents.set(col.tableId,length);changed=true;}
      }
      if(!changed)return result;
      // resolveOnce has now validated every descriptor in the caller's budget.
      const copied=Object.fromEntries(Object.entries(Object.getOwnPropertyDescriptors(budget)).map(([key,d])=>[key,d.value])) as DocumentBudget;
      const remaining=Math.floor((copied.maxDocumentTimeMs??DOCUMENT_LIMITS.maxDocumentTimeMs)-(performance.now()-start));
      if(remaining<1)return {ok:false,diagnostic:{code:'document-budget',message:'Перевищено час визначення кількості рядків таблиці.'}};
      currentBudget={...copied,maxDocumentTimeMs:remaining};
    }
    return {ok:false,diagnostic:{code:'operation-budget',message:'Кількість рядків таблиці не стабілізувалася.',reason:'table-extent-cycle'}};
  }

   function evaluate(input: readonly CalculatorRow[], budget: DocumentBudget = {},realizeShuffle?:string,shuffleProbes?:readonly import('../math/runtime.ts').NumericBindings[],realizeRandom?:string): CalculatorResult<CalculatorDocument> {
    // A single live document worth of successful scalar values; a resized plane
    // only changes expanded AST keys of viewport-dependent expressions.
    if(Array.isArray(input)){const ids=new Set(input.map(r=>r?.id));for(const id of numericCache.keys())if(!ids.has(id))numericCache.delete(id);}
     const result = resolve(input, budget,undefined,true,realizeShuffle,shuffleProbes,realizeRandom);
    return result.ok ? { ok: true, value: result.value.document } : result;
  }

  function prepare(input: CalculatorRow, definitions: readonly CalculatorRow[], budget: DocumentBudget, mode: 'curve' | 'plot'): CalculatorResult<PreparedPlot> {
    return attempt(() => {
      if (!Array.isArray(definitions)) reject('invalid-input', 'Потрібний набір визначень.');
      if (definitions.length >= DOCUMENT_LIMITS.maxRows+2*TABLE_LIMITS.maxCells) reject('document-budget', 'Перевищено кількість рядків разом із кривою.');
      const rows = [input];
      for (let i = 0; i < definitions.length; i++) {
        const item = Object.getOwnPropertyDescriptor(definitions, String(i));
        if (!item || !('value' in item)) reject('invalid-input', 'Рядки визначень не можуть містити accessors або пропуски.');
        rows.push(item.value as CalculatorRow);
      }
      const result = resolve(rows, budget, mode);
      if (!result.ok) throw new CalculatorFailure(result.diagnostic);
      const curve = result.value.curve!;
      if (!curve.ok) throw new CalculatorFailure(curve.diagnostic);
      return curve.value;
    });
  }

  function prepareDocumentPlot(input:CalculatorRow,definitions:readonly CalculatorRow[],budget:DocumentBudget,mode:'curve'|'plot'):CalculatorResult<PreparedPlot>{
    const checked = attempt(() => {
      if (!Array.isArray(definitions)) reject('invalid-input', 'Потрібний набір визначень.');
      if (definitions.length > DOCUMENT_LIMITS.maxRows+2*TABLE_LIMITS.maxCells) reject('document-budget', 'Перевищено кількість рядків.');
      const read = (value: unknown): CalculatorRow => {
        if (!value || typeof value !== 'object' || Array.isArray(value)) reject('invalid-input', 'Некоректний рядок.');
        const id = Object.getOwnPropertyDescriptor(value, 'id'), source = Object.getOwnPropertyDescriptor(value, 'source');
        if (!id || !source || !('value' in id) || !('value' in source)
          || typeof id.value !== 'string' || !id.value || id.value.length > 128 || typeof source.value !== 'string')
          reject('invalid-input', 'Рядок потребує власних id і source без accessors.');
        const meta=(key:string)=>{const d=Object.getOwnPropertyDescriptor(value,key);if(d&&!('value'in d))reject('invalid-input','Accessors у метаданих таблиці не підтримуються.');return d?.value;};
        const cellInput=meta('tableCell'),columnInput=meta('tableColumn'),tableCell=cellInput===undefined?undefined:copyTableCell(cellInput),tableColumn=columnInput===undefined?undefined:copyTableColumn(columnInput);
         const legacy=Object.getOwnPropertyDescriptor(value,'legacySyntax');if(legacy&&(!('value' in legacy)||legacy.value!==true))reject('invalid-input','Некоректний синтаксичний профіль.');
         const pre=Object.getOwnPropertyDescriptor(value,'preStatistics');if(pre&&(!('value'in pre)||pre.value!==true))reject('invalid-input','Некоректний статистичний профіль.');
      const bounds=Object.getOwnPropertyDescriptor(value,'parameterBounds');if(bounds&&!('value' in bounds))reject('invalid-input','Accessors у межах параметра не підтримуються.');
      const parameterBounds=bounds?copyParameterBounds(bounds.value):undefined;
      const connect=Object.getOwnPropertyDescriptor(value,'connectPoints');if(connect&&(!('value' in connect)||connect.value!==true))reject('invalid-input','Некоректне з’єднання точок.');
       const shuffle=Object.getOwnPropertyDescriptor(value,'shuffleOrders');if(shuffle&&!('value' in shuffle))reject('invalid-input','Accessors у shuffle не підтримуються.');const shuffleOrders=shuffle?copyShuffleOrders(shuffle.value):undefined;
       const random=Object.getOwnPropertyDescriptor(value,'randomSamples');if(random&&!('value' in random))reject('invalid-input','Accessors у random не підтримуються.');const randomSamples=random?copyRandomSamples(random.value):undefined;
      const slider=Object.getOwnPropertyDescriptor(value,'sliderBounds');if(slider&&!('value' in slider))reject('invalid-input','Accessors у межах слайдера не підтримуються.');
      const sliderBounds=slider?copySliderBounds(slider.value):undefined;
      const presentationInput=Object.getOwnPropertyDescriptor(value,'presentation');if(presentationInput&&!('value'in presentationInput))reject('invalid-input','Getters у формулах вигляду не підтримуються.');const presentation=presentationInput?copyPresentationSources(presentationInput.value):undefined;
        return { id: id.value, source: source.value,...(tableCell?{tableCell}:{}),...(tableColumn?{tableColumn}:{}),...(legacy?{legacySyntax:true as const}:{}),...(pre?{preStatistics:true as const}:{}),...(parameterBounds?{parameterBounds}:{}),...(sliderBounds?{sliderBounds}:{}),...(presentation?{presentation}:{}),...(shuffleOrders?{shuffleOrders}:{}),...(randomSamples?{randomSamples}:{}),...(connect?{connectPoints:true as const}:{}) };
      };
      const row = read(input), rows: CalculatorRow[] = [];
      for (let i = 0; i < definitions.length; i++) {
        const element = Object.getOwnPropertyDescriptor(definitions, String(i));
        if (!element || !('value' in element)) reject('invalid-input', 'Рядки не можуть містити accessors або пропуски.');
        rows.push(read(element.value));
      }
      return { row, rows };
    });
    if (!checked.ok) return checked;
    input = checked.value.row; definitions = checked.value.rows;
    const own = definitions.find(row => row.id === input.id && row.source === input.source);
    if(own){
      input=own;
      const evaluated=resolve(definitions,budget,undefined,false);
      if(!evaluated.ok)return evaluated;
      const row=evaluated.value.document.rows.find(row=>row.id===input.id);
      if(row&&!row.result.ok)return row.result;
       if(row?.result.ok&&row.result.value.kind==='point')return {ok:true,value:{...input,...row.result.value,dependencies:row.dependencies}};
       if(row?.result.ok&&row.result.value.kind==='complex')return {ok:true,value:{...input,kind:'point',coordinates:[row.result.value.re,row.result.value.im],dependencies:row.dependencies}};
      if(row?.result.ok&&(row.result.value.kind==='polygon'||row.result.value.kind==='list'&&(row.result.value.elementType==='point'||row.result.value.elementType==='empty')))return {ok:true,value:{...input,...row.result.value,dependencies:row.dependencies,limits:resolveLimits(Object.fromEntries(Object.entries(budget).filter(([k])=>Object.hasOwn(resolveLimits(),k))))}};
      if(row?.kind==='curve'&&row.symbol){
        let sequence=0;while(definitions.some(r=>r.id==='@plot#'+sequence))sequence++;
        const prepared=prepare({id:'@plot#'+sequence,source:row.symbol},definitions,budget,mode);return prepared.ok?{ok:true,value:{...prepared.value,id:input.id,source:input.source}}:prepared;
      }
       if(row?.kind==='function'){
         if(row.recursive)return {ok:false,diagnostic:{code:'invalid-type',message:'Рекурсивна функція потребує конкретного цілого аргументу.'}};
        if(row.parameters.length!==1)return {ok:false,diagnostic:{code:'invalid-arity',message:'Площина будує функцію лише одного аргументу.'}};
        let sequence=0;while(definitions.some(r=>r.id==='@plot#'+sequence))sequence++;
        const prepared=prepare({id:'@plot#'+sequence,source:row.symbol+'(x)'},definitions,budget,mode);
        return prepared.ok?{ok:true,value:{...prepared.value,id:input.id,source:input.source}}:prepared;
      }
    }
    return prepare(input,own?definitions.filter(row=>row.id!==input.id):definitions,budget,mode);
  }

  function preparePlot(input: CalculatorRow, definitions: readonly CalculatorRow[] = [], budget: DocumentBudget = {}): CalculatorResult<PreparedPlot> {
    return prepareDocumentPlot(input,definitions,budget,'plot');
  }

  function prepareExplicitCurve(input: CalculatorRow, definitions: readonly CalculatorRow[] = [], budget: DocumentBudget = {}): CalculatorResult<PreparedExplicitCurve> {
    const result = prepareDocumentPlot(input,definitions,budget,'curve');
    if (!result.ok) return result;
    return result.value.kind === 'explicit-curve' ? { ok: true, value: result.value }
      : { ok: false, diagnostic: { code: 'invalid-type', message: 'Потрібна явна крива.' } };
  }

  function evaluateExplicitCurve(curve: PreparedExplicitCurve, x: number, budget: Partial<Limits> = {}): Result<number> {
    const result = guarded(() => {
      if (!curve || curve.kind !== 'explicit-curve' || curve.parameter !== 'x'
        || typeof curve.id !== 'string' || !curve.id || curve.id.length > 128) {
        throw new MathFailure('invalid-input', 'Потрібна підготовлена явна крива.');
      }
      // A clone is revalidated by the real runtime. Overrides cannot raise
      // the limits captured at preparation, even after a Worker transfer.
      const captured = resolveLimits(curve.limits);
      const requested = resolveLimits(budget);
      const limits = { ...captured };
      for (const key of Object.keys(limits) as (keyof Limits)[]) limits[key] = Math.min(captured[key], requested[key]);
      return runtime.evaluate(curve, { x }, limits);
    });
    return result.ok ? result.value : result;
  }
  return Object.freeze({ evaluate, preparePlot, prepareExplicitCurve, evaluateExplicitCurve, setMode, setViewportDimensions(value:ViewportDimensions|undefined){dimensions=value?copyViewportDimensions(value):undefined;} });
}
