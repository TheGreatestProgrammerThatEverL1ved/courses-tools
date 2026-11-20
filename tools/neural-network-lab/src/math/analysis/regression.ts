import {fail,MathFailure} from '../contract.ts';
import type {NumericList,RealAst} from '../contract.ts';
import {ANALYSIS_LIMITS} from './values.ts';
import type {Regression} from './values.ts';

export function regressionPairs(x:NumericList,y:NumericList):readonly (readonly [number,number])[]{
  if(x.elementType!=='scalar'||y.elementType!=='scalar')fail('invalid-type','Регресія потребує числових списків або стовпців.');
  if((x.slots?.length??x.values.length)!==(y.slots?.length??y.values.length))
    fail('invalid-type','Для регресії довжини даних мають збігатися.');
  if(x.slots?.errors?.length||y.slots?.errors?.length)
    fail('domain-error','Регресія потребує даних без помилок у комірках.',{reason:'regression-cell-error'});
  const rhs=new Map(y.values.map((v,i)=>[y.slots?.positions[i]??i,v as number]));
  return x.values.flatMap((v,i)=>{const w=rhs.get(x.slots?.positions[i]??i);return w===undefined?[]:[[v as number,w] as const];});
}

type Pair = readonly [number,number];
/** Recognize affine dependence structurally, never from coincident samples. */
export function affineDegree(tree:RealAst,parameters:ReadonlySet<string>):number{
  if(!Array.isArray(tree))return typeof tree==='string'&&parameters.has(tree)?1:0;
  const [op,...args]=tree,d=args.map(v=>affineDegree(v,parameters));
  if(d.every(n=>n===0))return 0;
  if(op==='Add'||op==='Subtract'||op==='Negate'||op==='Delimiter')return Math.max(...d);
  if(op==='Multiply')return d.reduce((a,b)=>a+b,0);
  if(op==='Divide'&&d[1]===0)return d[0];
  if(op==='Power'&&args[1]===1)return d[0];
  if(op==='WithArguments')return d.at(-1)!;
  return Infinity;
}
const rankError=():never=>fail('domain-error','Дані або модель мають недостатній ранг чи погану обумовленість.',{reason:'regression-rank'});
const affineError=():never=>fail('domain-error','Числові проби не підтвердили афінність моделі регресії.',{reason:'regression-nonconvergence'});
const average=(v:readonly number[])=>v.reduce((s,n,i)=>s+(n-s)/(i+1),0);
const norm=(v:readonly number[])=>Math.sqrt(v.reduce((s,n)=>s+n*n,0));
const dot=(a:readonly number[],b:readonly number[])=>a.reduce((s,n,i)=>s+n*b[i],0);
const maxMagnitude=(v:readonly number[])=>v.reduce((s,n)=>Math.max(s,Math.abs(n)),0);

/** Scaled, reorthogonalized QR: avoid forming JᵀJ for rank testing or updates. */
function qr(columns:readonly number[][],rhs:readonly number[],check:()=>void):number[]{
  const largest=Math.max(...columns.map(norm));
  if(!Number.isFinite(largest)||largest===0)rankError();
  const q:number[][]=[],r=columns.map(()=>Array<number>(columns.length).fill(0));
  for(let j=0;j<columns.length;j++){
    check();const u=columns[j].map(n=>n/largest);
    for(let pass=0;pass<2;pass++)for(let i=0;i<j;i++){
      const t=dot(q[i],u);r[i][j]+=t;for(let k=0;k<u.length;k++)u[k]-=t*q[i][k];
    }
    const size=norm(u);if(!(size>1e-10))rankError();
    r[j][j]=size;q.push(u.map(n=>n/size));
  }
  const target=q.map(u=>dot(u,rhs)/largest);
  for(let i=target.length-1;i>=0;i--){
    for(let j=i+1;j<target.length;j++)target[i]-=r[i][j]*target[j];
    target[i]/=r[i][i];
  }
  if(!target.every(Number.isFinite))fail('nonfinite-result','Переповнення параметрів регресії.');
  return target;
}

