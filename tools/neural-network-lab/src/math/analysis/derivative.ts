import {fail,MathFailure} from '../contract.ts';
import type {RealAst} from '../contract.ts';

/** Exact chain/product rules for the supported differentiable AST subset.
 * Keep the original function as a separate domain check at the probe point. */
export function symbolicDerivative(tree:RealAst,parameter:string,charge:()=>void):RealAst|undefined{
  function walk(node:RealAst):RealAst|undefined{
    charge();if(!Array.isArray(node))return node===parameter?1:0;
    const [op,...args]=node;
    const unary=(outer:RealAst):RealAst|undefined=>{const d=walk(args[0]);return d===undefined?undefined:['Multiply',outer,d];};
    switch(op){
      case 'Delimiter':return walk(args[0]);
      case 'WithArguments':return walk(args.at(-1)!);
      case 'Add':case 'Subtract':case 'Negate':{
        const ds=args.map(walk);return ds.some(d=>d===undefined)?undefined:[op,...ds as RealAst[]];
      }
      case 'Multiply':{
        // Bound expansion of n-ary products; numeric fallback handles long products.
        if(args.length>16)return;
        const ds=args.map(walk);
        return ds.some(d=>d===undefined)?undefined:['Add',...ds.map((d,i)=>['Multiply',...args.map((v,j)=>j===i?d!:v)] as RealAst)];
      }
      case 'Divide':{
        const [u,v]=args,a=walk(u),b=walk(v);
        return a===undefined||b===undefined?undefined:['Divide',['Subtract',['Multiply',a,v],['Multiply',u,b]],['Power',v,2]];
      }
      case 'Power':{
        const [u,n]=args;
        if(typeof n!=='number'||!Number.isSafeInteger(n))return;
        if(n===0)return 0;
        if(n===1)return walk(u);
        return unary(['Multiply',n,['Power',u,n-1]]);
      }
      case 'Sqrt':return unary(['Divide',.5,['Sqrt',args[0]]]);
      case 'Sin':return unary(['Cos',args[0]]);
      case 'Cos':return unary(['Negate',['Sin',args[0]]]);
      case 'Tan':return unary(['Divide',1,['Power',['Cos',args[0]],2]]);
      case 'Exp':return unary(['Exp',args[0]]);
      case 'Ln':return unary(['Divide',1,args[0]]);
      case 'Abs':{
        if(args[0]!==parameter)return;
        const d=walk(args[0]);
        return d===undefined?undefined:['Which',['Greater',args[0],0],d,['Less',args[0],0],['Negate',d]];
      }
    }
  }
  return walk(tree);
}

/** Expanded binders are fresh; replacement cannot capture an authored symbol. */
export function substituteLocal(tree:RealAst,name:string,value:RealAst,charge:()=>void):RealAst{
  charge();
  if(!Array.isArray(tree))return tree===name?value:tree;
  return [tree[0],...(tree as readonly RealAst[]).slice(1).map(t=>substituteLocal(t,name,value,charge))] as RealAst;
}

export function derivative(f:(x:number)=>number,x:number,symbolic?:()=>number):number{
  const y=f(x);
  let before:number|undefined,previousGap=Infinity,contractions=0;
  const start=Math.max(1,Math.abs(x))*2**-10;
  for(let i=0;i<13;i++){
    const h=start/2**i,m=x-h,p=x+h,m2=x-h/2,p2=x+h/2;
    if(!(m<m2&&m2<x&&x<p2&&p2<p))break;
    try{
      const ym=f(m),yp=f(p),ym2=f(m2),yp2=f(p2);
      const l=(y-ym)/(x-m),r=(yp-y)/(p-x),l2=(y-ym2)/(x-m2),r2=(yp2-y)/(p2-x);
      const left=2*l2-l,right=2*r2-r,estimate=left/2+right/2,eps=2e-7*Math.max(1,Math.abs(estimate));
      const gap=Math.abs(left-right),roundoff=(16*Number.EPSILON*Math.max(Math.abs(y),Math.abs(ym),Math.abs(yp),Math.abs(ym2),Math.abs(yp2)))/Math.min(x-m2,p2-x);
      const agreement=2e-7*Math.max(Math.abs(left),Math.abs(right))+roundoff;
      // An absolute slope floor would hide a small but stable corner. A
      // near-zero smooth slope may instead show continued truncation decay.
      contractions=Number.isFinite(previousGap)&&gap<previousGap&&gap<=previousGap/2?contractions+1:0;
      previousGap=gap;
      if(Number.isFinite(estimate)&&gap<=eps&&(gap<=agreement||i===12&&contractions>=3)
        &&before!==undefined&&Math.abs(estimate-before)<=eps){
        if(!symbolic)return estimate;
        const exact=symbolic();
        if(Math.abs(exact-estimate)<=eps)return exact;
      }
      before=estimate;
    }catch(e){
      if(!(e instanceof MathFailure)||!['domain-error','nonfinite-result'].includes(e.diagnostic.code))throw e;
      before=undefined;previousGap=Infinity;contractions=0;
    }
  }
  return fail('domain-error','Не підтверджено скінченну двосторонню похідну.',{reason:'derivative-undefined'});
}
