import {isViewport,samplingLimits} from '../plot/sampling/contract.ts';
import type {CurveInspection,InspectionOutcome,InspectedPoint} from '../math/analysis/inspection.ts';
import {isCalculatorDiagnostic} from './protocol.ts';
import {copyFeatureBranches,sameFeatureBranches,copyFeatureInterval} from '../math/analysis/feature-binding.ts';
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const keys=(v:Record<string,unknown>,required:string[],optional:string[]=[])=>required.every(k=>Object.hasOwn(v,k))&&Object.keys(v).every(k=>required.includes(k)||optional.includes(k));
const token=(v:unknown)=>typeof v==='string'&&v.trim().length>0&&v.length<=128;
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
const pair=(v:unknown):v is [number,number]=>Array.isArray(v)&&v.length===2&&v.every(finite);
export function isCurveInspection(v:unknown):v is CurveInspection {
 if(!record(v)||!keys(v,['sourceId','mode','viewport'],['otherId','x','budget','parameter','interval','cursor','branches','spatial','secondInterval'])||!token(v.sourceId)||!['trace','roots','intersections','extrema'].includes(v.mode as string)||!isViewport(v.viewport))return false;
 if(Object.hasOwn(v,'branches')){try{copyFeatureBranches(v.branches,v.mode==='intersections'?2:1);}catch{return false;}}
 if(Object.hasOwn(v,'spatial')){try{copyFeatureInterval(v.spatial);}catch{return false;}if(v.parameter)return false;}
 if(Object.hasOwn(v,'secondInterval')){try{copyFeatureInterval(v.secondInterval);}catch{return false;}if(v.mode!=='intersections'||!v.parameter)return false;}
 if(v.cursor!==undefined&&(v.mode!=='trace'||!pair(v.cursor)||v.cursor[0]!==v.x))return false;
 if(v.parameter!==undefined&&v.parameter!==true||v.interval!==undefined&&(!v.parameter||v.mode==='trace'||!pair(v.interval)||v.interval[0]>=v.interval[1]||!Number.isFinite(v.interval[1]-v.interval[0])))return false;
 if(v.mode==='trace'?!finite(v.x):v.x!==undefined)return false;
 if(v.mode==='intersections'?!token(v.otherId)||v.otherId===v.sourceId:v.otherId!==undefined)return false;
 try{samplingLimits(v.budget as never);}catch{return false;}return true;
}
function point(v:unknown,query:CurveInspection,parameterDomain?:readonly [number,number],family?:boolean,spatial?:boolean,secondDomain?:readonly [number,number]):v is InspectedPoint{
 if(!record(v)||!pair(v.coordinates)||!['trace','root','intersection','minimum','maximum'].includes(v.kind as string))return false;
 const trace=v.kind==='trace',root=v.kind==='root'||v.kind==='intersection';
 if(!keys(v,trace?['kind','coordinates']:root?['kind','coordinates','bracket','residual']:['kind','coordinates','bracket','errorY'],['parameter','branches','traceOrdinal','traceCount','otherParameter','otherBracket']))return false;
 if(secondDomain){if(v.kind!=='intersection'||!parameterDomain||!finite(v.otherParameter)||v.otherParameter<secondDomain[0]||v.otherParameter>secondDomain[1]||!pair(v.otherBracket)||v.otherBracket[0]>v.otherParameter||v.otherBracket[1]<v.otherParameter||v.otherBracket[0]<secondDomain[0]||v.otherBracket[1]>secondDomain[1])return false;}else if(v.otherParameter!==undefined||v.otherBracket!==undefined)return false;
 if(spatial&&trace){if(!Number.isSafeInteger(v.traceOrdinal)||!Number.isSafeInteger(v.traceCount)||(v.traceCount as number)<1||(v.traceCount as number)>64||(v.traceOrdinal as number)<0||(v.traceOrdinal as number)>=(v.traceCount as number))return false;}else if(v.traceOrdinal!==undefined||v.traceCount!==undefined)return false;
 if(family){try{copyFeatureBranches(v.branches,query.mode==='intersections'?2:1);}catch{return false;}if(query.branches&&!sameFeatureBranches(query.branches,v.branches as InspectedPoint['branches']))return false;}else if(v.branches!==undefined)return false;
 if(parameterDomain?(!finite(v.parameter)||v.parameter<parameterDomain[0]||v.parameter>parameterDomain[1]):v.parameter!==undefined)return false;
 if(query.mode==='trace'?v.kind!=='trace'||(parameterDomain?!query.cursor&&v.parameter!==query.x:v.coordinates[0]!==query.x):query.mode==='roots'?v.kind!=='root'||v.coordinates[1]!==0:query.mode==='intersections'?v.kind!=='intersection':v.kind!=='minimum'&&v.kind!=='maximum')return false;
 const coordinate=finite(v.parameter)?v.parameter:v.coordinates[0];
 if(!trace&&(!pair(v.bracket)||v.bracket[0]>coordinate||v.bracket[1]<coordinate||v.bracket[0]<(parameterDomain?.[0]??query.viewport.xMin)||v.bracket[1]>(parameterDomain?.[1]??query.viewport.xMax)))return false;
 return trace||root?trace||finite(v.residual)&&v.residual>=0&&v.residual<=1e-8:finite(v.errorY)&&v.errorY>=0&&v.errorY<=1e-8;
}
export function isInspectionOutcome(v:unknown):v is InspectionOutcome{
 if(!record(v))return false;if(v.ok===false)return keys(v,['ok','diagnostic'])&&isCalculatorDiagnostic(v.diagnostic);
 if(v.ok!==true||!keys(v,['ok','value'])||!record(v.value)||!keys(v.value,['query','status','points','diagnostics'],['parameterDomain','family','spatialDomain','secondParameterDomain'])||!isCurveInspection(v.value.query)||!['complete','partial'].includes(v.value.status as string)||!Array.isArray(v.value.points)||v.value.points.length>64||!Array.isArray(v.value.diagnostics)||v.value.diagnostics.length>8||!v.value.diagnostics.every(isCalculatorDiagnostic))return false;
 if(v.value.family!==undefined&&v.value.family!==true||v.value.query.branches&&!v.value.family)return false;
 const query=v.value.query,domain=v.value.parameterDomain,family=!!v.value.family,spatial=v.value.spatialDomain,secondDomain=v.value.secondParameterDomain;if(secondDomain!==undefined){try{copyFeatureInterval(secondDomain);}catch{return false;}if(!domain||query.mode!=='intersections')return false;}if(query.secondInterval&&!secondDomain)return false;if(spatial!==undefined){try{copyFeatureInterval(spatial);}catch{return false;}if(domain||query.parameter)return false;}if(query.spatial&&!spatial)return false;if(domain!==undefined&&(!pair(domain)||domain[0]>=domain[1]||!Number.isFinite(domain[1]-domain[0]))||query.parameter&&!domain)return false;
 if(!v.value.points.every(p=>point(p,query,domain as [number,number]|undefined,family,!!spatial,secondDomain as [number,number]|undefined))||query.mode==='trace'&&(v.value.family||spatial?!!query.cursor&&v.value.points.length>1:query.cursor&&domain?v.value.points.length>1:v.value.status!=='complete'||v.value.points.length!==1))return false;
 return v.value.points.every((p,i,a)=>!i||a[i-1].coordinates[0]<=p.coordinates[0]);
}
export function inspectionMatches(outcome:InspectionOutcome|undefined,query:CurveInspection|undefined):boolean{return query?!!outcome&&(!outcome.ok||JSON.stringify(outcome.value.query)===JSON.stringify(query)):outcome===undefined;}
