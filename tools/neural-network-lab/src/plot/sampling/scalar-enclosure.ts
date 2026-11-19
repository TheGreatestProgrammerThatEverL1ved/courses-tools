import { isScalarFunction } from '../../math/catalog/registry.ts';
import { scalarFunction } from '../../math/catalog/scalar.ts';
import type { RawCurveEnclosure, SamplingRange } from './contract.ts';
type Range=SamplingRange;
const unknown:Range=[-Infinity,Infinity];
const widen=(lo:number,hi:number):Range=>[lo-Math.max(Number.MIN_VALUE,Math.abs(lo)*32*Number.EPSILON),hi+Math.max(Number.MIN_VALUE,Math.abs(hi)*32*Number.EPSILON)];
const product=(a:Range,b:Range):Range=>{const p=[a[0]*b[0],a[0]*b[1],a[1]*b[0],a[1]*b[1]];return p.every(Number.isFinite)?widen(Math.min(...p),Math.max(...p)):unknown;};
const trig=(a:Range,cos=false):Range=>{
  if(!a.every(Number.isFinite)||a[1]-a[0]>=2*Math.PI||Math.max(Math.abs(a[0]),Math.abs(a[1]))>2**45)return [-1,1];
  const f=cos?Math.cos:Math.sin,v=[f(a[0]),f(a[1])],offset=cos?0:Math.PI/2;
  for(let k=Math.ceil((a[0]-offset)/Math.PI);k<=(a[1]-offset)/Math.PI;k++)v.push(k%2===0?1:-1);
  return widen(Math.min(...v),Math.max(...v));
};
/** Continuous family enclosures. Discrete/unsupported intervals remain uncertain. */
export function scalarEnclosure(op:string,children:readonly RawCurveEnclosure[]):RawCurveEnclosure|undefined {
  if(!isScalarFunction(op))return;
  const uncertain:RawCurveEnclosure={range:unknown,slope:unknown,domain:'uncertain'};
  if(children.some(c=>c.domain!=='valid'))return {...uncertain,domain:children.some(c=>c.domain==='invalid')?'invalid':'uncertain'};
  const a=children[0].range,[lo,hi]=a;
  if(!a.every(Number.isFinite))return uncertain;
  let range:Range=unknown,derivative:Range=unknown;
  const monotone=(f:(x:number)=>number)=>{const ends=[f(lo),f(hi)];return widen(Math.min(...ends),Math.max(...ends));};
  const crosses=(offset:number,period:number)=>Math.max(Math.abs(lo),Math.abs(hi))>2**45||Math.ceil((lo-offset)/period)<=Math.floor((hi-offset)/period);
  const invalid=():RawCurveEnclosure=>({...uncertain,domain:'invalid'});
  const square=(r:Range):Range=>[r[0]<=0&&r[1]>=0?0:Math.min(r[0]**2,r[1]**2),Math.max(r[0]**2,r[1]**2)];
  const reciprocal=(r:Range):Range=>r[0]<=0&&r[1]>=0?unknown:widen(1/r[1],1/r[0]);
  switch(op){
    case 'Abs':range=[lo<=0&&hi>=0?0:Math.min(Math.abs(lo),Math.abs(hi)),Math.max(Math.abs(lo),Math.abs(hi))];derivative=hi<0?[-1,-1]:lo>0?[1,1]:[-1,1];break;
    case 'Exp':range=monotone(Math.exp);derivative=range;break;
    case 'Ln':if(hi<=0)return invalid();if(lo<=0)return uncertain;range=monotone(Math.log);derivative=widen(1/hi,1/lo);break;
    case 'Log':{
      const b=children[1]?.range??[10,10];if(hi<=0||b[1]<=0||b[0]===1&&b[1]===1)return invalid();
      if(lo<=0||b[0]<=0||b[0]<=1&&b[1]>=1||b[0]!==b[1]||children[1]&&children[1].slope.some(n=>n!==0))return uncertain;
      range=monotone(x=>Math.log(x)/Math.log(b[0]));derivative=product(widen(1/hi,1/lo),[1/Math.log(b[0]),1/Math.log(b[0])]);break;
    }
    case 'Sin':range=trig(a);derivative=trig(a,true);break;
    case 'Cos':range=trig(a,true);{const s=trig(a);derivative=[-s[1],-s[0]];}break;
    case 'Tan':case 'Cot':case 'Sec':case 'Csc':{
      if(crosses(op==='Tan'||op==='Sec'?Math.PI/2:0,Math.PI))return uncertain;
      range=monotone(x=>scalarFunction(op,[x]));
      if(op==='Tan')derivative=reciprocal(square(trig(a,true)));
      else if(op==='Cot'){const r=reciprocal(square(trig(a)));derivative=[-r[1],-r[0]];}
      else if(op==='Sec')derivative=product(range,product(trig(a),reciprocal(trig(a,true))));
      else {const r=product(range,product(trig(a,true),reciprocal(trig(a))));derivative=[-r[1],-r[0]];}
      // Sec/csc also have a turning point between their poles.
      if((op==='Sec'&&crosses(0,Math.PI))||(op==='Csc'&&crosses(Math.PI/2,Math.PI)))range=[Math.min(range[0],lo<0&&hi>0?1:-1),Math.max(range[1],1)];
      break;
    }
    case 'Arcsin':case 'Arccos':if(hi< -1||lo>1)return invalid();if(lo< -1||hi>1)return uncertain;range=monotone(op==='Arcsin'?Math.asin:Math.acos);{const r=square(a),d=widen(1/Math.sqrt(1-r[0]),1/Math.sqrt(1-r[1]));derivative=op==='Arcsin'?d:[-d[1],-d[0]];}break;
    case 'Arctan':case 'Arccot':{range=monotone(op==='Arctan'?Math.atan:x=>Math.atan2(1,x));const r=square(a),d=widen(1/(1+r[1]),1/(1+r[0]));derivative=op==='Arctan'?d:[-d[1],-d[0]];break;}
    case 'Sinh':range=monotone(Math.sinh);derivative=widen(lo<=0&&hi>=0?1:Math.min(Math.cosh(lo),Math.cosh(hi)),Math.max(Math.cosh(lo),Math.cosh(hi)));break;
    case 'Cosh':range=widen(lo<=0&&hi>=0?1:Math.min(Math.cosh(lo),Math.cosh(hi)),Math.max(Math.cosh(lo),Math.cosh(hi)));derivative=monotone(Math.sinh);break;
    case 'Tanh':range=monotone(Math.tanh);derivative=[0,1];break;
    case 'Csch':case 'Coth':case 'Sech':{
      if(op!=='Sech'&&lo<=0&&hi>=0)return lo===0&&hi===0?invalid():uncertain;
      range=monotone(x=>scalarFunction(op,[x]));
      if(op==='Sech'){
        if(lo<=0&&hi>=0)range=[range[0],1];
        derivative=product(range,[-Math.tanh(hi),-Math.tanh(lo)]);
      }else if(op==='Csch'){
        const c=monotone(x=>scalarFunction('Coth',[x]));const d=product(range,c);derivative=[-d[1],-d[0]];
      }else{const c=monotone(x=>scalarFunction('Csch',[x])),d=square(c);derivative=[-d[1],-d[0]];}
      break;
    }
    case 'Arcsec':case 'Arccsc':{
      if(lo> -1&&hi<1)return invalid();if(!(hi<=-1||lo>=1))return uncertain;
      range=monotone(x=>scalarFunction(op,[x]));
      const min=Math.min(Math.abs(lo),Math.abs(hi)),max=Math.max(Math.abs(lo),Math.abs(hi));
      const d=widen(1/max/Math.sqrt(max-1)/Math.sqrt(max+1),1/min/Math.sqrt(min-1)/Math.sqrt(min+1));
      derivative=op==='Arcsec'?d:[-d[1],-d[0]];break;
    }
    case 'Arcsch':{
      if(lo<=0&&hi>=0)return lo===0&&hi===0?invalid():uncertain;
      range=monotone(x=>scalarFunction(op,[x]));
      const min=Math.min(Math.abs(lo),Math.abs(hi)),max=Math.max(Math.abs(lo),Math.abs(hi));
      derivative=widen(-1/min/Math.hypot(1,min),-1/max/Math.hypot(1,max));break;
    }
    case 'Arsech':{
      if(hi<=0||lo>1)return invalid();if(lo<=0||hi>1)return uncertain;
      range=monotone(x=>scalarFunction(op,[x]));
      // Minimum |derivative| is 2 at x=1/√2, unbounded at both ends.
      const d=(x:number)=>1/x/Math.sqrt(1-x*x),ends=[d(lo),d(hi)];
      derivative=widen(-Math.max(...ends),-(lo<=Math.SQRT1_2&&hi>=Math.SQRT1_2?2:Math.min(...ends)));break;
    }
    case 'Arcoth':{
      if(lo>=-1&&hi<=1)return invalid();if(!(hi< -1||lo>1))return uncertain;
      range=monotone(x=>scalarFunction(op,[x]));const sq=square(a);derivative=reciprocal([1-sq[1],1-sq[0]]);break;
    }
    case 'Round':{
      if(children[1]&&(children[1].range[0]!==children[1].range[1]||children[1].slope.some(n=>n!==0)))return uncertain;
      try{const b=children[1]?.range[0]??0,l=scalarFunction(op,[lo,b]),h=scalarFunction(op,[hi,b]);if(l!==h)return uncertain;range=[l,l];derivative=[0,0];}catch{return invalid();}break;
    }
    case 'Arsinh':range=monotone(Math.asinh);derivative=[0,1];break;
    case 'Arcosh':if(hi<1)return invalid();if(lo<1)return uncertain;range=monotone(Math.acosh);derivative=widen(1/Math.sqrt(hi-1)/Math.sqrt(hi+1),1/Math.sqrt(lo-1)/Math.sqrt(lo+1));break;
    case 'Artanh':if(hi<=-1||lo>=1)return invalid();if(lo<=-1||hi>=1)return uncertain;range=monotone(Math.atanh);{const r=square(a);derivative=widen(1/(1-r[0]),1/(1-r[1]));}break;
    case 'Floor':case 'Ceil':case 'Sign':{
      const f=op==='Floor'?Math.floor:op==='Ceil'?Math.ceil:Math.sign;
      if(f(lo)!==f(hi))return uncertain;range=[f(lo),f(lo)];derivative=[0,0];break;
    }
    default:{
      // A constant call can be certified without inventing a slope for its family.
      if(children.some(c=>c.range[0]!==c.range[1]||c.slope.some(n=>n!==0)))return uncertain;
      try{const value=scalarFunction(op,children.map(c=>c.range[0]));return {range:[value,value],slope:[0,0],domain:'valid'};}catch{return invalid();}
    }
  }
  if(!range.every(Number.isFinite))return uncertain;
  return {range,slope:product(derivative,children[0].slope),domain:'valid'};
}