/** Bounded finite-difference check of the actual loss, not the always
 * nonnegative Gauss–Newton curvature JᵀJ. Work is charged by loss(). */
function minimumEvidence(p:readonly number[],center:number,loss:(p:readonly number[])=>number):boolean{
  if(!Number.isFinite(center))return false;
  const steps=p.map(v=>2**-12*Math.max(1,Math.abs(v)));
  let scale=center;
  const probe=(i:number,sign:number,j?:number)=>{
    const q=p.slice();q[i]+=sign*steps[i];if(j!==undefined)q[j]+=sign*steps[j];
    const value=loss(q);scale=Math.max(scale,value);
    return value;
  };
  const second=(i:number,j?:number)=>{
    const hi=probe(i,1,j),lo=probe(i,-1,j);
    if(!Number.isFinite(hi)||!Number.isFinite(lo)
      ||Math.min(hi,lo)<center-64*Number.EPSILON*Math.max(center,hi,lo))return NaN;
    return (hi-center)+(lo-center);
  };
  const diagonal=p.map((_,i)=>second(i));
  if(diagonal.some(v=>!(v>0)))return false;
  const h=p.map((_,i)=>p.slice(0,i+1).map((_,j)=>i===j?diagonal[i]:(second(i,j)-diagonal[i]-diagonal[j])/2));
  const slack=128*Number.EPSILON*scale;
  // Cholesky pivots fail closed on negative or unresolved curvature, including
  // saddles whose coordinate-axis curvatures are all positive.
  for(let i=0;i<h.length;i++)for(let j=0;j<=i;j++){
    const value=h[i][j]-h[i].slice(0,j).reduce((s,v,k)=>s+v*h[j][k],0);
    if(!Number.isFinite(value)||i===j&&!(value>slack))return false;
    h[i][j]=i===j?Math.sqrt(value):value/h[j][j];
  }
  return true;
}

