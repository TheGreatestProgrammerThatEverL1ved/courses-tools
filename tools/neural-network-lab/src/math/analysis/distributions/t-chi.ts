import {normalLogCentral,normalLogPdf,normalLogTail} from './continuous.ts';
import {betaLogs,gammaKernel,gammaLogs,logGamma,LOG_SQRT_2PI,stirling,type Check} from './special.ts';

function log1pExp(x:number):number{
  return x>0?x+Math.log1p(Math.exp(-x)):Math.log1p(Math.exp(x));
}

export function logStandardAbs(x:number,shift:number,scale:number):number{
  const delta=Math.abs(x-shift);
  if(delta===0)return -Infinity;
  if(Number.isFinite(delta)){
    const z=delta/scale;
    return z>=2**-1022&&Number.isFinite(z)?Math.log(z):Math.log(delta)-Math.log(scale);
  }
  if(!Number.isFinite(x))return Infinity;
  return Math.log(Math.abs(x/2-shift/2))-Math.log(scale)+Math.LN2;
}

export function studentLogPdf(dof:number,logZ:number,scale:number):number{
  if(logZ===Infinity)return -Infinity;
  const a=dof/2, logDof=Math.log(dof);
  const norm=dof<1e-150?0.5*logDof-Math.LN2:a>=8?
    a*Math.log1p(0.5/a)-0.5-LOG_SQRT_2PI+stirling(a+0.5)-stirling(a):
    logGamma(a+0.5)-logGamma(a)-0.5*(logDof+Math.log(Math.PI));
  const v=2*logZ-logDof;
  // Form (dof+1) z²/dof directly if z²/dof can underflow.
  const penalty=v < -36&&dof>=1?0.5*(1+1/dof)*Math.exp(2*logZ):(0.5+a)*log1pExp(v);
  return norm-penalty-Math.log(scale);
}

export const SMALL_T_DOF=1e-8;
// Positive nodes/weights of the 8-point Gauss-Legendre rule.
const gauss8=[
  [0.1834346424956498,0.3626837833783620],[0.5255324099163290,0.3137066458778873],
  [0.7966664774136267,0.2223810344533745],[0.9602898564975363,0.1012285362903763],
] as const;

/** P(-z <= T <= z) when dof is small, without subtracting two half-tails. */
export function smallStudentCentral(dof:number,logZ:number,check:Check):number{
  const logR=logZ-Math.log(dof)/2;
  const u=logR>=18?logR+Math.LN2:Math.asinh(Math.exp(logR));
  // z=sqrt(dof)*sinh(u) gives cosh(u)^-dof. Integrate exp(-dof*u)
  // analytically and integrate only the smooth correction due to
  // (1+exp(-2u))^-dof. The remaining normalization differs from one
  // by O(dof²), below one binary64 epsilon here.
  const base=-Math.expm1(-dof*u);
  if(dof<=Number.EPSILON||u===0)return base;
  const correction=(t:number)=>Math.exp(-dof*t)*Math.expm1(-dof*Math.log1p(Math.exp(-2*t)));
  const end=Math.min(18,u);
  let integral=0;
  for(let l=0;l<end;l++){
    check();
    const half=(Math.min(l+1,end)-l)/2, mid=l+half;
    for(const [node,weight] of gauss8)
      integral+=weight*half*(correction(mid-node*half)+correction(mid+node*half));
  }
  return base+dof*integral;
}

