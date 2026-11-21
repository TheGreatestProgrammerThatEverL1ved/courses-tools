import {fail} from '../../contract.ts';

export type Check=()=>void;
export const noop:Check=()=>{};
export const unit=(p:number)=>Math.max(0,Math.min(1,p));
export const LOG_SQRT_2PI=0.9189385332046727;
const EPS=4*Number.EPSILON, ITERATIONS=16_384;

export function budget():never{
  return fail('operation-budget','Вичерпано чисельний бюджет розподілу.',{reason:'distribution-budget'});
}
export function boundedCheck(check:Check):Check{
  let steps=0;
  return ()=>{
    check();
    if(++steps>250_000)budget();
  };
}

// Neumaier summation, including cases where the next term is larger than the sum.
export class Sum{
  private sum=0;
  private error=0;
  add(x:number){
    const s=this.sum+x;
    this.error+=Math.abs(this.sum)>=Math.abs(x)?(this.sum-s)+x:(x-s)+this.sum;
    this.sum=s;
  }
  get value(){return this.sum+this.error;}
}

// Lanczos g=7, n=9; use the difference at 1 to avoid losing log Γ(1+a)
// for small a. For large shapes use the Stirling *correction*, not differences
// between individually large log gamma values.
const lanczos=[676.5203681218851,-1259.1392167224028,771.3234287776531,-176.6150291621406,
  12.507343278686905,-0.13857109526572012,9.984369578019572e-6,1.5056327351493116e-7];
const lanczosBase=0.99999999999980993;
const lanczosAtOne=lanczos.reduce((s,c,i)=>s+c/(i+1),lanczosBase);
export function logGamma1p(a:number):number{
  if(a>1)return logGamma(a+1);
  let change=0;
  for(let i=0;i<lanczos.length;i++)change-=lanczos[i]/((i+1)*(i+1+a));
  return a*(Math.log(7.5)-1)+(a+0.5)*Math.log1p(a/7.5)+Math.log1p(a*change/lanczosAtOne);
}
export function stirling(a:number):number{
  const r=1/a,s=r*r;
  return r*(1/12+s*(-1/360+s*(1/1260+s*(-1/1680+s*(1/1188+s*(-691/360360+s/156))))));
}
export function logGamma(a:number):number{
  if(a<=2)return logGamma1p(a<=1?a:a-1)-(a<1?Math.log(a):0);
  if(a>=8)return (a-0.5)*Math.log(a)-a+LOG_SQRT_2PI+stirling(a);
  return (a-0.5)*Math.log(a+6.5)-(a+6.5)+LOG_SQRT_2PI+
    Math.log(lanczos.reduce((s,c,i)=>s+c/(a+i),lanczosBase));
}

function log1pmx(x:number):number{
  if(Math.abs(x)>0.125)return Math.log1p(x)-x;
  let power=-x*x,sum=power/2;
  for(let n=3;n<=18;n++){power*=-x;sum+=power/n;}
  return sum;
}

// log(x^a exp(-x)/Γ(a)), with the deviance about x=a formed without
// cancellation. logX may preserve x even when it underflowed to zero.
export function gammaKernel(a:number,x:number,logX=Math.log(x)):number{
  if(a>=8){
    const v=(x-a)/a;
    const deviance=Math.abs(v)<=0.5?a*log1pmx(v):a*(logX-Math.log(a))+(a-x);
    return Math.min(0,deviance)+0.5*Math.log(a)-LOG_SQRT_2PI-stirling(a);
  }
  return a*logX-x-logGamma(a);
}

