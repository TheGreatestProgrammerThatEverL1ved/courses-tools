import {normalLogPdf,normalLogTail} from './continuous.ts';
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
/** P(0 < T <= z); unlike the tail this retains deviations well below epsilon around .5. */
export function smallStudentCenter(dof:number,logZ:number):number{
  const logR=logZ-Math.log(dof)/2;
  const u=logR>=18?logR+Math.LN2:Math.asinh(Math.exp(logR));
  // After z=sqrt(dof)*sinh(u), the density is proportional to cosh(u)^-dof.
  // Replacing (1+exp(-2u))^-dof by 1 changes the integral by at most
  // dof*log(2) relatively. The beta normalization agrees to O(dof^2).
  return -0.5*Math.expm1(-dof*u);
}

export function studentLogTail(dof:number,logZ:number,check:Check):number{
  if(logZ===-Infinity)return -Math.LN2;
  if(logZ===Infinity)return -Infinity;
  if(dof===1){
    // atan(1/z) avoids subtracting two near-equal angles (Cauchy tail).
    return logZ<0?Math.log1p(-2*Math.atan(Math.exp(logZ))/Math.PI)-Math.LN2:
      logZ>350?-logZ-Math.log(Math.PI):Math.log(Math.atan(Math.exp(-logZ))/Math.PI);
  }
  if(dof<=SMALL_T_DOF)return Math.log1p(-2*smallStudentCenter(dof,logZ))-Math.LN2;
  if(dof>=1e9){
    // Expand log(f_t / φ) in 1/dof through third order, exponentiate, then
    // integrate each Gaussian moment by parts. This avoids incomplete-beta
    // arguments indistinguishable from one. On z<=40 the next term is
    // about 1e-14 relative or smaller; beyond 40 the tail underflows.
    const z=Math.exp(logZ);
    if(z>=40)return -Infinity;
    const tail=normalLogTail(z,check), w=z*z, r=1/dof;
    const c1=(w+1)/4;
    const c2=(((3*w-7)*w-5)*w-3)/96;
    const c3=(((((w-11)*w+14)*w+6)*w-3)*w-15)/384;
    return tail+Math.log1p(Math.exp(normalLogPdf(z)-tail)*z*r*(c1+r*(c2+r*c3)));
  }
  const ratio=2*logZ-Math.log(dof);
  const logX=-log1pExp(-ratio),logY=-log1pExp(ratio);
  return betaLogs(0.5,dof/2,Math.exp(logX),Math.exp(logY),logX,logY,check)[1]-Math.LN2;
}

export function chiLogs(dof:number,x:number,check:Check,logX=Math.log(x)):readonly [number,number]{
  if(logX===-Infinity)return [-Infinity,0];
  if(x===Infinity)return [0,-Infinity];
  if(dof===2)return [Math.log(-Math.expm1(-x/2)),-x/2];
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
