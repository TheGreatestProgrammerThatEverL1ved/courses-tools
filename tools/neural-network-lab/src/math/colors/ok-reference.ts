/*! @license
 * Copyright (c) 2021 Björn Ottosson
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in
 * all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
 * THE SOFTWARE.
 */
// TypeScript/Float64 adaptation of the author's Oklab/Okhsv reference:
// https://bottosson.github.io/misc/ok_color.h
// source SHA-256 c4177a8c7b9363e83c7cc1125c0d6979f78c9c666f28c0860487528d15637125
export type Triple=readonly [number,number,number];
export function oklabToLinear(L:number,a:number,b:number):Triple{
 const l=(L+.3963377774*a+.2158037573*b)**3,m=(L-.1055613458*a-.0638541728*b)**3,s=(L-.0894841775*a-1.291485548*b)**3;
 return [4.0767416621*l-3.3077115913*m+.2309699292*s,-1.2684380046*l+2.6097574011*m-.3413193965*s,-.0041960863*l-.7034186147*m+1.707614701*s];
}
export const srgbTransfer=(x:number):number=>x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055;
const toeInverse=(x:number):number=>(x*x+.206*x)/((1.206/1.03)*(x+.03));
function maxSaturation(a:number,b:number):number{
 const [k0,k1,k2,k3,k4,wl,wm,ws]=-1.88170328*a-.80936493*b>1
  ?[1.19086277,1.76576728,.59662641,.75515197,.56771245,4.0767416621,-3.3077115913,.2309699292]
  :1.81444104*a-1.19445276*b>1
  ?[.73956515,-.45954404,.08285427,.12541070,.14503204,-1.2684380046,2.6097574011,-.3413193965]
  :[1.35733652,-.00915799,-1.15130210,-.50559606,.00692167,-.0041960863,-.7034186147,1.707614701];
 let S=k0+k1*a+k2*b+k3*a*a+k4*a*b;
 const kl=.3963377774*a+.2158037573*b,km=-.1055613458*a-.0638541728*b,ks=-.0894841775*a-1.291485548*b;
 const l=1+S*kl,m=1+S*km,s=1+S*ks;
 const f=wl*l**3+wm*m**3+ws*s**3,f1=3*(wl*kl*l*l+wm*km*m*m+ws*ks*s*s),f2=6*(wl*kl*kl*l+wm*km*km*m+ws*ks*ks*s);
 S-=f*f1/(f1*f1-.5*f*f2);return S;
}
/** h is a turn in [0,1); s/v are normalized. v=0 is an explicit endpoint:
 * the reference's C*toeInverse(L)/L would otherwise produce 0/0. */
export function okhsvToSrgb(h:number,s:number,v:number,charge:()=>void):Triple{
 charge();if(v===0)return [0,0,0];
 if(s===0){const gray=srgbTransfer(toeInverse(v)**3);return [gray,gray,gray];}
 const a=Math.cos(2*Math.PI*h),b=Math.sin(2*Math.PI*h),S=maxSaturation(a,b),rgb=oklabToLinear(1,S*a,S*b),cuspL=Math.cbrt(1/Math.max(...rgb)),cuspC=cuspL*S;
 const Smax=cuspC/cuspL,Tmax=cuspC/(1-cuspL),S0=.5,k=1-S0/Smax,denominator=S0+Tmax-Tmax*k*s;
 const Lv=1-s*S0/denominator,Cv=s*Tmax*S0/denominator,Lvt=toeInverse(Lv),Cvt=Cv*Lvt/Lv;
 let L=v*Lv,C=v*Cv;const adjusted=toeInverse(L);C*=adjusted/L;L=adjusted;
 charge();const scaleRgb=oklabToLinear(Lvt,a*Cvt,b*Cvt),scale=Math.cbrt(1/Math.max(...scaleRgb,0));L*=scale;C*=scale;
 return oklabToLinear(L,C*a,C*b).map(srgbTransfer) as unknown as Triple;
}
