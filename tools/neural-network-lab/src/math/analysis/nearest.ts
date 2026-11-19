import type {PreparedParametricCurve} from '../../calculator/dependencies.ts';
import type {FeatureCurve} from './curve.ts';
import {parametricEvaluators} from './parametric.ts';
import {displayViewport,displayPoint,coordinateSettings} from '../../plot/coordinates/transform.ts';
import type {PlotViewport,Point,SamplingRange,RawCurveEnclosure} from '../../plot/sampling/contract.ts';
const unknown:SamplingRange=[-Infinity,Infinity];
const widen=(lo:number,hi:number):SamplingRange=>{const error=Math.max(Number.MIN_VALUE,Math.abs(lo)*Number.EPSILON*16,Math.abs(hi)*Number.EPSILON*16);return [lo-error,hi+error];};
const product=(a:SamplingRange,b:SamplingRange):SamplingRange=>{const values=[a[0]*b[0],a[0]*b[1],a[1]*b[0],a[1]*b[1]];return values.every(Number.isFinite)?widen(Math.min(...values),Math.max(...values)):unknown;};
export function cursorDistance(prepared:PreparedParametricCurve,cursor:Point,viewport:PlotViewport,check:()=>void):FeatureCurve{
 const pair=parametricEvaluators(prepared,check),view=displayViewport(viewport),target=displayPoint(cursor,viewport),settings=coordinateSettings(viewport),extent=Math.max(viewport.width,viewport.height),scale=[viewport.width/(view.xMax-view.xMin)/extent,viewport.height/(view.yMax-view.yMin)/extent];
 const axis=(a:number,b:number,i:0|1):RawCurveEnclosure=>{const measured=pair.coordinates[i].curve.enclose(a,b),raw:RawCurveEnclosure={...measured,domain:measured.domain==='outside'?'uncertain':measured.domain};if(settings[i===0?'x':'y'].scale!=='log')return raw;
  if(raw.range[1]<=0)return {...raw,domain:'invalid'};if(raw.range[0]<=0)return {domain:'uncertain',range:unknown,slope:unknown};return {...raw,range:widen(Math.log10(raw.range[0]),Math.log10(raw.range[1])),slope:product(raw.slope,[1/(Math.LN10*raw.range[1]),1/(Math.LN10*raw.range[0])])};};
 return {kind:'numerical-feature-curve',source:prepared.source,limits:prepared.limits,curve:{evaluate(t,ms){const point=pair.evaluate(t,ms);if(!point.ok)return point;const shown=displayPoint(point.value,viewport),value=shown.reduce((sum,n,i)=>sum+((n-target[i])*scale[i])**2,0);return Number.isFinite(value)?{ok:true,value}:{ok:false,diagnostic:{code:'domain-error',message:'Точка поза видимою областю логарифмічної шкали.'}};},enclose(a,b){check();let lo=0,hi=0,slopeLo=0,slopeHi=0;
  for(const i of [0,1] as const){const bounds=axis(a,b,i);if(bounds.domain!=='valid')return {domain:bounds.domain,range:unknown,slope:unknown};const delta=widen((bounds.range[0]-target[i])*scale[i],(bounds.range[1]-target[i])*scale[i]),squared:SamplingRange=[delta[0]<=0&&delta[1]>=0?0:Math.min(delta[0]**2,delta[1]**2),Math.max(delta[0]**2,delta[1]**2)],derivative=product(delta,product(bounds.slope,[2*scale[i],2*scale[i]]));lo+=squared[0];hi+=squared[1];slopeLo+=derivative[0];slopeHi+=derivative[1];}
  return {domain:Number.isFinite(hi)&&Number.isFinite(lo)?'valid':'uncertain',range:widen(lo,hi),slope:widen(slopeLo,slopeHi)};
 }}};
}