export function regress(pairs:readonly Pair[],names:readonly string[],model:(x:number,p:readonly number[])=>number,
  linear:boolean,check:()=>void):Regression{
  const n=names.length;
  if(!n||n>ANALYSIS_LIMITS.fitParameters||pairs.length>ANALYSIS_LIMITS.fitSamples)
    fail('operation-budget','Перевищено ліміт параметрів або даних регресії.');
  if(pairs.length<Math.max(2,n))rankError();
  const ys=pairs.map(p=>p[1]),centered=ys.map(y=>y-ys[0]);
  // Subtract a common offset before scaling: division of neighboring large
  // values can erase or distort their small but representable variation.
  const variation=centered.every(Number.isFinite)?centered:ys,responseScale=maxMagnitude(variation);
  const scaledResponse=responseScale?variation.map(y=>y/responseScale):variation,mean=average(scaledResponse);
  const scaledSst=scaledResponse.reduce((s,y)=>s+(y-mean)**2,0);
  let evaluations=0;
  const run=(p:readonly number[])=>pairs.map(([x])=>{
    check();if(++evaluations>500_000)fail('operation-budget','Вичерпано бюджет оцінок регресії.');
    return model(x,p);
  });
  const residual=(values:readonly number[])=>ys.map((y,i)=>y-values[i]);
  const zero=Array<number>(n).fill(0);
  let p:number[],predictions:number[];
  if(linear){
    const base=run(zero),columns=names.map((_,i)=>run(zero.map((_,j)=>i===j?1:0)).map((v,j)=>v-base[j]));
    p=qr(columns,residual(base),check);
    const agree=(observed:number,expected:number,scale:number)=>{
      if(!Number.isFinite(observed)||!Number.isFinite(expected)||
        Math.abs(observed-expected)>64*Number.EPSILON*Math.max(scale,Math.abs(observed),Math.abs(expected)))affineError();
    };
    // Structural affinity does not guarantee that the evaluated 0/1
    // differences survive rounding. Independently double each basis
    // displacement, and verify their superposition at the fitted point.
    for(let i=0;i<n;i++){
      let probe:number[];
      try{probe=run(zero.map((_,j)=>i===j?2:0));}
      catch(e){if(e instanceof MathFailure&&['domain-error','nonfinite-result'].includes(e.diagnostic.code))affineError();throw e;}
      // The intercept is not evidence of accuracy in a small displacement.
      probe.forEach((v,j)=>agree(v-base[j],2*columns[i][j],0));
    }
    predictions=run(p);
    // A zero residual is an exact optimal loss for the evaluated model.
    // Do not require its rounded expression to match an extrapolation.
    if(!predictions.every((value,i)=>value===ys[i]))predictions.forEach((v,j)=>{
      let expected=0,scale=0;
      for(let i=0;i<n;i++){
        const term=p[i]*columns[i][j];
        expected+=term;scale=Math.max(scale,Math.abs(term));
      }
      agree(v-base[j],expected,scale);
    });
  }else{
    if(scaledSst===0)fail('domain-error','Нелінійна регресія не підтримує сталий відгук.',{reason:'regression-constant-response'});
    p=names.map(()=>1);
    let r=residual(run(p)),error=norm(r),lambda=1e-3,converged=false;
    const jacobian=()=>p.map((v,i)=>{
      const step=2**-19*Math.max(1,Math.abs(v)),hi=p.slice(),lo=p.slice();hi[i]+=step;lo[i]-=step;
      const plus=run(hi),minus=run(lo);return plus.map((x,j)=>(x-minus[j])/(2*step));
    });
    for(let step=0;step<ANALYSIS_LIMITS.fitIterations;step++){
      check();const j=jacobian();
      let undamped:number[];
      try{undamped=qr(j,r,check);}catch(e){
        if(step>0&&e instanceof MathFailure&&e.diagnostic.reason==='regression-rank')
          fail('domain-error','Пошук не зійшовся: модель втратила чисельний ранг під час ітерацій.',{reason:'regression-nonconvergence'});
        throw e;
      }
      if(norm(undamped)<=1e-9*(1+norm(p))){
        try{
          converged=minimumEvidence(p,dot(r,r),q=>{const residuals=residual(run(q));return dot(residuals,residuals);});
        }catch(e){if(!(e instanceof MathFailure)||!['domain-error','nonfinite-result'].includes(e.diagnostic.code))throw e;}
        break;
      }
      const scale=Math.max(...j.map(norm));
      const delta=qr(j.map((column,k)=>[...column,...p.map((_,i)=>k===i?Math.sqrt(lambda)*scale:0)]),[...r,...zero],check);
      const candidate=p.map((v,i)=>v+delta[i]);
      try{
        const next=residual(run(candidate)),loss=norm(next);
        if(Number.isFinite(loss)&&loss<error){p=candidate;r=next;error=loss;lambda=Math.max(1e-12,lambda/4);continue;}
      }catch(e){if(!(e instanceof MathFailure)||!['domain-error','nonfinite-result'].includes(e.diagnostic.code))throw e;}
      lambda*=8;if(lambda>1e12)break;
    }
    if(!converged)fail('domain-error','Нелінійний підбір не зійшовся в межах бюджету.',{reason:'regression-nonconvergence'});
    predictions=run(p);
  }
  // Form sums of dimensionless squares, then restore only the required
  // scales. SSE/SST can be finite even when both raw sums would round to zero.
  const residuals=residual(predictions),residualScale=maxMagnitude(residuals);
  const scaledSse=residualScale?residuals.reduce((sum,r)=>sum+(r/residualScale)**2,0):0;
  const rmse=residualScale*Math.sqrt(scaledSse/pairs.length);
  const rSquared=scaledSst===0?null:1-((residualScale/responseScale)*Math.sqrt(scaledSse/scaledSst))**2;
  if(!Number.isFinite(scaledSst)||!Number.isFinite(rmse)||rSquared!==null&&!Number.isFinite(rSquared))fail('nonfinite-result','Показники якості не є скінченними.');
  return {kind:'regression',method:linear?'linear':'nonlinear',parameters:names.map((name,i)=>({name,value:p[i]})),residuals,rmse,rSquared};
}
