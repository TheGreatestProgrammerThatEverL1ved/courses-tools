import {fail} from '../../contract.ts';
import {bisectLog,locationScale,normalLogCentral,normalLogPdf,normalLogTail,normalQuantile,standardize,uniformRatio} from './continuous.ts';
import {binomialPdf,binomialTails,countInterval,geometricInterval,geometricPdf,geometricTails,integerQuantile,
  poissonPdf,poissonTails,type Tails} from './counts.ts';
import {atomCdf,atomInterval,atomPdf,atomQuantile,atomSf,canonical,createAtoms,denseArray,exactRecord,finite,
  isAtoms,isWeightedAtoms,parameterError,type DiscreteParameters} from './discrete.ts';
import {affineBlend} from './dyadic.ts';
import {boundedCheck,noop,unit,type Check} from './special.ts';
import {chi2Cdf,chiLogPdf,chiLogs,logStandardAbs,SMALL_T_DOF,smallStudentCentral,studentLogCentral,studentLogPdf,studentLogTail} from './t-chi.ts';

type Parameters={
  normaldist:{mean:number;sd:number};
  uniformdist:{min:number;max:number};
  tdist:{dof:number;shift:number;scale:number};
  chisqdist:{dof:number};
  binomialdist:{trials:number;probability:number};
  poissondist:{mean:number};
  geodist:{probability:number};
  discretedist:DiscreteParameters;
};
export type DistributionName=keyof Parameters;
export type Distribution={
  [N in DistributionName]:Readonly<{kind:'distribution';name:N}&Parameters[N]>
}[DistributionName];

const probability=(p:number)=>p>=0&&p<=1;
const trials=(n:number)=>Number.isSafeInteger(n)&&n>=0;
const arity=()=>fail('invalid-arity','Неприпустима кількість аргументів розподілу.',{reason:'distribution-arity'});

/** Defaults follow [Desmos Probability Distributions](https://help.desmos.com/hc/en-us/articles/360022401451).
 * Discrete atoms are sorted, unique [value, normalized mass] pairs. */
export function createDistribution<N extends DistributionName>(
  name:N,args:readonly(number|readonly number[])[],check?:Check,
):Extract<Distribution,{name:N}>;
export function createDistribution(
  name:DistributionName,args:readonly(number|readonly number[])[],check:Check=noop,
):Distribution{
  check=boundedCheck(check);
  check();
  if(!denseArray(args,undefined,check))return parameterError();
  const kind='distribution' as const;
  const scalar=(i:number,fallback?:number)=>{
    const value=i<args.length?args[i]:fallback;
    if(!finite(value))return parameterError();
    return value===0?0:value;
  };
  switch(name){
    case 'normaldist':{
      if(args.length>2)return arity();
      const mean=scalar(0,0),sd=scalar(1,1);
      if(sd<=0)return parameterError();
      return Object.freeze({kind,name,mean,sd});
    }
    case 'uniformdist':{
      if(args.length>2)return arity();
      const min=scalar(0,0),max=scalar(1,1);
      if(min>=max)return parameterError();
      return Object.freeze({kind,name,min,max});
    }
    case 'tdist':{
      if(args.length<1||args.length>3)return arity();
      const dof=scalar(0),shift=scalar(1,0),scale=scalar(2,1);
      if(dof<=0||scale<=0)return parameterError();
      return Object.freeze({kind,name,dof,shift,scale});
    }
    case 'chisqdist':{
      if(args.length!==1)return arity();
      const dof=scalar(0);
      if(dof<=0)return parameterError();
      return Object.freeze({kind,name,dof});
    }
    case 'binomialdist':{
      if(args.length!==2)return arity();
      const n=scalar(0),p=scalar(1);
      if(!trials(n)||!probability(p))return parameterError();
      return Object.freeze({kind,name,trials:n,probability:p});
    }
    case 'poissondist':{
      if(args.length!==1)return arity();
      const mean=scalar(0);
      if(mean<=0)return parameterError();
      return Object.freeze({kind,name,mean});
    }
    case 'geodist':{
      if(args.length!==1)return arity();
      const p=scalar(0);
      if(!probability(p))return parameterError();
      return Object.freeze({kind,name,probability:p});
    }
    case 'discretedist':{
      if(args.length<1||args.length>2)return arity();
      if(args.length===2&&args[1]===undefined)return parameterError();
      return Object.freeze({kind,name,...createAtoms(args[0],args[1],check)});
    }
    default:return parameterError();
  }
}

