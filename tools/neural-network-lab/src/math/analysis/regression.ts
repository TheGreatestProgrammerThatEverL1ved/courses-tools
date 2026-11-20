import {fail,MathFailure} from '../contract.ts';
import type {NumericList,RealAst} from '../contract.ts';
import {ANALYSIS_LIMITS} from './values.ts';
import type {Regression} from './values.ts';

export function regressionPairs(x:NumericList,y:NumericList):readonly (readonly [number,number])[]{
  if(x.elementType!=='scalar'||y.elementType!=='scalar')fail('invalid-type','Регресія потребує числових списків або стовпців.');
  if((x.slots?.length??x.values.length)!==(y.slots?.length??y.values.length))
    fail('invalid-type','Для регресії довжини даних мають збігатися.');
  if(x.slots?.errors?.length||y.slots?.errors?.length)fail('domain-error','Регресія потребує даних без помилок у комірках.');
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
const average=(v:readonly number[])=>v.reduce((s,n,i)=>s+(n-s)/(i+1),0);
const norm=(v:readonly number[])=>Math.sqrt(v.reduce((s,n)=>s+n*n,0));
const dot=(a:readonly number[],b:readonly number[])=>a.reduce((s,n,i)=>s+n*b[i],0);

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

export function regress(pairs:readonly Pair[],names:readonly string[],model:(x:number,p:readonly number[])=>number,
  linear:boolean,check:()=>void):Regression{
  const n=names.length;
  if(!n||n>ANALYSIS_LIMITS.fitParameters||pairs.length>ANALYSIS_LIMITS.fitSamples)
    fail('operation-budget','Перевищено ліміт параметрів або даних регресії.');
  if(pairs.length<Math.max(2,n))rankError();
  const ys=pairs.map(p=>p[1]),mean=average(ys),sst=ys.reduce((s,y)=>s+(y-mean)**2,0);
  let evaluations=0;
  const run=(p:readonly number[])=>pairs.map(([x])=>{
    check();if(++evaluations>500_000)fail('operation-budget','Вичерпано бюджет оцінок регресії.');
    return model(x,p);
  });
  const residual=(values:readonly number[])=>ys.map((y,i)=>y-values[i]);
  const zero=Array<number>(n).fill(0);
  let p:number[];
  if(linear){
    const base=run(zero),columns=names.map((_,i)=>run(zero.map((_,j)=>i===j?1:0)).map((v,j)=>v-base[j]));
    p=qr(columns,residual(base),check);
  }else{
    if(sst===0)fail('domain-error','Нелінійна регресія не підтримує сталий відгук.',{reason:'regression-constant-response'});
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
      if(norm(undamped)<=1e-9*(1+norm(p))){converged=true;break;}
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
  }
  const residuals=residual(run(p)),sse=dot(residuals,residuals),rmse=Math.sqrt(sse/pairs.length),rSquared=sst===0?null:1-sse/sst;
  if(!Number.isFinite(sst)||!Number.isFinite(rmse)||rSquared!==null&&!Number.isFinite(rSquared))fail('nonfinite-result','Показники якості не є скінченними.');
  return {kind:'regression',method:linear?'linear':'nonlinear',parameters:names.map((name,i)=>({name,value:p[i]})),residuals,rmse,rSquared};
}
