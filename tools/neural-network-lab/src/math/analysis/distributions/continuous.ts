import {gammaLogs,LOG_SQRT_2PI,type Check} from './special.ts';

export function standardize(x:number,location:number,scale:number):number{
  if(!Number.isFinite(x))return x;
  const delta=x-location;
  return Number.isFinite(delta)?delta/scale:x/scale-location/scale;
}

export function normalLogTail(z:number,check:Check):number{
  if(z===0)return -Math.LN2;
  if(z>=40)return -Infinity;
  return gammaLogs(0.5,z*z/2,check)[1]-Math.LN2;
}
export function normalLogCentral(z:number,check:Check):number{
  // P(-z <= Z <= z), not 1 minus the tails near the center.
  if(z>=40)return 0;
  return gammaLogs(0.5,z*z/2,check)[0];
}

export const normalLogPdf=(z:number)=>-z*z/2-LOG_SQRT_2PI;

function polynomial(x:number,coefficients:readonly number[]):number{
  return coefficients.reduce((sum,c)=>sum*x+c,0);
}

// Acklam's rational starting approximation, refined rather than depending
// on the approximation's error alone. Refine in the small tail, not 1-CDF.
const normalA=[-39.69683028665376,220.9460984245205,-275.9285104469687,138.357751867269,-30.66479806614716,2.506628277459239];
const normalB=[-54.47609879822406,161.5858368580409,-155.6989798598866,66.80131188771972,-13.28068155288572,1];
const normalC=[-0.007784894002430293,-0.3223964580411365,-2.400758277161838,-2.549732539343734,4.374664141464968,2.938163982698783];
const normalD=[0.007784695709041462,0.3224671290700398,2.445134137142996,3.754408661907416,1];
export function normalQuantile(p:number,check:Check):number{
  const q=Math.min(p,1-p),offset=0.5-q;
  if(offset<1e-9)return (p-0.5)*Math.sqrt(2*Math.PI);
  let z:number;
  if(q<0.02425){
    const t=Math.sqrt(-2*Math.log(q));
    z=-polynomial(t,normalC)/polynomial(t,normalD);
  }else{
    z=offset*polynomial(offset*offset,normalA)/polynomial(offset*offset,normalB);
  }
  const target=Math.log(q);
  for(let i=0;i<2;i++){
    check();
    const tail=normalLogTail(z,check);
    z+=(tail-target)*Math.exp(tail-normalLogPdf(z));
  }
  return p<0.5?-z:z;
}

export function uniformRatio(lower:number,upper:number,min:number,max:number):number{
  const span=max-min, width=upper-lower;
  return Number.isFinite(span)?width/span:
    (Number.isFinite(width)?width/2:upper/2-lower/2)/(max/2-min/2);
}

// Logarithmic bisection resolves inverse tails near zero and allows the
// standardized t deviate to exceed Float64 before its scale is applied.
export function bisectLog(lo:number,hi:number,below:(logX:number)=>boolean,check:Check):number{
  for(let i=0;i<64;i++){
    check();
    const mid=lo+(hi-lo)/2;
    if(mid===lo||mid===hi)break;
    if(below(mid))lo=mid;else hi=mid;
  }
  return hi;
}

export function locationScale(location:number,scale:number,deviate:number,logAbs:number):number{
  const direct=deviate*scale;
  if(Math.abs(deviate)>=2**-1022&&Number.isFinite(direct))return location+direct;
  if(deviate===0&&logAbs===-Infinity)return location;
  const logScaled=Math.log(scale)+logAbs, sign=deviate<0||Object.is(deviate,-0)?-1:1;
  const scaled=Math.exp(logScaled);
  if(Number.isFinite(scaled)||!location)return location+sign*scaled;
  // The deviation itself may overflow but its sum with the location may not.
  return 2*(location/2+sign*Math.exp(logScaled-Math.LN2));
}