function largeStudentAdjustment(dof:number,z:number):number{
  const w=z*z,r=1/dof;
  const c1=(w+1)/4;
  const c2=(((3*w-7)*w-5)*w-3)/96;
  const c3=(((((w-11)*w+14)*w+6)*w-3)*w-15)/384;
  return z*r*(c1+r*(c2+r*c3));
}
function studentBetaLogs(dof:number,logZ:number,check:Check):readonly [number,number]{
  const ratio=2*logZ-Math.log(dof);
  const logX=-log1pExp(-ratio),logY=-log1pExp(ratio);
  return betaLogs(0.5,dof/2,Math.exp(logX),Math.exp(logY),logX,logY,check);
}
export function studentLogCentral(dof:number,logZ:number,check:Check):number{
  if(logZ===-Infinity)return -Infinity;
  if(logZ===Infinity)return 0;
  if(2*logZ-Math.min(0,Math.log(dof)) < -36)
    return logZ+Math.LN2+studentLogPdf(dof,-Infinity,1);
  if(dof===1)return Math.log(2*Math.atan(Math.exp(logZ))/Math.PI);
  if(dof<=SMALL_T_DOF){
    const logR=logZ-Math.log(dof)/2;
    const u=logR>=18?logR+Math.LN2:Math.asinh(Math.exp(logR));
    const logBase=Math.log(dof)+Math.log(u);
    // When both dof and the requested central mass are subnormal, don't
    // let expm1 round the central probability before comparing its log.
    if(dof<=Number.EPSILON&&logBase < -36)return logBase;
    return Math.log(smallStudentCentral(dof,logZ,check));
  }
  if(dof>=1e9){
    const z=Math.exp(logZ);
    if(z>=40)return 0;
    const central=normalLogCentral(z,check);
    return central+Math.log1p(-2*Math.exp(normalLogPdf(z)-central)*largeStudentAdjustment(dof,z));
  }
  return studentBetaLogs(dof,logZ,check)[0];
}

export function studentLogTail(dof:number,logZ:number,check:Check):number{
  if(logZ===-Infinity)return -Math.LN2;
  if(logZ===Infinity)return -Infinity;
  if(dof===1){
    // atan(1/z) avoids subtracting two near-equal angles (Cauchy tail).
    return logZ<0?Math.log1p(-2*Math.atan(Math.exp(logZ))/Math.PI)-Math.LN2:
      logZ>350?-logZ-Math.log(Math.PI):Math.log(Math.atan(Math.exp(-logZ))/Math.PI);
  }
  if(dof<=SMALL_T_DOF)return Math.log1p(-smallStudentCentral(dof,logZ,check))-Math.LN2;
  if(dof>=1e9){
    // Expand log(f_t / φ) in 1/dof through third order, exponentiate, then
    // integrate each Gaussian moment by parts. This avoids incomplete-beta
    // arguments indistinguishable from one. On z<=40 the next term is
    // about 1e-14 relative or smaller; beyond 40 the tail underflows.
    const z=Math.exp(logZ);
    if(z>=40)return -Infinity;
    const tail=normalLogTail(z,check);
    return tail+Math.log1p(Math.exp(normalLogPdf(z)-tail)*largeStudentAdjustment(dof,z));
  }
  return studentBetaLogs(dof,logZ,check)[1]-Math.LN2;
}

export function chi2Cdf(x:number):number{
  if(x<=0)return 0;
  const half=x/2;
  // 1-exp(-x/2) is strictly less than x/2. At subnormal midpoints
  // the true result is on the lower side, not a tie to nearest even.
  if(x<2**-1021)return half*2>x?half-Number.MIN_VALUE:half;
  return -Math.expm1(-half);
}
export function chiLogs(dof:number,x:number,check:Check,logX=Math.log(x)):readonly [number,number]{
  if(logX===-Infinity)return [-Infinity,0];
  if(x===Infinity)return [0,-Infinity];
  if(dof===2)return [x/2<2**-1022?logX-Math.LN2:Math.log(-Math.expm1(-x/2)),-x/2];
  const a=dof/2;
  return gammaLogs(a,x/2,check,logX-Math.LN2,a<1e-150?Math.log(dof)-Math.LN2:Math.log(a));
}

export function chiLogPdf(dof:number,x:number):number{
  if(x<0||x===Infinity)return -Infinity;
  if(x===0)return dof<2?Infinity:dof===2?-Math.LN2:-Infinity;
  if(dof===2)return -x/2-Math.LN2;
  const logX=Math.log(x),a=dof/2;
  if(a<1e-150)return Math.log(dof)-Math.LN2-logX-x/2;
  return gammaKernel(a,x/2,logX-Math.LN2)-logX;
}