/** Exact, clone-safe data shape: no inherited fields, accessors or extra keys. */
export function isDistribution(v:unknown):v is Distribution{
  if(v===null||typeof v!=='object')return false;
  const kind=Object.getOwnPropertyDescriptor(v,'kind'),name=Object.getOwnPropertyDescriptor(v,'name');
  if(kind?.value!=='distribution')return false;
  const fields=(...keys:string[])=>exactRecord(v,['kind','name',...keys]);
  const d=v as Record<string,unknown>;
  switch(name?.value){
    case 'normaldist':return fields('mean','sd')&&canonical(d.mean)&&canonical(d.sd)&&d.sd>0;
    case 'uniformdist':return fields('min','max')&&canonical(d.min)&&canonical(d.max)&&d.min<d.max;
    case 'tdist':return fields('dof','shift','scale')&&canonical(d.dof)&&d.dof>0&&canonical(d.shift)&&canonical(d.scale)&&d.scale>0;
    case 'chisqdist':return fields('dof')&&canonical(d.dof)&&d.dof>0;
    case 'binomialdist':return fields('trials','probability')&&canonical(d.trials)&&trials(d.trials)&&canonical(d.probability)&&probability(d.probability);
    case 'poissondist':return fields('mean')&&canonical(d.mean)&&d.mean>0;
    case 'geodist':return fields('probability')&&canonical(d.probability)&&probability(d.probability);
    case 'discretedist':return fields('atoms')?isAtoms(d.atoms):
      fields('atoms','rawWeights')&&isWeightedAtoms(d.atoms,d.rawWeights);
    default:return false;
  }
}

function coordinate(x:number):void{
  if(typeof x!=='number'||Number.isNaN(x))
    fail('domain-error','Координата розподілу має бути числом.',{reason:'distribution-coordinate'});
}

/** Mathematical PDF/PMF. The Desmos docs' nearest-integer `.pdf` rounding
 * does not apply here: off-support counts/atoms have exactly zero mass. */
export function distributionPdf(d:Distribution,x:number,check:Check=noop):number{
  coordinate(x);
  check();
  switch(d.name){
    case 'normaldist':return Math.exp(normalLogPdf(standardize(x,d.mean,d.sd))-Math.log(d.sd));
    case 'uniformdist':
      return x<d.min||x>d.max?0:uniformRatio(0,1,d.min,d.max);
    case 'tdist':return Math.exp(studentLogPdf(d.dof,logStandardAbs(x,d.shift,d.scale),d.scale));
    case 'chisqdist':return Math.exp(chiLogPdf(d.dof,x));
    case 'binomialdist':return binomialPdf(d.trials,d.probability,x);
    case 'poissondist':return poissonPdf(d.mean,x);
    case 'geodist':return geometricPdf(d.probability,x);
    case 'discretedist':return atomPdf(d.atoms,x,check);
  }
}

type Symmetric=Extract<Distribution,{name:'normaldist'|'tdist'}>;
type Smooth=Symmetric|Extract<Distribution,{name:'chisqdist'}>;
function symmetricLogs(small:number,right:boolean):readonly [number,number]{
  const big=Math.log(-Math.expm1(small));
  return right?[big,small]:[small,big];
}
function continuousLogs(d:Smooth,x:number,check:Check):readonly [number,number]{
  switch(d.name){
    case 'normaldist':return symmetricLogs(normalLogTail(Math.abs(standardize(x,d.mean,d.sd)),check),x>=d.mean);
    case 'tdist':return symmetricLogs(studentLogTail(d.dof,logStandardAbs(x,d.shift,d.scale),check),x>=d.shift);
    case 'chisqdist':return x<=0?[-Infinity,0]:chiLogs(d.dof,x,check);
  }
}

