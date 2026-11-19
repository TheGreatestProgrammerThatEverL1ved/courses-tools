import type {CalculatorRow,CalculatorDiagnostic,CalculatorResult} from '../../calculator/dependencies.ts';
import type {PlotViewport,SamplingBudget} from '../../plot/sampling/contract.ts';
import type {CurveFeature} from './features.ts';
import type {ExtremumFeature} from './extrema.ts';
import type {FeatureBranches} from './feature-binding.ts';
export interface CurveInspection {readonly secondInterval?:readonly [number,number];readonly spatial?:readonly [number,number];readonly branches?:FeatureBranches;readonly cursor?:readonly [number,number];readonly parameter?:true;readonly interval?:readonly [number,number];readonly sourceId:string;readonly otherId?:string;readonly mode:'trace'|'roots'|'intersections'|'extrema';readonly viewport:PlotViewport;readonly x?:number;readonly budget?:SamplingBudget}
export interface InspectedPoint {readonly otherParameter?:number;readonly otherBracket?:readonly [number,number];readonly traceOrdinal?:number;readonly traceCount?:number;readonly branches?:FeatureBranches;readonly parameter?:number;readonly kind:'trace'|'root'|'intersection'|'minimum'|'maximum';readonly coordinates:readonly [number,number];readonly residual?:number;readonly bracket?:readonly [number,number];readonly errorY?:number}
export interface InspectionResult {readonly secondParameterDomain?:readonly [number,number];readonly spatialDomain?:readonly [number,number];readonly family?:true;readonly parameterDomain?:readonly [number,number];readonly query:CurveInspection;readonly status:'complete'|'partial';readonly points:readonly InspectedPoint[];readonly diagnostics:readonly CalculatorDiagnostic[]}
export type InspectionOutcome=CalculatorResult<InspectionResult>;
export type FeaturePoint=CurveFeature|ExtremumFeature;
export interface ResolvedFeatureRows {readonly rows:readonly CalculatorRow[];readonly failures:ReadonlyMap<string,CalculatorDiagnostic>}
