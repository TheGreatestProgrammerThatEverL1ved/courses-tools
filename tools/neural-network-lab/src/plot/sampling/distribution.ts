import {distributionCdf,distributionInterval,distributionPdf,distributionQuantile,isDistribution} from '../../math/analysis/distributions/index.ts';
import type {Distribution} from '../../math/analysis/distributions/index.ts';
import {createRealRuntime} from '../../math/runtime.ts';
import type {Limits,RealAst,Result} from '../../math/contract.ts';
import type {PlotViewport,Point,SampledCurve,SamplingRange} from './contract.ts';
import type {SamplingMeter} from './explicit.ts';
import {MathFailure} from '../../math/contract.ts';

type Discrete=Extract<Distribution,{name:'binomialdist'|'poissondist'|'geodist'|'discretedist'}>;
export const isDiscrete=(d:Distribution):d is Discrete=>d.name==='binomialdist'||d.name==='poissondist'||d.name==='geodist'||d.name==='discretedist';
export function closedDistribution(node:RealAst,limits:Limits):Distribution|undefined{
  const r=createRealRuntime().evaluateValue({source:'',rawAst:node,symbols:[]},{},limits);
  return r.ok&&typeof r.value!=='number'&&r.value.kind==='distribution'?r.value:undefined;
}
export function literalDistribution(node:RealAst):Distribution|undefined{
  if(!Array.isArray(node)||node[0]!=='distributionliteral')return;
  try{const d:unknown=JSON.parse(node[1] as string);return isDistribution(d)?d:undefined;}catch{return;}
}
function integerSupport(d:Exclude<Discrete,{name:'discretedist'}>):readonly [number,number]{
  if(d.name==='geodist')return d.probability===0?[Infinity,-Infinity]:[1,d.probability===1?1:Infinity];
  if(d.name==='poissondist')return [0,Infinity];
  return [d.probability===1?d.trials:0,d.probability===0?0:d.trials];
}
function lowerBound(d:Extract<Discrete,{name:'discretedist'}>,x:number):number{
  let l=0,h=d.atoms.length;
  while(l<h){const m=(l+h)>>>1;if(d.atoms[m][0]<x)l=m+1;else h=m;}
  return l;
}

/** Range enclosure using monotonicity for CDF/quantile, and the analytic mode
 * or exact support for densities. The caller widens finite Float64 bounds. */
export function distributionRange(d:Distribution,op:'pdf'|'pmf'|'cdf'|'inversecdf',x:SamplingRange,
  y:SamplingRange|undefined,check:()=>void):SamplingRange|undefined{
  try{
    if(op==='cdf')return y?[distributionInterval(d,x[1],y[0],check),distributionInterval(d,x[0],y[1],check)]
      :[distributionCdf(d,x[0],check),distributionCdf(d,x[1],check)];
    if(op==='inversecdf'){
      if(x[0]<0||x[1]>1)return;
      return [distributionQuantile(d,x[0],check),distributionQuantile(d,x[1],check)];
    }
    const pdf=(x:number)=>distributionPdf(d,x,check);
    if(x[0]===x[1]){const n=pdf(x[0]);return [n,n];}
    if(isDiscrete(d)){
      if(d.name==='discretedist'){
        let best=0;
        for(let i=lowerBound(d,x[0]);i<d.atoms.length&&d.atoms[i][0]<=x[1];i++){
          if(i%32===0)check();best=Math.max(best,d.atoms[i][1]);
        }
        return [0,best];
      }
      const support=integerSupport(d),a=Math.max(support[0],Math.ceil(x[0])),b=Math.min(support[1],Math.floor(x[1]));
      if(a>b)return [0,0];
      if(a>Number.MAX_SAFE_INTEGER||b>Number.MAX_SAFE_INTEGER)return;
      const mode=d.name==='geodist'?1:d.name==='poissondist'?Math.floor(d.mean):Math.floor((d.trials+1)*d.probability);
      const peak=Math.min(b,Math.max(a,mode));
      // bracketing the mode also covers a tied mode and Float64 multiplication
      // rounding at the largest allowed integer binomial parameters.
      const candidates=[a,b,peak-2,peak-1,peak,peak+1,peak+2].filter(n=>n>=a&&n<=b&&Number.isSafeInteger(n));
      return [0,Math.max(...candidates.map(pdf),0)];
    }
    const [a,b]=x;
    if(d.name==='uniformdist'){
      if(b<d.min||a>d.max)return [0,0];
      const density=pdf(d.min);return [a>=d.min&&b<=d.max?density:0,density];
    }
    const mode=d.name==='normaldist'?d.mean:d.name==='tdist'?d.shift:Math.max(0,d.dof-2);
    const p=pdf(a),q=pdf(b),peak=mode>=a&&mode<=b?pdf(mode):0;
    return [Math.min(p,q),Math.max(p,q,peak)];
  }catch(error){if(error instanceof MathFailure)return;throw error;}
}