/** Two-sided p-value at x. Double the smaller tail before binary64 rounding. */
export function distributionTwoSided(d:Symmetric,x:number,check:Check=noop):number{
  coordinate(x);
  check=boundedCheck(check);
  check();
  const logTail=d.name==='normaldist'?normalLogTail(Math.abs(standardize(x,d.mean,d.sd)),check):
    studentLogTail(d.dof,logStandardAbs(x,d.shift,d.scale),check);
  return unit(Math.exp(logTail+Math.LN2));
}

function checkProbability(p:number):void{
  if(typeof p!=='number'||!probability(p))
    fail('domain-error','Ймовірність квантіля має бути в [0, 1].',{reason:'distribution-probability'});
}

function studentLogMagnitude(dof:number,central:number,tail:number,check:Check):number{
  const logCentral=Math.log(central),linear=logCentral-Math.LN2-studentLogPdf(dof,-Infinity,1);
  if(central<2e-9&&2*linear-Math.min(0,Math.log(dof)) < -30)return linear;
  if(dof===1){
    if(central<=0.5)return Math.log(Math.tan(Math.PI*central/2));
    return tail<1e-10?-Math.log(Math.PI)-Math.log(tail):-Math.log(Math.tan(Math.PI*tail));
  }
  const logTail=Math.log(tail);
  return bisectLog(-1456,1456,central<=0.5?
    x=>studentLogCentral(dof,x,check)<logCentral:x=>studentLogTail(dof,x,check)>logTail,check);
}

/** Nonnegative distance from the center enclosing centralProbability with
 * equal tails, expressed in the distribution's units (independent of shift). */
export function symmetricCentralCutoff(d:Symmetric,centralProbability:number,check:Check=noop):number{
  checkProbability(centralProbability);
  check=boundedCheck(check);
  check();
  const c=centralProbability;
  if(c===0)return 0;
  if(c===1)return Infinity;
  const tail=(1-c)/2;
  if(d.name==='tdist'){
    const logZ=studentLogMagnitude(d.dof,c,tail,check);
    return locationScale(0,d.scale,Math.exp(logZ),logZ);
  }
  if(c<=1e-4){
    // Revert erf(z/sqrt(2)) at zero; never form .5+c/2 or round
    // the standardized cutoff to a subnormal before applying scale.
    const z=c*Math.sqrt(Math.PI/2),w=z*z;
    const correction=w*(1/6+w*7/120);
    return locationScale(0,d.sd,z*(1+correction),Math.log(c)+Math.log(Math.PI/2)/2+Math.log1p(correction));
  }
  if(c<=0.5){
    const target=Math.log(c);
    const logZ=bisectLog(-12,0,t=>normalLogCentral(Math.exp(t),check)<target,check);
    return locationScale(0,d.sd,Math.exp(logZ),logZ);
  }
  const z=-normalQuantile(tail,check);
  return locationScale(0,d.sd,z,Math.log(z));
}

function uniformTails(d:Extract<Distribution,{name:'uniformdist'}>,x:number):Tails{
  if(x<=d.min)return [0,1];
  if(x>=d.max)return [1,0];
  return [uniformRatio(d.min,x,d.min,d.max),uniformRatio(x,d.max,d.min,d.max)];
}

function countGuess(mean:number,variance:number,skewFactor:number,p:number,check:Check):number{
  if(variance<32)return Math.floor(mean);
  // Cornish-Fisher with a continuity correction; used only to start the
  // exact discrete search, never returned without a tail comparison.
  const z=normalQuantile(p,check);
  return Math.floor(mean+Math.sqrt(variance)*z+skewFactor*(z*z-1)/6+0.5);
}

