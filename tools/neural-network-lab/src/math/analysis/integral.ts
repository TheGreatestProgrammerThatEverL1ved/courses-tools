import {fail,MathFailure} from '../contract.ts';
import type {Measurement} from './values.ts';
import {ANALYSIS_LIMITS} from './values.ts';

const tolerance=1e-10;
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
  const finite=(left:number,right:number,eps:number):[number,number]=>{
    const mid=(x:number,y:number)=>x/2+y/2;
    const weight=(l:number,r:number,u:number,v:number,w:number)=>(r-l)*(u/6+2*(v/3)+w/6);
    const m=mid(left,right),u=at(left),v=at(m),w=at(right),whole=weight(left,right,u,v,w);
    const visit=(l:number,r:number,c:number,u:number,v:number,w:number,s:number,budget:number,depth:number):[number,number]=>{
      const p=mid(l,c),q=mid(c,r);
      if(p===l||p===c||q===c||q===r||!Number.isFinite(s)||depth>26)
        fail('domain-error','Не вдалося встановити збіжність інтеграла в межах точності.',{reason:'integral-nonconvergence'});
      const fp=at(p),fq=at(q),sl=weight(l,c,u,fp,v),sr=weight(c,r,v,fq,w),sum=sl+sr,delta=sum-s,err=Math.abs(delta)/15;
      if(err<=budget){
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
    let value=0,error=0,last=Infinity,streak=0,from=edge;
    for(let k=0;k<28;k++){
      const to=edge+direction*2**k;
      const [area,err]=finite(Math.min(from,to),Math.max(from,to),eps/(4*(k+1)**2));
      // Test absolute area as well, so oscillations do not fake a small tail.
      const magnitude=Math.abs(area)+err;
      if(magnitude<=last/2)streak++;else streak=0;
      value+=area;error+=err;
      if(streak>=4&&magnitude<=eps/4){
        // Check magnitude throughout the last shell against cancellation.
        const span=to-from;
        const samples=[from,from+span/4,from+span/2,from+3*span/4,to].map(x=>Math.abs(at(x)));
        if(Math.max(...samples)*Math.abs(span)<=eps)return [value,error+Math.max(magnitude,Math.max(...samples)*Math.abs(span))];
      }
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
