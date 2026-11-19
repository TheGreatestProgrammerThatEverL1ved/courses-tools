import type {RealAst} from '../contract.ts';
import {fail} from '../contract.ts';
import type {Rational} from '../exact-exponent.ts';
/** A homogeneous rational expression times Pi. This is a bounded provenance proof;
 * numeric evaluation has already checked every original operation. Unsupported
 * sums/functions stay unproved and are never rounded to a multiple of Pi. */
export function piMultipleCoefficient(ast:RealAst,charge:()=>void):RealAst|undefined {
 let seen=false;
 function walk(node:RealAst):{degree:number;coefficient:RealAst}|undefined {
  charge();if(node==='Pi'){seen=true;return {degree:1,coefficient:1};}
  if(!Array.isArray(node))return {degree:0,coefficient:node};
  const [op,...args]=node;
  if(op==='WithArguments')return walk(args.at(-1)!);
  const children=args.map(walk);if(children.some(v=>!v))return;
  const terms=children as {degree:number;coefficient:RealAst}[],degrees=terms.map(t=>t.degree),coefficients=terms.map(t=>t.coefficient);
  if(op==='Delimiter'||op==='Negate')return {degree:degrees[0],coefficient:[op,...coefficients] as RealAst};
  if(op==='Add'||op==='Subtract')return degrees.every(n=>n===degrees[0])?{degree:degrees[0],coefficient:[op,...coefficients]}:undefined;
  if(op==='Multiply')return {degree:degrees.reduce((a,b)=>a+b,0),coefficient:['Multiply',...coefficients]};
  if(op==='Divide')return {degree:degrees[0]-degrees[1],coefficient:['Divide',...coefficients]};
  // Rational scalar functions are left to the existing bounded exact proof.
  return degrees.every(n=>n===0)?{degree:0,coefficient:node}:undefined;
 }
 const value=walk(ast);return seen&&value?.degree===1?value.coefficient:undefined;
}

/** Evaluate the reduced phase around the nearest exact half-Pi. In particular,
 * a tiny displacement from a pole is not rounded into that pole by adding it
 * to Math.PI/2. All un-reduced authored operations were checked beforehand. */
export function trigPiMultiple(operator:string,value:Rational,toFloat64:(q:Rational)=>number):number {
 const {numerator:n,denominator:d}=value,r=n%(2n*d),twice=2n*r;
 let k=twice/d;const rem=twice%d;if(2n*(rem<0n?-rem:rem)>=d)k+=twice<0n?-1n:1n;
 const delta=2n*r-k*d,q=Number((k%4n+4n)%4n),angle=toFloat64({numerator:delta,denominator:2n*d})*Math.PI,s=Math.sin(angle),c=Math.cos(angle);
 const sine=[s,c,-s,-c][q],cosine=[c,-s,-c,s][q];
 const pole=delta===0n&&(operator==='Tan'||operator==='Sec'?q%2===1:operator==='Csc'||operator==='Cot'?q%2===0:false);
 if(pole)fail('domain-error','Полюс тригонометричної функції.',{operator});
 return operator==='Sin'?sine:operator==='Cos'?cosine:operator==='Tan'?sine/cosine:operator==='Sec'?1/cosine:operator==='Csc'?1/sine:cosine/sine;
}