/** Literal discrete plots visit only visible support: isolated PMF points
 * and separate horizontal CDF plateaus, never chords across jumps. */
export function sampleDiscreteLaw(d:Discrete,kind:'mass'|'cdf',v:PlotViewport,meter:SamplingMeter,cancelled:()=>boolean):Result<SampledCurve>{
  const start=performance.now(),segments:Point[][]=[],elementKeys:string[]=[];
  let evaluations=0,vertices=0,startX=v.xMin;
  const markers:NonNullable<SampledCurve['markers']>[number][]=[];
  const check=()=>{
    if(cancelled()||performance.now()-meter.start>=meter.limits.maxTimeMs)throw new RangeError('sampling-budget');
  };
  const charge=(n:number)=>{vertices+=n;if(vertices+meter.vertices>meter.limits.maxVertices)throw new RangeError('sampling-budget');};
  const evaluate=(fn:(d:Discrete,x:number,check:()=>void)=>number,x:number)=>{
    if(++evaluations+meter.evaluations>meter.limits.maxEvaluations)throw new RangeError('sampling-budget');
    return fn(d,x,check);
  };
  let level=0;
  const step=(end:number,next:number)=>{
    if(end>startX&&level>=v.yMin&&level<=v.yMax){
      // Endpoint markers indicate openness; never join two different
      // levels with a diagonal at the support jump.
      segments.push([[startX,level],[end,level]]);charge(2);
      if(next!==level){markers.push({key:`cdf-open:${end}`,coordinates:[end,level],closed:false});charge(1);}
    }
    if(next!==level&&next>=v.yMin&&next<=v.yMax){
      markers.push({key:`cdf-closed:${end}`,coordinates:[end,next],closed:true});charge(1);
    }
    startX=end;level=next;
  };
  const add=(x:number)=>{
    if(kind==='cdf'){
      if(x>v.xMin){const p=evaluate(distributionCdf,x);if(level!==p)step(x,p);}
      return;
    }
    const p=evaluate(distributionPdf,x);
    if(p<=0||p<v.yMin||p>v.yMax)return;
    charge(1);segments.push([[x,p]]);elementKeys.push(`mass:${x}`);
  };
  try{
    if(kind==='cdf')level=evaluate(distributionCdf,v.xMin);
    if(d.name==='discretedist'){
      for(let i=lowerBound(d,v.xMin);i<d.atoms.length&&d.atoms[i][0]<=v.xMax;i++){check();add(d.atoms[i][0]);}
    }else{
      const support=integerSupport(d),lo=Math.max(support[0],Math.ceil(v.xMin)),hi=Math.min(support[1],Math.floor(v.xMax));
      if(lo<=hi&&(!Number.isSafeInteger(lo)||!Number.isSafeInteger(hi)||hi-lo+1>meter.limits.maxEvaluations-meter.evaluations))
        throw new RangeError('sampling-budget');
      for(let x=lo;x<=hi;x++){check();add(x);}
    }
    if(kind==='cdf')step(v.xMax,level);
  }catch(error){
    meter.evaluations=Math.min(meter.limits.maxEvaluations,meter.evaluations+evaluations);
    if(error instanceof MathFailure)return {ok:false,diagnostic:error.diagnostic};
    if(!(error instanceof RangeError)||error.message!=='sampling-budget')throw error;
    return {ok:false,diagnostic:{code:'operation-budget',message:'Звузьте видимий діапазон X для графіка ймовірностей.'}};
  }
  meter.evaluations+=evaluations;meter.vertices+=vertices;
  return {ok:true,value:{...(kind==='mass'?{topology:'points' as const,elementKeys}:{topology:'path' as const,markers}),
    segments,status:'sampled',gaps:[],diagnostics:[],stats:{evaluations,vertices,depth:0,yields:0,elapsedMs:performance.now()-start},tolerancePx:.5}};
}
