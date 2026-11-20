import {fail,MathFailure} from '../contract.ts';
import type {Measurement} from './values.ts';
import {ANALYSIS_LIMITS} from './values.ts';

const tolerance=1e-10;
const guardFraction=Math.SQRT2-1,simpsonNodes=[0,1/4,1/2,3/4,1];
const guardWeights=simpsonNodes.map((u,i)=>simpsonNodes.reduce((w,v,j)=>i===j?w:w*(guardFraction-v)/(u-v),1));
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
    try{return f(x);}catch(e){
      if(e instanceof MathFailure&&['domain-error','nonfinite-result'].includes(e.diagnostic.code))
        fail('domain-error','Підінтегральний вираз не визначено: можливий полюс.',{reason:'integral-domain'});
      throw e;
    }
  };
  const finite=(left:number,right:number,eps:number,resplit=true):[number,number]=>{
    const mid=(x:number,y:number)=>x/2+y/2;
    const weight=(l:number,r:number,u:number,v:number,w:number)=>(r-l)*(u/6+2*(v/3)+w/6);
    const m=mid(left,right),u=at(left),v=at(m),w=at(right),whole=weight(left,right,u,v,w);
    const visit=(l:number,r:number,c:number,u:number,v:number,w:number,s:number,budget:number,depth:number):[number,number]=>{
      const p=mid(l,c),q=mid(c,r);
      if(p===l||p===c||q===c||q===r||!Number.isFinite(s)||depth>26)
        fail('domain-error','Не вдалося встановити збіжність інтеграла в межах точності.',{reason:'integral-nonconvergence'});
      const fp=at(p),fq=at(q),sl=weight(l,c,u,fp,v),sr=weight(c,r,v,fq,w),sum=sl+sr,delta=sum-s,err=Math.abs(delta)/15;
      if(err<=budget){
        if(depth===0){
          // The first five samples all fall on a dyadic grid. If they
          // agree, independently probe off the grid before accepting a
          // whole interval; if needed, rerun from a non-dyadic split.
          const span=r-l,x=l+span*guardFraction,ys=[u,fp,v,fq,w];
          const observed=at(x),predicted=ys.reduce((total,y,i)=>total+guardWeights[i]*y,0);
          if(!(Math.abs(observed-predicted)<=4*(budget/span)+64*Number.EPSILON*Math.max(Math.abs(observed),...ys.map(Math.abs)))){
            if(!resplit||!(l<x&&x<r))fail('domain-error','Незалежний семпл не підтвердив точність квадратури.',{reason:'integral-nonconvergence'});
            const [vl,el]=finite(l,x,eps/2,false),[vr,er]=finite(x,r,eps/2,false);
            return [vl+vr,el+er];
          }
        }
        const value=sum+delta/15;
        return [value,err+16*Number.EPSILON*Math.max(Math.abs(sum),Math.abs(s))];
      }
      const [vl,el]=visit(l,c,p,u,fp,v,sl,budget/2,depth+1),[vr,er]=visit(c,r,q,v,fq,w,sr,budget/2,depth+1);
      return [vl+vr,el+er];
    };
    return visit(left,right,m,u,v,w,whole,eps,0);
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
