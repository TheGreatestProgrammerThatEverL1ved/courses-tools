import {fail} from './contract.ts';
import type {RuntimeValue} from './contract.ts';
import type {Complex} from './analysis/values.ts';

export const COMPLEX_NAMES:Readonly<Record<string,'Conjugate'|'Re'|'Im'|'Argument'>>=Object.freeze({
  conj:'Conjugate',conjugate:'Conjugate',Re:'Re',Im:'Im',arg:'Argument',
});
export const complex=(re:number,im:number):Complex=>{
  if(!Number.isFinite(re)||!Number.isFinite(im))fail('nonfinite-result','Комплексний результат не є скінченним.');
  return {kind:'complex',re:re===0?0:re,im:im===0?0:im};
};
const asComplex=(v:RuntimeValue):Complex=>{
  if(typeof v==='number')return complex(v,0);
  if(v.kind!=='complex')return fail('invalid-type','Потрібне число або комплексне значення.');
  return v;
};
const angle=(z:Complex)=>{
  if(z.re===0&&z.im===0)fail('domain-error','Аргумент нуля не визначено.',{reason:'arg-zero'});
  return Math.atan2(z.im,z.re);
};
const multiply=(a:Complex,b:Complex)=>{
  const parts=(re:number,im:number,r:number,i:number)=>[re*r-im*i,re*i+im*r] as const;
  const [re,im]=parts(a.re,a.im,b.re,b.im);
  if(Number.isFinite(re)&&Number.isFinite(im))return complex(re,im);
  // If both components fit, each individual product is bounded by the
  // modulus (at most √2·MAX). Halve the larger operand before cancellation.
  if(Math.max(Math.abs(a.re),Math.abs(a.im))<Math.max(Math.abs(b.re),Math.abs(b.im)))[a,b]=[b,a];
  const [u,v]=parts(a.re/2,a.im/2,b.re,b.im);
  return complex(2*u,2*v);
};
function divide(a:Complex,b:Complex):Complex{
  const scale=Math.max(Math.abs(b.re),Math.abs(b.im));
  if(scale===0)fail('domain-error','Комплексне ділення на нуль.',{reason:'divide-by-zero'});
  const u=b.re/scale,v=b.im/scale,d=u*u+v*v;
  const parts=(re:number,im:number)=>[re*(u/d)+im*(v/d),im*(u/d)-re*(v/d)] as const;
  const [re,im]=parts(a.re/scale,a.im/scale);
  if(Number.isFinite(re)&&Number.isFinite(im))return complex(re,im);
  // |a|/scale = |quotient|·√d, at most 2·MAX if both components
  // are representable. Scale before dividing by the denominator magnitude.
  const [r,i]=parts((a.re/4)/scale,(a.im/4)/scale);
  return complex(4*r,4*i);
}
const log=(z:Complex)=>{
  const phase=angle(z),scale=Math.max(Math.abs(z.re),Math.abs(z.im));
  return complex(Math.log(scale)+Math.log(Math.hypot(z.re/scale,z.im/scale)),phase);
};
const exp=(z:Complex)=>{
  const m=Math.exp(z.re),c=Math.cos(z.im),s=Math.sin(z.im);
  if(Number.isFinite(m))return complex(m*c,m*s);
  const half=Math.exp(z.re/2);
  return complex((half*c)*half,(half*s)*half);
};
function power(a:Complex,b:Complex,max:number):Complex{
  if(Math.hypot(b.re,b.im)>max)fail('operation-budget','Показник комплексного степеня перевищує ліміт.');
  if(a.re===0&&a.im===0){
    if(b.im!==0||b.re<=0)fail('domain-error','Комплексний степінь нуля не визначено.',{reason:'zero-power'});
    return complex(0,0);
  }
  if(b.im===0&&Number.isSafeInteger(b.re)){
    let n=Math.abs(b.re),term=b.re<0?divide(complex(1,0),a):a,out=complex(1,0);
    while(n){if(n%2)out=multiply(out,term);n=Math.floor(n/2);if(n)term=multiply(term,term);}
    return out;
  }
  return exp(multiply(b,log(a)));
}
function sqrt(z:Complex){
  if(z.im===0)return z.re<0?complex(0,Math.sqrt(-z.re)):complex(Math.sqrt(z.re),0);
  const scale=Math.max(Math.abs(z.re),Math.abs(z.im)),x=z.re/scale,y=z.im/scale;
  const u=Math.sqrt(scale)*Math.sqrt((Math.hypot(x,y)+Math.abs(x))/2);
  return z.re>=0?complex(u,z.im/(2*u)):complex(Math.abs(z.im)/(2*u),Math.sign(z.im)*u);
}
export function complexOperation(operator:string,values:readonly RuntimeValue[],enabled:boolean,maxExponent:number):number|Complex|undefined{
  const projection=['Conjugate','Re','Im','Argument'].includes(operator);
  const typed=values.some(v=>typeof v!=='number'&&v.kind==='complex');
  const realBranch=enabled&&values.every(v=>typeof v==='number')&&(
    (['Sqrt','Root','Power','Ln','Log'].includes(operator)&&Number(values[0])<0)
    ||operator==='Log'&&values.length===2&&Number(values[1])<0);
  if(!typed&&!projection&&!realBranch)return;
  if(!enabled)fail('domain-error','Комплексна операція недоступна в дійсному режимі.',{reason:'complex-in-real'});
  const zs=values.map(asComplex),[a,b]=zs;
  switch(operator){
    case 'Add':return zs.reduce((u,v)=>complex(u.re+v.re,u.im+v.im));
    case 'Subtract':return complex(a.re-b.re,a.im-b.im);
    case 'Negate':return complex(-a.re,-a.im);
    case 'Multiply':return zs.reduce(multiply);
    case 'Divide':return divide(a,b);
    case 'Power':return power(a,b,maxExponent);
    case 'Root':
      if(b.im!==0||!Number.isSafeInteger(b.re)||b.re===0)fail('domain-error','Індекс комплексного кореня має бути ненульовим цілим.');
      if(Math.abs(b.re)>maxExponent)fail('operation-budget','Індекс комплексного кореня перевищує ліміт.');
      return b.re===2?sqrt(a):power(a,complex(1/b.re,0),maxExponent);
    case 'Sqrt':return sqrt(a);
    case 'Conjugate':return complex(a.re,-a.im);
    case 'Re':return a.re;
    case 'Im':return a.im;
    case 'Abs':{const size=Math.hypot(a.re,a.im);if(!Number.isFinite(size))fail('nonfinite-result','Модуль не є скінченним.');return size;}
    case 'Argument':return angle(a);
    case 'Exp':return exp(a);
    case 'Ln':return log(a);
    case 'Log':return divide(log(a),log(b??complex(10,0)));
    default:return fail('invalid-type','Ця операція не приймає комплексне значення.',{operator});
  }
}
