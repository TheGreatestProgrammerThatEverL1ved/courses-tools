import {fail,MathFailure} from '../contract.ts';
import type {Measurement} from './values.ts';
import {ANALYSIS_LIMITS} from './values.ts';

const tolerance=1e-10;
const guardFraction=Math.SQRT2-1,grid=Array.from({length:9},(_,i)=>i/8);
const guardWeights=grid.map((u,i)=>grid.reduce((w,v,j)=>i===j?w:w*(guardFraction-v)/(u-v),1));
// Nine-node closed Newton–Cotes (degree nine) minus extrapolated Boole
// (degree seven), per unit span. Their difference is a scaled eighth difference.
const areaCorrectionWeights=[1,-8,28,-56,70,-56,28,-8,1].map(coefficient=>-16*coefficient/4725);
type Five=[number,number,number,number,number];
export function integrate(f:(x:number)=>number,a:number,b:number,check:()=>void):Measurement{
  if(a===b){
    if(!Number.isFinite(a))fail('domain-error','Однакові нескінченні межі не задають інтеграл.');
    return {kind:'measurement',value:0,error:0};
  }
  const sign=a<b?1:-1;
  if(sign<0)[a,b]=[b,a];
  const improper=!Number.isFinite(a)||!Number.isFinite(b);
  let samples=0;
  const at=(x:number)=>{
    check();
    if(++samples>ANALYSIS_LIMITS.evaluations){
      if(improper)fail('domain-error','Збіжність нескінченного інтеграла не підтверджено в межах бюджету оцінок.',{reason:'integral-nonconvergence'});
      fail('operation-budget','Вичерпано бюджет оцінок інтеграла.',{reason:'integral-budget'});
    }
    let value:number;
    try{value=f(x);}catch(e){
      if(e instanceof MathFailure&&['domain-error','nonfinite-result'].includes(e.diagnostic.code))
        fail('domain-error','Підінтегральний вираз не визначено: можливий полюс.',{reason:'integral-domain'});
      throw e;
    }
    if(!Number.isFinite(value))
      fail('domain-error','Підінтегральний вираз не визначено: можливий полюс.',{reason:'integral-domain'});
    return value;
  };
  const finite=(left:number,right:number,eps:number):[number,number]=>{
    const mid=(x:number,y:number)=>x/2+y/2;
    const nonconvergence=()=>fail('domain-error','Не вдалося встановити збіжність інтеграла в межах точності.',{reason:'integral-nonconvergence'});
    // Boole's rule is Richardson-corrected Simpson on these five nodes.
    // Compare two such estimates (order six), rather than budgeting the
    // lower-order Simpson correction and exhausting the sample budget.
    const weight=(span:number,[a,b,c,d,e]:Five)=>span*((7/90)*a+(32/90)*b+(12/90)*c+(32/90)*d+(7/90)*e);
    const visit=([l,p,c,q,r]:Five,[fl,fp,fc,fq,fr]:Five,s:number,budget:number,depth:number):[number,number]=>{
      if(!Number.isFinite(s)||depth>26)nonconvergence();
      const t=mid(l,p),u=mid(p,c),v=mid(c,q),w=mid(q,r);
      if(!(l<t&&t<p&&p<u&&u<c&&c<v&&v<q&&q<w&&w<r))
        nonconvergence();
      const ft=at(t),fu=at(u),fv=at(v),fw=at(w);
      const yl:Five=[fl,ft,fp,fu,fc],yr:Five=[fc,fv,fq,fw,fr];
      // Halving the width reduces the leading composite error by 2^6.
      const sl=weight(c-l,yl),sr=weight(r-c,yr),sum=sl+sr,delta=sum-s,booleError=Math.abs(delta)/63;
      const span=r-l,ys=[fl,ft,fp,fu,fc,fv,fq,fw,fr];
      // The signed Boole differences can cancel across different orders.
      // Separately test the eighth difference, which detects what that
      // comparison can miss without adding another function evaluation.
      const correction=span*ys.reduce((total,y,i)=>total+areaCorrectionWeights[i]*(y-fc),0);
      const areaError=Math.max(booleError,Math.abs(correction));
      if(areaError<=budget){
        // Area estimates can still alias on the same dyadic grid. Test every
        // candidate leaf off that grid against the nine-node interpolant.
        const x=l+span*guardFraction;
        if(!(u<x&&x<c))nonconvergence();
        const observed=at(x);
        // The weights sum to one; form differences to avoid subtracting
        // two rounded interpolant-sized values on nearly flat panels.
        const residual=Math.abs(ys.reduce((total,y,i)=>total+guardWeights[i]*(observed-y),0));
        const scale=Math.max(Math.abs(observed),...ys.map(Math.abs));
        // Scale the point residual to an area indicator, less an
        // allowance for Float64 noise. This is not a pointwise bound.
        const guardError=(span/4)*Math.max(0,residual-64*Number.EPSILON*scale);
        const localError=Math.max(areaError,guardError);
        // Report the discounted guard allowance in area units as well.
        if(localError<=budget)
          return [sum+delta/63+correction,localError+(16*Number.EPSILON*scale)*span];
      }
      // Any area or guard rejection uses the same refinement. Child
      // budgets sum to the parent's budget and neither cap is reset.
      const [vl,el]=visit([l,t,p,u,c],yl,sl,budget/2,depth+1),[vr,er]=visit([c,v,q,w,r],yr,sr,budget/2,depth+1);
      const value=vl+vr;
      return [value,el+er+Number.EPSILON*Math.abs(value)];
    };
    const c=mid(left,right),p=mid(left,c),q=mid(c,right);
    const fl=at(left),fc=at(c),fr=at(right);
    if(!(left<p&&p<c&&c<q&&q<right))nonconvergence();
    const ys:Five=[fl,at(p),fc,at(q),fr];
    return visit([left,p,c,q,right],ys,weight(right-left,ys),eps,0);
  };
  // Convergence of the two tails is checked separately; antisymmetry cannot
  // turn a divergent improper integral into a principal value.
  const tail=(edge:number,direction:number,eps:number):[number,number]=>{
    let value=0,error=0,last=Infinity,streak=0,from=edge,remaining=0,tailError=0;
    for(let k=0;k<28;k++){
      const to=edge+direction*2**k;
      const [area,err]=finite(Math.min(from,to),Math.max(from,to),eps/(4*(k+1)**2));
      // Require observed contractions, not a plateau of unobserved mass
      // (e.g. a function with a delayed onset). This is still only evidence
      // from bounded quadrature and probes, not a convergence proof.
      const magnitude=Math.abs(area)+err;
      if(Number.isFinite(last)&&magnitude<last&&magnitude<=last/2)streak++;else streak=0;
      value+=area;error+=err;
      if((streak>=4||remaining)&&magnitude<=eps/4){
        // Check against cancellation and require two more shells after
        // the first plausible candidate, within the same sample budget.
        const span=to-from;
        const samples=[from,from+span/4,from+span/2,from+3*span/4,to].map(x=>Math.abs(at(x)));
        const bound=Math.max(...samples)*Math.abs(span);
        if(bound<=eps){
          if(!remaining){remaining=2;tailError=Math.max(magnitude,bound);}
          else{
            tailError=Math.max(tailError,magnitude,bound);
            if(--remaining===0)return [value,error+tailError];
          }
        }else remaining=0;
      }else remaining=0;
      from=to;last=magnitude;
    }
    return fail('domain-error','Нескінченний хвіст не підтвердив збіжність.',{reason:'integral-nonconvergence'});
  };
  const [value,error]=Number.isFinite(a)&&Number.isFinite(b)?finite(a,b,tolerance)
    :Number.isFinite(a)?tail(a,1,tolerance):Number.isFinite(b)?tail(b,-1,tolerance):(()=>{
      const [u,e]=tail(0,-1,tolerance/2),[v,f]=tail(0,1,tolerance/2);return [u+v,e+f];
    })();
  if(!Number.isFinite(value)||!Number.isFinite(error))fail('nonfinite-result','Інтеграл не є скінченним.');
  return {kind:'measurement',value:sign*value,error};
}
