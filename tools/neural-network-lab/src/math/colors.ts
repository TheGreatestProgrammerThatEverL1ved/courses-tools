import {fail} from './contract.ts';
import {oklabToLinear,okhsvToSrgb,srgbTransfer} from './colors/ok-reference.ts';
import type {Triple} from './colors/ok-reference.ts';
import {isColorOperator} from './color-operators.ts';
import type {ColorOperator} from './color-operators.ts';
import type {NumericColor} from './contract.ts';
export type {NumericColor} from './contract.ts';
export {COLOR_OPERATORS,COLOR_NAMES,isColorOperator} from './color-operators.ts';
const clamp=(n:number,min=0,max=1)=>Math.max(min,Math.min(max,n));
const hue=(degrees:number)=>((degrees%360)+360)%360;
export function copyColor(color:NumericColor):NumericColor{
 if(!color||typeof color!=='object'||![Object.prototype,null].includes(Object.getPrototypeOf(color)))fail('invalid-type','Потрібний sRGB color.');
 const fields=Object.getOwnPropertyDescriptors(color);if(Reflect.ownKeys(fields).length!==2||!fields.kind||!('value'in fields.kind)||fields.kind.value!=='color'||!fields.rgb||!('value'in fields.rgb))fail('invalid-type','Некоректні color fields.');
 const rgb=fields.rgb.value;if(!Array.isArray(rgb)||Object.getPrototypeOf(rgb)!==Array.prototype||rgb.length!==3||Reflect.ownKeys(rgb).length!==4)fail('invalid-type','Потрібні три sRGB канали.');
 const channels:number[]=[];for(let i=0;i<3;i++){const d=Object.getOwnPropertyDescriptor(rgb,String(i));if(!d||!('value'in d)||typeof d.value!=='number'||!Number.isFinite(d.value)||d.value<0||d.value>1)fail('invalid-type','Потрібний скінченний sRGB color.');channels.push(d.value);}
 return Object.freeze({kind:'color',rgb:Object.freeze(channels) as unknown as Triple});
}
export function colorHex(color:NumericColor):`#${string}`{return ('#'+color.rgb.map(c=>Math.round(c*255).toString(16).padStart(2,'0')).join('')) as `#${string}`;}
function oklabColor(L:number,a:number,b:number,charge:()=>void):Triple{
 charge();L=clamp(L);if(L===0)return [0,0,0];if(L===1)return [1,1,1];
 const scale=Math.max(Math.abs(a),Math.abs(b));if(scale===0){const neutral=srgbTransfer(L**3);return [neutral,neutral,neutral];}
 const norm=Math.hypot(a/scale,b/scale),direction=[a/scale/norm,b/scale/norm];
 // All sRGB a/b values have |a|<2.43, |b|<.81 by the positive LMS
 // transform and its inverse opponent matrix. C=4 bounds that gamut, even
 // for finite inputs whose original hypot would overflow Float64.
 const C=scale>4?4:Math.min(4,scale*norm),convert=(c:number)=>{charge();return oklabToLinear(L,direction[0]*c,direction[1]*c);};
 const inGamut=(rgb:Triple)=>rgb.every(c=>Number.isFinite(c)&&c>=-1e-7&&c<=1+1e-7);
 let rgb=convert(C);
 if(!inGamut(rgb)){
  let lo=0,hi=C;for(let i=0;i<32;i++){const mid=lo+(hi-lo)/2;if(inGamut(convert(mid)))lo=mid;else hi=mid;}rgb=convert(lo);
 }
 return rgb.map(x=>clamp(srgbTransfer(x))) as unknown as Triple;
}
/** Color hue always uses degrees, independently of math angle mode. Finite
 * RGB/S/V/L channels clamp to their nominal bounds. Oklab/LCh use radial
 * chroma reduction at constant L/hue to the sRGB boundary, then final clipping
 * of matrix roundoff. Colors are typed values, never CSS source strings. */
export function colorFunction(op:ColorOperator,args:readonly number[],charge:()=>void=()=>{}):NumericColor{
 if(!isColorOperator(op)||!Array.isArray(args)||args.length!==3)fail('invalid-arity','Color function потребує трьох каналів.');
 charge();if([0,1,2].some(i=>{const d=Object.getOwnPropertyDescriptor(args,String(i));return !d||!('value'in d)||typeof d.value!=='number'||!Number.isFinite(d.value);}))fail('nonfinite-number','Канали кольору мають бути скінченними числами.');
 const [a,b,c]=args;let rgb:Triple;
 switch(op){
  case 'Rgb':rgb=[clamp(a,0,255)/255,clamp(b,0,255)/255,clamp(c,0,255)/255];break;
  case 'Hsv':{
   const h=hue(a)/60,s=clamp(b),v=clamp(c),chroma=v*s,x=chroma*(1-Math.abs(h%2-1)),m=v-chroma;
   const base:Triple=h<1?[chroma,x,0]:h<2?[x,chroma,0]:h<3?[0,chroma,x]:h<4?[0,x,chroma]:h<5?[x,0,chroma]:[chroma,0,x];rgb=base.map(n=>n+m) as unknown as Triple;break;
  }
  case 'Okhsv':rgb=okhsvToSrgb(hue(a)/360,clamp(b),clamp(c),charge).map(n=>clamp(n)) as unknown as Triple;break;
  case 'Oklab':rgb=oklabColor(a,b,c,charge);break;
  case 'Oklch':{
   const h=hue(c)*Math.PI/180,C=Math.max(0,b);rgb=oklabColor(a,C*Math.cos(h),C*Math.sin(h),charge);break;
  }
 }
 if(!rgb.every(Number.isFinite))fail('nonfinite-result','Color conversion не дала скінченний sRGB.');return copyColor({kind:'color',rgb});
}
