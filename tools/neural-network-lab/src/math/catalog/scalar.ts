import { fail } from '../contract.ts';
import { SCALAR_FUNCTIONS } from './registry.ts';
export { SCALAR_FUNCTIONS, SCALAR_NAMES, isScalarFunction } from './registry.ts';
/** Round the actual finite binary64 input against an exact decimal unit.
 * Scaling in binary64 can manufacture/lose a tie or overflow before rounding.
 * Both BigInts are bounded by the 308-digit precision and binary64 exponent. */
function roundDecimal(value:number,digits:number):number{
  if(value===0)return value;
  const view=new DataView(new ArrayBuffer(8));view.setFloat64(0,Math.abs(value));const bits=view.getBigUint64(0),exponent=Number((bits>>52n)&2047n),fraction=bits&((1n<<52n)-1n),shift=exponent===0?-1074:exponent-1075;
  let numerator=exponent===0?fraction:fraction|(1n<<52n),denominator=1n;
  if(shift>=0)numerator<<=BigInt(shift);else denominator<<=BigInt(-shift);
  const factor=10n**BigInt(Math.abs(digits));if(digits>=0)numerator*=factor;else denominator*=factor;
  let rounded=numerator/denominator;if(2n*(numerator%denominator)>=denominator)rounded++;
  // Parsing the decimal ratio once avoids Infinity/Infinity intermediates.
  return Math.sign(value)*Number(rounded.toString()+'e'+String(-digits));
}
export function scalarFunction(operator:keyof typeof SCALAR_FUNCTIONS,values:readonly number[]):number {
  const [a,b]=values;
  const domain=(message:string):never=>fail('domain-error',message,{operator});
  const integer=(n:number)=>Number.isSafeInteger(n)||domain('Потрібне ціле число в точному діапазоні Float64.');
  const nonzero=(n:number)=>n!==0||domain('Полюс функції.');
  // At large magnitudes, rounded offset+k*Pi can equal an arbitrary argument
  // (e.g. 1e16). Use this numeric guard only on a resolved lattice. Authored
  // rational Pi multiples have a separate bounded raw-AST domain proof.
  const pole=(offset:number)=>{if(Math.abs(a)>2**45)return;const k=Math.round((a-offset)/Math.PI);if(Number.isSafeInteger(k)&&a===offset+k*Math.PI)domain('Полюс тригонометричної функції.');};
  let value:number;
  switch(operator){
    case 'Round':{const digits=b??0;integer(digits);if(Math.abs(digits)>308)domain('Кількість десяткових знаків має бути від −308 до 308.');value=roundDecimal(a,digits);break;}
    case 'Arccot':value=Math.atan2(1,a);break;
    case 'Abs':value=Math.abs(a);break;
    case 'Exp':value=Math.exp(a);break;
    case 'Ln':if(a<=0)domain('ln потребує додатного аргументу.');value=Math.log(a);break;
    case 'Log':{const base=b??10;if(a<=0||base<=0||base===1)domain('Логарифм потребує x>0, base>0, base≠1.');value=Math.log(a)/Math.log(base);break;}
    case 'Floor':value=Math.floor(a);break;case 'Ceil':value=Math.ceil(a);break;case 'Sign':value=Math.sign(a);break;
    case 'Sin':value=Math.sin(a);break;case 'Cos':value=Math.cos(a);break;
    case 'Tan':pole(Math.PI/2);value=Math.tan(a);break;
    case 'Csc':pole(0);value=1/Math.sin(a);break;
    case 'Sec':pole(Math.PI/2);value=1/Math.cos(a);break;
    case 'Cot':pole(0);value=Math.cos(a)/Math.sin(a);break;
    case 'Arcsin':case 'Arccos':if(Math.abs(a)>1)domain('Обернена функція потребує −1≤x≤1.');value=operator==='Arcsin'?Math.asin(a):Math.acos(a);break;
    case 'Arctan':value=Math.atan(a);break;
    case 'Arccsc':case 'Arcsec':if(Math.abs(a)<1)domain('Обернена функція потребує |x|≥1.');value=operator==='Arccsc'?Math.asin(1/a):Math.acos(1/a);break;
    case 'Sinh':value=Math.sinh(a);break;case 'Cosh':value=Math.cosh(a);break;case 'Tanh':value=Math.tanh(a);break;
    case 'Csch':nonzero(a);{const e=Math.exp(-Math.abs(a));value=Math.sign(a)*2*e/(-Math.expm1(-2*Math.abs(a)));}break;
    case 'Sech':{const e=Math.exp(-Math.abs(a));value=2*e/(1+e*e);}break;
    case 'Coth':nonzero(a);value=1/Math.tanh(a);break;
    case 'Arsinh':value=Math.asinh(a);break;
    case 'Arcosh':if(a<1)domain('arcosh потребує x≥1.');value=Math.acosh(a);break;
    case 'Artanh':if(Math.abs(a)>=1)domain('artanh потребує |x|<1.');value=Math.atanh(a);break;
    case 'Arcsch':nonzero(a);value=Math.asinh(1/a);if(!Number.isFinite(value))value=Math.sign(a)*(Math.LN2-Math.log(Math.abs(a)));break;
    case 'Arsech':if(a<=0||a>1)domain('arsech потребує 0<x≤1.');value=Math.acosh(1/a);if(!Number.isFinite(value))value=Math.LN2-Math.log(a);break;
    case 'Arcoth':if(Math.abs(a)<=1)domain('arcoth потребує |x|>1.');value=Math.atanh(1/a);break;
    case 'Factorial':integer(a);if(a<0)domain('Факторіал потребує n≥0.');if(a>170)fail('nonfinite-result','Переповнення факторіала.');{let n=1n;for(let i=2n;i<=BigInt(a);i++)n*=i;value=Number(n);}break;
    case 'Permutation':case 'Binomial':{
      integer(a);integer(b);if(a<0||b<0||b>a)domain('Потрібні 0≤k≤n.');
      const k=operator==='Binomial'?Math.min(b,a-b):b;
      if(k>1000)fail('operation-budget','Завеликий комбінаторний добуток.');
      let exact=1n;for(let i=1;i<=k;i++){exact=operator==='Binomial'?exact*BigInt(a-k+i)/BigInt(i):exact*BigInt(a-i+1);if(!Number.isFinite(Number(exact)))fail('nonfinite-result','Переповнення комбінаторного результату.',{operator});}value=Number(exact);break;
    }
    case 'GCD':case 'LCM':{
      const gcd=(m:number,n:number)=>{let steps=0;while(n!==0){if(++steps>128)fail('operation-budget','Завеликий gcd.');[m,n]=[n,m%n];}return m;};
      values.forEach(integer);
      // A zero makes the whole LCM zero regardless of the prefix. Validate
      // every argument first, so a zero cannot conceal a domain error.
      if(operator==='LCM'&&values.includes(0)){value=0;break;}
      value=Math.abs(a);
      for(const n of values.slice(1)){const m=Math.abs(n),g=gcd(value,m);value=operator==='GCD'?g:value/g*m;if(!Number.isSafeInteger(value))fail('nonfinite-result','Результат поза точним цілим діапазоном.');}break;
    }
    case 'Mod':nonzero(b);value=a%b;if(value!==0&&Math.sign(value)!==Math.sign(b))value+=b;break;
  }
  if(!Number.isFinite(value))fail('nonfinite-result','Результат функції не є скінченним.',{operator});
  return value;
}