export function distributionCdf(d:Distribution,x:number,check:Check=noop):number{
  coordinate(x);
  check=boundedCheck(check);
  check();
  switch(d.name){
    case 'binomialdist':return binomialTails(d.trials,d.probability,x,check)[0];
    case 'poissondist':return poissonTails(d.mean,x,check)[0];
    case 'geodist':return geometricTails(d.probability,x)[0];
    case 'discretedist':return atomCdf(d,x,check);
    case 'uniformdist':return uniformTails(d,x)[0];
    case 'chisqdist':return d.dof===2?chi2Cdf(x):Math.exp(continuousLogs(d,x,check)[0]);
    default:return Math.exp(continuousLogs(d,x,check)[0]);
  }
}

/** Strict survival probability P(X > x), also for discrete values. */
export function distributionSf(d:Distribution,x:number,check:Check=noop):number{
  coordinate(x);
  check=boundedCheck(check);
  check();
  switch(d.name){
    case 'binomialdist':return binomialTails(d.trials,d.probability,x,check)[1];
    case 'poissondist':return poissonTails(d.mean,x,check)[1];
    case 'geodist':return geometricTails(d.probability,x)[1];
    case 'discretedist':return atomSf(d,x,check);
    case 'uniformdist':return uniformTails(d,x)[1];
    default:return Math.exp(continuousLogs(d,x,check)[1]);
  }
}

/** Generalized inverse, with p=0/1 returning the effective support endpoints.
 * Nonfinite values are left for the caller to diagnose at the runtime boundary. */
export function distributionQuantile(d:Distribution,p:number,check:Check=noop):number{
  checkProbability(p);
  check=boundedCheck(check);
  check();
  switch(d.name){
    case 'uniformdist':return affineBlend(d.min,d.max,p);
    case 'normaldist':{
      if(p===0||p===1)return p===0?-Infinity:Infinity;
      const z=normalQuantile(p,check);
      return locationScale(d.mean,d.sd,z,Math.log(Math.abs(z)));
    }
    case 'tdist':{
      if(p===0||p===1)return p===0?-Infinity:Infinity;
      if(p===0.5)return d.shift;
      const logZ=studentLogMagnitude(d.dof,2*Math.abs(p-0.5),Math.min(p,1-p),check);
      const z=(p<0.5?-1:1)*Math.exp(logZ);
      return locationScale(d.shift,d.scale,z,logZ);
    }
    case 'chisqdist':{
      if(p===0||p===1)return p===0?0:Infinity;
      if(d.dof===2)return -2*Math.log1p(-p);
      const lower=p<=0.5,target=lower?Math.log(p):Math.log1p(-p);
      const logX=bisectLog(-746,710,t=>{
        const [cdf,sf]=chiLogs(d.dof,Math.exp(t),check,t);
        return lower?cdf<target:sf>target;
      },check);
      return Math.exp(logX);
    }
    case 'binomialdist':
      if(d.trials===0||d.probability===0)return 0;
      if(d.probability===1)return d.trials;
      if(p===0||p===1)return p===0?0:d.trials;
      if(d.probability===0.5&&p===0.5)return Math.floor(d.trials/2);
      return integerQuantile(0,d.trials,countGuess(d.trials*d.probability,d.trials*d.probability*(1-d.probability),1-2*d.probability,p,check),
        x=>binomialTails(d.trials,d.probability,x,check),p,check);
    case 'poissondist':
      if(p===0||p===1)return p===0?0:Infinity;
      return integerQuantile(0,Infinity,countGuess(d.mean,d.mean,1,p,check),
        x=>poissonTails(d.mean,x,check),p,check);
    case 'geodist':{
      // Zero chance of success means all mass at +Infinity: no finite draw.
      if(d.probability===0)return Infinity;
      if(d.probability===1||p===0)return 1;
      if(p===1)return Infinity;
      const logTarget=Math.log1p(-p),logFailure=Math.log1p(-d.probability),guess=Math.ceil(logTarget/logFailure);
      return integerQuantile(1,Infinity,guess,x=>geometricTails(d.probability,x),p,check,k=>k*logFailure<=logTarget);
    }
    case 'discretedist':return atomQuantile(d,p,check);
  }
}

function logDifference(large:number,small:number):number{
  if(large<=small)return 0;
  return Math.exp(large+Math.log(-Math.expm1(small-large)));
}

