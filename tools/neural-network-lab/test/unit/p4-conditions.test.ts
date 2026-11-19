import test from 'node:test';
import assert from 'node:assert/strict';
import {createCalculatorRuntime} from '../../src/calculator/dependencies.ts';
import {createSnapshotEvaluator} from '../../src/workers/evaluate.ts';
import {isPlotGeometry} from '../../src/workers/protocol.ts';
const r=createCalculatorRuntime();
const at=(source:string,x:number)=>{const p=r.prepareExplicitCurve({id:'c',source});assert.ok(p.ok,JSON.stringify(p));return r.evaluateExplicitCurve(p.value,x);};
const n=(v:ReturnType<typeof at>)=>{assert.ok(v.ok,JSON.stringify(v));return v.value;};
test('P4 lazy piecewise and boolean conditions keep inactive domain failures lazy',()=>{
 assert.equal(n(at('cases(x>=0:sqrt(x),sqrt(-x))',4)),2);
 assert.equal(n(at('cases(x>=0:sqrt(x),sqrt(-x))',-9)),3);
 assert.equal(n(at('cases(x>0:1/0,7)',-1)),7);
 assert.equal(at('cases(x>0:1/0,7)',1).ok,false);
 assert.equal(n(at('cases(x>0 or 1/0>0:5,6)',1)),5);
 assert.equal(n(at('cases(x<0 and 1/0>0:5,6)',1)),6);
 const invalidCondition=r.prepareExplicitCurve({id:'c',source:'cases(x:1,2)'});assert.ok(!invalidCondition.ok);if(!invalidCondition.ok)assert.equal(invalidCondition.diagnostic.code,'invalid-type');
 assert.equal(n(at('\\begin{cases}sqrt(x)&x>=0\\\\sqrt(-x)&x<0\\end{cases}',-4)),2);
});
test('P4 domain and range restrictions preserve exact open/closed boundaries',()=>{
 for(const [s,included] of [['y=x^2{x>=0}',true],['y=x^2{x>0}',false]] as const)assert.equal(at(s,0).ok,included);
 assert.equal(n(at('y=x^2{0<=x<2}',1)),1);assert.equal(at('y=x^2{0<=x<2}',2).ok,false);
 assert.equal(n(at('y=x^2{y<4}',1)),1);assert.equal(at('y=x^2{y<4}',2).ok,false);
 assert.equal(at('y=x^2{y<4}',-3).ok,false);
});
test('P4 conditions use shared definitions and Worker sampler does not bridge restrictions or branches',async()=>{
 const rows=[{id:'a',source:'a=2'},{id:'c',source:'y=cases(x<0:-1,1){x<a}'}];
 const out=await createSnapshotEvaluator()({rows,plot:{curves:[],automatic:true,viewport:{xMin:-3,xMax:3,yMin:-2,yMax:2,width:800,height:400}}},()=>false);
 assert.ok(out?.geometry);assert.ok(isPlotGeometry(out.geometry),JSON.stringify(out.geometry));
 const g=out.geometry.curves[0].result;assert.ok(g.ok&&!('kind' in g.value));assert.ok(g.value.segments.length>=2);
 for(const s of g.value.segments){assert.ok(!s.some(p=>p[0]>=2));for(let i=1;i<s.length;i++)assert.ok(!(s[i-1][0]<0&&s[i][0]>=0));for(const [x,y] of s)assert.equal(y,x<0?-1:1);}
});
