import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {colorFunction,colorHex,copyColor} from '../../src/math/colors.ts';
import {fail,MathFailure} from '../../src/math/contract.ts';
const hex=(op:Parameters<typeof colorFunction>[0],...args:number[])=>colorHex(colorFunction(op,args));
test('P4 color kernel RGB/HSV has typed normalized channels, independent primary colors and finite channel normalization',()=>{
 assert.equal(hex('Rgb',0,0,0),'#000000');assert.equal(hex('Rgb',255,255,255),'#ffffff');assert.equal(hex('Rgb',86,101,179),'#5665b3');assert.equal(hex('Rgb',-20,127.5,1e308),'#0080ff');
 for(const [h,expected] of [[0,'#ff0000'],[60,'#ffff00'],[120,'#00ff00'],[180,'#00ffff'],[240,'#0000ff'],[300,'#ff00ff'],[-120,'#0000ff'],[720,'#ff0000']] as const)assert.equal(hex('Hsv',h,1,1),expected);
 assert.equal(hex('Hsv',123,0,.5),'#808080');assert.equal(hex('Hsv',0,2,2),'#ff0000');assert.equal(hex('Hsv',0,-1,.5),'#808080');
 for(const op of ['Rgb','Hsv','Okhsv','Oklab','Oklch'] as const)for(const invalid of [Infinity,-Infinity,NaN])assert.throws(()=>colorFunction(op,[invalid,0,0]),e=>e instanceof MathFailure&&e.diagnostic.code==='nonfinite-number');
});
test('P4 Oklab/LCh uses reference primary coordinates, correct neutral lightness, degree hue and explicit sRGB gamut mapping',()=>{
 assert.equal(hex('Oklab',0,0,0),'#000000');assert.equal(hex('Oklab',1,0,0),'#ffffff');assert.equal(hex('Oklab',.5,0,0),'#636363');
 const gray=colorFunction('Oklab',[.5,0,0]);for(const channel of gray.rgb)assert.ok(Math.abs(channel-.3885728590463344)<1e-12);
 for(const [lab,expected] of [[[.6279553606,.2248630611,.1258462985],'#ff0000'],[[.8664396115,-.2338875742,.1794984799],'#00ff00'],[[.4520137184,-.0324569842,-.3115281477],'#0000ff']] as const){
  assert.equal(hex('Oklab',...lab),expected);const [L,a,b]=lab,h=Math.atan2(b,a)*180/Math.PI;assert.equal(hex('Oklch',L,Math.hypot(a,b),h),expected);assert.equal(hex('Oklch',L,Math.hypot(a,b),h+720),expected);
 }
 assert.equal(hex('Oklch',.5,-1,0),'#636363');assert.equal(hex('Oklab',1e308,.4,.4),'#ffffff');assert.equal(hex('Oklab',-1e308,.4,.4),'#000000');
 const mapped=colorFunction('Oklab',[.7,.4,.4]),extreme=colorFunction('Oklab',[.7,Number.MAX_VALUE,Number.MAX_VALUE]);assert.equal(colorHex(mapped),colorHex(extreme));
 // Independent inverse transform: verify L and hue of the mapped in-gamut
 // color, rather than merely comparing two calls to the forward function.
 const [r,g,b]=mapped.rgb.map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4),l=Math.cbrt(.4122214708*r+.5363325363*g+.0514459929*b),m=Math.cbrt(.2119034982*r+.6806995451*g+.1073969566*b),s=Math.cbrt(.0883024619*r+.2817188376*g+.6299787005*b);
 const L=.2104542553*l+.793617785*m-.0040720468*s,a=1.9779984951*l-2.428592205*m+.4505937099*s,c=.0259040371*l+.7827717662*m-.808675766*s;
 assert.ok(Math.abs(L-.7)<1e-6);assert.ok(Math.abs(a-c)<1e-6);assert.ok(Math.hypot(a,c)<Math.hypot(.4,.4));
});
test('P4 Okhsv matches separately compiled official C++ reference across hue regions and handles black/white endpoints',()=>{
 const fixture=JSON.parse(readFileSync(new URL('../fixtures/okhsv-reference.json',import.meta.url),'utf8')) as {vectors:{input:number[];rgb:number[]}[]};
 assert.ok(fixture.vectors.length>=12);for(const {input,rgb} of fixture.vectors){const actual=colorFunction('Okhsv',input);actual.rgb.forEach((value,i)=>assert.ok(Math.abs(value-Math.max(0,Math.min(1,rgb[i])))<1e-5,JSON.stringify({input,rgb,actual})));}
 for(const h of [0,30,180,270,359,1e308]){assert.equal(hex('Okhsv',h,0,1),'#ffffff');assert.equal(hex('Okhsv',h,1,0),'#000000');}
 assert.equal(hex('Okhsv',230,.52,.7),'#5591ad');assert.equal(hex('Okhsv',590,.52,.7),'#5591ad');assert.notEqual(hex('Hsv',230,.52,.7),hex('Okhsv',230,.52,.7));
});
test('P4 color values reject sparse/getter/nonfinite channels without side effects and keep conversion work bounded',()=>{
 const value=colorFunction('Rgb',[1,2,3]);assert.ok(Object.isFrozen(value)&&Object.isFrozen(value.rgb));assert.deepEqual(copyColor(value),value);
 let reads=0;for(const bad of [{kind:'color',rgb:Array(3)},{kind:'color',rgb:[0,0,2]},{kind:'color',rgb:[0,NaN,0]},{kind:'color',get rgb(){reads++;return [0,0,0];}}])assert.throws(()=>copyColor(bad as never));assert.equal(reads,0);
 const args=[0,0,0];Object.defineProperty(args,'1',{get(){reads++;return 0;}});assert.throws(()=>colorFunction('Rgb',args));assert.equal(reads,0);assert.throws(()=>colorFunction('Rgb',Array(3)));
 let steps=0;assert.throws(()=>colorFunction('Oklab',[.6,.4,.4],()=>{if(++steps>5)fail('operation-budget','budget');}),e=>e instanceof MathFailure&&e.diagnostic.code==='operation-budget');assert.equal(steps,6);
});