function panelLogDensities(d:Smooth,l:number,r:number):readonly [number,number,number]{
  if(d.name==='normaldist'){
    const a=standardize(l,d.mean,d.sd),b=standardize(r,d.mean,d.sd),s=Math.log(d.sd);
    return [normalLogPdf(a)-s,normalLogPdf(a/2+b/2)-s,normalLogPdf(b)-s];
  }
  if(d.name==='tdist'){
    const a=logStandardAbs(l,d.shift,d.scale),b=logStandardAbs(r,d.shift,d.scale);
    const high=Math.max(a,b),delta=Math.min(a,b)-high;
    const sameSign=(l<d.shift)===(r<d.shift);
    const mid=high===-Infinity?-Infinity:high-Math.LN2+(sameSign?Math.log1p(Math.exp(delta)):Math.log(-Math.expm1(delta)));
    const logPdf=(z:number)=>studentLogPdf(d.dof,z,d.scale);
    return [logPdf(a),logPdf(mid),logPdf(b)];
  }
  return [chiLogPdf(d.dof,l),chiLogPdf(d.dof,l+(r-l)/2),chiLogPdf(d.dof,r)];
}

function smoothInterval(d:Smooth,l:number,r:number,check:Check):number{
  const [c0,s0]=continuousLogs(d,l,check),[c1,s1]=continuousLogs(d,r,check);
  const [hi,lo]=c1<=s0?[c1,c0]:[s0,s1];
  if(Number.isFinite(r-l)&&hi-lo<=1e-6){
    // Two nearby tails may round to the same value. Where density varies
    // slowly across the interval, a local Simpson panel avoids subtraction.
    // Work in standardized coordinates so the midpoint need not be a
    // representable world-coordinate number.
    const [a,b,c]=panelLogDensities(d,l,r);
    if(Math.max(a,b,c)-Math.min(a,b,c)<1e-3)
      return unit(Math.exp(Math.log(r-l)+b+Math.log((Math.exp(a-b)+4+Math.exp(c-b))/6)));
  }
  if(d.name==='tdist'&&d.dof<=SMALL_T_DOF&&Number.isFinite(l)&&Number.isFinite(r)){
    const center=(x:number)=>(x<d.shift?-1:1)*smallStudentCentral(d.dof,logStandardAbs(x,d.shift,d.scale),check);
    return unit((center(r)-center(l))/2);
  }
  return logDifference(hi,lo);
}

/** P(lower <= X <= upper); reversed bounds describe the empty interval. */
export function distributionInterval(d:Distribution,lower:number,upper:number,check:Check=noop):number{
  coordinate(lower);
  coordinate(upper);
  check=boundedCheck(check);
  check();
  if(lower>upper)return 0;
  switch(d.name){
    case 'binomialdist':return countInterval(lower,upper,x=>binomialPdf(d.trials,d.probability,x),
      x=>binomialTails(d.trials,d.probability,x,check),check);
    case 'poissondist':return countInterval(lower,upper,x=>poissonPdf(d.mean,x),x=>poissonTails(d.mean,x,check),check);
    case 'geodist':return geometricInterval(d.probability,lower,upper);
    case 'discretedist':return atomInterval(d,lower,upper,check);
    case 'uniformdist':{
      const l=Math.max(lower,d.min),r=Math.min(upper,d.max);
      return l<r?uniformRatio(l,r,d.min,d.max):0;
    }
    case 'chisqdist':{
      if(lower===upper||upper<=0)return 0;
      if(d.dof!==2)return smoothInterval(d,lower,upper,check);
      const l=Math.max(0,lower),logTail=-l/2,span=chi2Cdf(upper-l);
      if(logTail < -708&&span<1){
        // Combine the logs before rounding the subnormal mass. Recenter by
        // 708 (exp(-708) is still normal) to retain precision in the sum.
        return Math.exp((logTail+708)+Math.log(span))*Math.exp(-708);
      }
      // At the origin this preserves chi2Cdf's rounding of subnormal spans.
      return Math.exp(logTail)*span;
    }
    default:return lower===upper?0:smoothInterval(d,lower,upper,check);
  }
}