// Incomplete gamma ratios P(a,x), Q(a,x), stored as logs. Power series
// (DLMF 8.7.1/8.11.4) below the transition and modified Lentz (8.9.2) above.
// For a<=1, x<=a+1, use the alternating series for Q directly: P can be
// arbitrarily close to 1 in this region as a -> 0.
export function gammaLogs(a:number,x:number,check:Check,logX=Math.log(x),logA=Math.log(a)):readonly [number,number]{
  if(logX===-Infinity)return [-Infinity,0];
  if(x===Infinity)return [0,-Infinity];
  if(a<=1&&x<=a+1){
    const base=a*logX-logGamma1p(a);
    let power=1;
    const correction=new Sum();
    for(let n=1;n<=ITERATIONS;n++){
      check();
      power*=-x/n;
      correction.add(power/(a+n));
      if(Math.abs(power)<=EPS){
        // Q(a,x) / a -> E1(x) (DLMF 8.4.4, 6.6.2). This also covers
        // a=dof/2 below MIN_VALUE, retaining its logarithmic magnitude.
        if(a<1e-150){
          const upper=logA+Math.log(-logX-0.5772156649015329-correction.value);
          return [Math.log1p(-Math.exp(upper)),upper];
        }
        const rate=a*correction.value;
        const lower=base+Math.log1p(rate);
        const upper=-Math.expm1(base)-Math.exp(base)*rate;
        return lower < -Math.LN2?[lower,Math.log1p(-Math.exp(lower))]:[Math.log1p(-upper),Math.log(upper)];
      }
    }
    return budget();
  }
  if(x<a+1){
    let term=1;
    const sum=new Sum();
    sum.add(1);
    for(let n=1;n<=ITERATIONS;n++){
      check();
      term*=x/(a+n);
      sum.add(term);
      if(term<=EPS*sum.value){
        const kernel=a<=1?a*logX-x-logGamma1p(a):gammaKernel(a,x,logX)-Math.log(a);
        const lower=Math.min(0,kernel+Math.log(sum.value));
        return [lower,Math.log(-Math.expm1(lower))];
      }
    }
    return budget();
  }
  const tiny=1e-300, safe=(v:number)=>Math.abs(v)<tiny?(v<0?-tiny:tiny):v;
  let b=(x-a)+1,c=1/tiny,d=1/b,h=d;
  for(let i=1;i<=ITERATIONS;i++){
    check();
    const an=i*(a-i);
    b+=2;
    d=1/safe(an*d+b);
    c=safe(b+an/c);
    const delta=c*d;
    h*=delta;
    if(Math.abs(delta-1)<=EPS){
      if(!(h>0&&Number.isFinite(h)))return budget();
      const upper=Math.min(0,(a<1e-150?logA-x:gammaKernel(a,x,logX))+Math.log(h));
      return [Math.log(-Math.expm1(upper)),upper];
    }
  }
  return budget();
}

// log(x^a (1-x)^b / B(a,b)). x and y, and both logs, are provided
// independently (e.g. 1-1e-30 rounds to 1 but log(1-1e-30) does not).
export function betaKernel(a:number,b:number,x:number,y:number,lx:number,ly:number):number{
  if(a>b)return betaKernel(b,a,y,x,ly,lx);
  if(a>=8){
    const s=a+b,m=a/s,q=b/s,delta=x-m;
    const u=delta/m,v=-delta/q;
    const deviance=Math.abs(u)<=0.5&&Math.abs(v)<=0.5?a*log1pmx(u)+b*log1pmx(v):
      a*(lx+Math.log1p(b/a))+b*(ly+Math.log1p(a/b));
    return Math.min(0,deviance)+0.5*Math.log(a*q)-LOG_SQRT_2PI-stirling(a)-stirling(b)+stirling(s);
  }
  if(b>=8){
    const ratio=(b+a-0.5)*Math.log1p(a/b)-a+stirling(b+a)-stirling(b);
    return a*(lx+Math.log(b))+b*ly+ratio-logGamma(a);
  }
  return a*lx+b*ly+logGamma(a+b)-logGamma(a)-logGamma(b);
}

// DLMF 8.17.22 continued fraction evaluated by modified Lentz. Choose
// the convergent orientation by symmetry; retain the smaller tail even
// when the other has rounded to one.
export function betaLogs(a:number,b:number,x:number,y:number,lx:number,ly:number,check:Check):readonly [number,number]{
  const flip=x>(a+1)/(a+b+2);
  if(flip){[a,b]=[b,a];[x,y]=[y,x];[lx,ly]=[ly,lx];}
  const tiny=1e-300, safe=(v:number)=>Math.abs(v)<tiny?(v<0?-tiny:tiny):v;
  let c=1,d=1/safe(1-(a+b)/(a+1)*x),h=d;
  for(let i=1;i<=ITERATIONS;i++){
    check();
    const j=2*i;
    let f=(i/(a+j-1))*((b-i)/(a+j))*x;
    d=1/safe(1+f*d);c=safe(1+f/c);h*=c*d;
    f=-((a+i)/(a+j))*((a+b+i)/(a+j+1))*x;
    d=1/safe(1+f*d);c=safe(1+f/c);
    const delta=c*d;
    h*=delta;
    if(Math.abs(delta-1)<=EPS){
      if(!(h>0&&Number.isFinite(h)))return budget();
      const small=Math.min(0,betaKernel(a,b,x,y,lx,ly)+Math.log(h)-Math.log(a));
      const big=Math.log(-Math.expm1(small));
      return flip?[big,small]:[small,big];
    }
  }
  return budget();
}
