import type { RealAst } from '../../math/contract.ts';
import type { Point } from './contract.ts';

/** Exact sign of a small polynomial at a binary64 corner. A floating-point
 * value of zero is not a certificate. No approximate fallback is accepted. */
export function cornerPolynomialSign(tree: RealAst, [x,y]: Point): number | undefined {
  type Dyadic = readonly [bigint,number,number];
  const data=new DataView(new ArrayBuffer(8));
  function number(value:number):Dyadic|undefined {
    if(!Number.isFinite(value))return;
    if(value===0)return [0n,0,1];
    data.setFloat64(0,value);
    const bits=data.getBigUint64(0),exponent=Number(bits>>52n&2047n);
    const mantissa=(bits&((1n<<52n)-1n))+(exponent?1n<<52n:0n);
    return [bits>>63n?-mantissa:mantissa,exponent?exponent-1075:-1074,1];
  }
  function add([a,ea,da]:Dyadic,[b,eb,db]:Dyadic,subtract=false):Dyadic|undefined {
    const degree=Math.max(da,db);
    if(a===0n)return [subtract?-b:b,eb,degree];
    if(b===0n)return [a,ea,degree];
    const e=Math.min(ea,eb);
    if(Math.abs(ea-eb)>8192)return;
    return [(a<<BigInt(ea-e))+((subtract?-b:b)<<BigInt(eb-e)),e,degree];
  }
  const multiply=([a,ea,da]:Dyadic,[b,eb,db]:Dyadic):Dyadic|undefined=>
    da+db<=8?[a*b,ea+eb,da+db]:undefined;
  let remaining=24;
  function visit(node:RealAst):Dyadic|undefined {
    if(--remaining<0)return;
    if(typeof node==='number')return number(node);
    if(typeof node==='string')return node==='x'?number(x):node==='y'?number(y):undefined;
    if(!Array.isArray(node))return 'num'in node?number(Number(node.num)):undefined;
    const [op,...args]=node;
    if(!args.length||args.length>remaining)return;
    const first=visit(args[0]);
    if(!first)return;
    if(args.length===1&&(op==='Delimiter'||op==='Negate'))return [op==='Negate'?-first[0]:first[0],first[1],first[2]];
    if(op==='Power'&&args.length===2&&args[1]===2)return multiply(first,first);
    if(op!=='Add'&&op!=='Subtract'&&op!=='Multiply')return;
    let value=first;
    for(const arg of args.slice(1)){
      const right=visit(arg);
      if(!right)return;
      const next:Dyadic|undefined=op==='Multiply'?multiply(value,right):add(value,right,op==='Subtract');
      if(!next)return;
      value=next;
    }
    return value;
  }
  const value=visit(tree)?.[0];
  if(value!==undefined)return value>0n?1:value<0n?-1:0;
}
