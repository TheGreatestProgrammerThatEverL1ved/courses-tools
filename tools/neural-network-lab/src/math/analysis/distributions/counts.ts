import {betaKernel,betaLogs,budget,gammaKernel,gammaLogs,Sum,unit,type Check} from './special.ts';

export type Tails=readonly [cdf:number,sf:number];
const SMALL_BINOMIAL=32;
const MAX_COUNT=Number.MAX_SAFE_INTEGER;

function smallBinomialPdf(n:number,p:number,k:number):number{
  let choose=1;
  for(let i=1;i<=Math.min(k,n-k);i++)choose=choose*(n-i+1)/i;
  const success=p**k,failure=(1-p)**(n-k);
  return success>=2**-1022&&failure>=2**-1022?choose*success*failure:
    Math.exp(Math.log(choose)+k*Math.log(p)+(n-k)*Math.log1p(-p));
}

export function binomialPdf(n:number,p:number,k:number):number{
  if(k<0||k>n||!Number.isInteger(k))return 0;
  if(p===0||n===0)return k===0?1:0;
  if(p===1)return k===n?1:0;
  if(n<=SMALL_BINOMIAL)return smallBinomialPdf(n,p,k);
  if(k===0)return Math.exp(n*Math.log1p(-p));
  if(k===n)return p**n;
  return Math.exp(betaKernel(k,n-k,p,1-p,Math.log(p),Math.log1p(-p))+Math.log(n/k/(n-k)));
}

export function binomialTails(n:number,p:number,x:number,check:Check):Tails{
  const k=Math.floor(x);
  if(k<0)return [0,1];
  if(k>=n||p===0)return [1,0];
  if(p===1)return [0,1];
  if(p===0.5&&2*k===n-1)return [0.5,0.5];
  if(n<=SMALL_BINOMIAL){
    const l=new Sum(),r=new Sum();
    for(let i=0;i<=n;i++){
      check();
      (i<=k?l:r).add(smallBinomialPdf(n,p,i));
    }
    return l.value<=r.value?[l.value,1-l.value]:[1-r.value,r.value];
  }
  if(k===0){
    const log=n*Math.log1p(-p);
    return [Math.exp(log),-Math.expm1(log)];
  }
  if(k===n-1){
    const log=n*Math.log(p);
    return [-Math.expm1(log),Math.exp(log)];
  }
  const [s,c]=betaLogs(k+1,n-k,p,1-p,Math.log(p),Math.log1p(-p),check);
  return [Math.exp(c),Math.exp(s)];
}

export function poissonPdf(mean:number,k:number):number{
  if(!Number.isInteger(k)||k<0)return 0;
  if(k===0)return Math.exp(-mean);
  return Math.exp(gammaKernel(k,mean)-Math.log(k));
}

export function poissonTails(mean:number,x:number,check:Check):Tails{
  if(x<0)return [0,1];
  if(x===Infinity)return [1,0];
  const k=Math.floor(x);
  if(k===0)return [Math.exp(-mean),-Math.expm1(-mean)];
  // Poisson CDF = Q(k+1, mean), SF = P(k+1, mean).
  const [s,c]=gammaLogs(k+1,mean,check);
  return [Math.exp(c),Math.exp(s)];
}

export function geometricPdf(p:number,x:number):number{
  if(p===0)return x===Infinity?1:0;
  if(!Number.isInteger(x)||x<1)return 0;
  if(x===1)return p;
  return p*Math.exp((x-1)*Math.log1p(-p));
}

export function geometricTails(p:number,x:number):Tails{
  if(x===Infinity)return [1,0];
  if(x<1||p===0)return [0,1];
  if(p===1)return [1,0];
  if(x<2)return [p,1-p];
  const k=Math.floor(x),q=1-p,log=k*Math.log1p(-p);
  const sf=1-q===p?q**k:Math.exp(log);
  return [sf<=0.5?1-sf:-Math.expm1(log),sf];
}

export function geometricInterval(p:number,l:number,r:number):number{
  if(p===0)return r===Infinity?1:0;
  if(p===1)return l<=1&&r>=1?1:0;
  const first=Math.max(1,Math.ceil(l)),last=Math.floor(r);
  if(first>last||first===Infinity)return 0;
  if(first===last)return geometricPdf(p,first);
  const log=Math.log1p(-p);
  return Math.exp((first-1)*log)*-Math.expm1((last-first+1)*log);
}

export function integerQuantile(
  minimum:number,maximum:number,guess:number,at:(k:number)=>Tails,pdf:(k:number)=>number,p:number,check:Check,
):number{
  maximum=Math.min(maximum,MAX_COUNT);
  const origin=Math.max(minimum,Math.min(maximum,guess));
  let lo=minimum,hi=origin;
  const has=(k:number)=>{
    check();
    const [cdf,sf]=at(k);
    // An observable jump includes its published CDF. If the mass is
    // comparable to rounding, use the smaller tail to resolve plateaus.
    if(p<=0.5)return cdf>=p;
    return cdf>p||(cdf===p&&(sf<=1-p||pdf(k)>4*Number.EPSILON));
  };
  // Bracket by moving 1, 2, 4, ... away from the initial guess in the
  // required direction. A good count estimate needs only a few tail calls.
  if(has(hi)){
    for(let step=1;hi>minimum;step*=2){
      const k=Math.max(minimum,origin-step);
      if(!has(k)){lo=k+1;break;}
      hi=k;
    }
  }else{
    lo=hi+1;
    for(let step=1;;step*=2){
      if(hi===maximum)return budget();
      hi=Math.min(origin+step,maximum);
      if(has(hi))break;
      lo=hi+1;
    }
  }
  while(lo<hi){
    const mid=lo+Math.floor((hi-lo)/2);
    if(has(mid))hi=mid;else lo=mid+1;
  }
  return lo;
}

export function countInterval(l:number,r:number,pdf:(x:number)=>number,at:(x:number)=>Tails,check:Check):number{
  const first=Math.max(0,Math.ceil(l)),last=Math.floor(r);
  if(first>last||first===Infinity||last<0)return 0;
  if(first===last)return pdf(first);
  if(last<=MAX_COUNT&&last-first<=32){
    const sum=new Sum();
    for(let k=first;k<=last;k++){check();sum.add(pdf(k));}
    return unit(sum.value);
  }
  const [c0,s0]=at(first-1),[c1,s1]=at(last);
  return unit(c1<=s0?c1-c0:s0-s1);
}
