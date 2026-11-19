import type {RealAst,Limits} from '../contract.ts';
import {MathFailure} from '../contract.ts';
import {validateRealAst} from '../engine-adapter.ts';
/** Internal smooth residual derivative for stationary implicit points. It is
 * bounded raw AST construction, not a new authored differentiation syntax.
 * Original operations remain domain checks; unsupported/nonsmooth forms are
 * refused rather than receiving a guessed numerical derivative. */
export function implicitDerivative(ast:RealAst,symbol:'x'|'y',limits:Limits):RealAst{
 let visited=0;const deadline=performance.now()+limits.maxTimeMs;
 const walk=(node:RealAst):RealAst=>{
  if(++visited>limits.maxNodes||performance.now()>deadline)throw new MathFailure('operation-budget','Вичерпано бюджет стаціонарного residual.');
  if(typeof node==='number'||typeof node==='object'&&!Array.isArray(node))return 0;
  if(typeof node==='string')return node===symbol?1:0;
  const [op,...args]=node,u=args[0],v=args[1],d=()=>walk(u),mul=(...values:RealAst[]):RealAst=>['Multiply',...values],pow=(value:RealAst,power:RealAst):RealAst=>['Power',value,power],div=(a:RealAst,b:RealAst):RealAst=>['Divide',a,b];
  if(op==='Add'||op==='Subtract'||op==='Negate')return [op,...args.map(walk)];
  if(op==='Delimiter'||op==='identity')return d();
  if(op==='WithArguments')return ['WithArguments',...args.slice(0,-1),walk(args.at(-1)!)];
  if(op==='Restrict')return ['WithArguments',node,d()];
  if(op==='Which')return ['Which',...args.map((a,i)=>i%2===0?a:walk(a))];
  if(op==='Multiply'){
   if(args.length*args.length>limits.maxNodes)throw new MathFailure('node-budget','Добуток перевищує бюджет стаціонарного residual.');
   return ['Add',...args.map((a,i)=>mul(...args.map((b,j)=>j===i?walk(a):b)))];
  }
  if(op==='Divide')return div(['Subtract',mul(d(),v),mul(u,walk(v))],pow(v,2));
  if(op==='Power'){
   if(typeof v==='number'&&Number.isSafeInteger(v)){if(v===0)return 0;if(v===1)return d();return mul(v,pow(u,v-1),d());}
   return mul(node,['Add',mul(walk(v),['Ln',u]),div(mul(v,d()),u)]);
  }
  if(op==='Sqrt')return div(d(),mul(2,node));
  if(op==='Root'&&typeof v==='number'&&Number.isSafeInteger(v)&&v!==0)return div(d(),mul(v,pow(node,v-1)));
  if(op==='Sin')return mul(['Cos',u],d());
  if(op==='Cos')return mul(['Negate',['Sin',u]],d());
  if(op==='Tan')return div(d(),pow(['Cos',u],2));
  if(op==='Cot')return ['Negate',div(d(),pow(['Sin',u],2))];
  if(op==='Sec')return mul(node,['Tan',u],d());
  if(op==='Csc')return ['Negate',mul(node,['Cot',u],d())];
  if(op==='Exp')return mul(node,d());
  if(op==='Ln')return div(d(),u);
  if(op==='Log'&&args.length===1)return div(d(),mul(u,['Ln',10]));
  if(op==='Log'&&args.length===2)return walk(div(['Ln',u],['Ln',v]));
  if(op==='Sinh')return mul(['Cosh',u],d());
  if(op==='Cosh')return mul(['Sinh',u],d());
  if(op==='Tanh')return div(d(),pow(['Cosh',u],2));
  if(op==='Coth')return ['Negate',div(d(),pow(['Sinh',u],2))];
  if(op==='Sech')return ['Negate',mul(node,['Tanh',u],d())];
  if(op==='Csch')return ['Negate',mul(node,['Coth',u],d())];
  if(op==='Arcsin')return div(d(),['Sqrt',['Subtract',1,pow(u,2)]]);
  if(op==='Arccos')return ['Negate',div(d(),['Sqrt',['Subtract',1,pow(u,2)]])];
  if(op==='Arctan')return div(d(),['Add',1,pow(u,2)]);
  if(op==='Arccot')return ['Negate',div(d(),['Add',1,pow(u,2)])];
  throw new MathFailure('unsupported-node','Ця неявна гілка не має підтвердженого гладкого стаціонарного residual.',{operator:op});
 };
 const result:RealAst=['WithArguments',ast,walk(ast)];validateRealAst(result,limits,deadline);return result;
}
