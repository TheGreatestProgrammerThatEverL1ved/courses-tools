import assert from 'node:assert/strict';
import test from 'node:test';
import {createCalculatorRuntime} from '../../src/calculator/dependencies.ts';
import {createSnapshotEvaluator} from '../../src/workers/evaluate.ts';

const real=createCalculatorRuntime(),complex=createCalculatorRuntime('radians',undefined,{complexMode:true});
const row=(source:string,runtime=complex)=>{
  const result=runtime.evaluate([{id:'catalog',source}]);
  assert.ok(result.ok);
  return result.value.rows[0].result;
};
const near=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-12,`${a} ≠ ${b}`);

const cases=[
  ['complex-add','(1+i)+(1-i)',[2,0],'0i+0',[0,0],'u+i'],
  ['complex-multiply','i^2',[-1,0],'0i*(1+i)',[0,0],'1e308*(1e308+i)'],
  ['complex-divide','1/i',[0,-1],'1/(1+i)',[.5,-.5],'1/(0i)'],
  ['conjugate','conj(1+i)',[1,-1],'conj(2)',[2,0],'conj(u)'],
  ['real','Re(1+i)',1,'Re(i)',0,'Re(u)'],
  ['imag','Im(1+i)',1,'Im(1)',0,'Im(u)'],
  ['complex-abs','abs(3+4i)',5,'abs(0i)',0,'abs(u+i)'],
  ['arg','arg(i)',Math.PI/2,'arg(-1)',Math.PI,'arg(0)'],
  ['complex-roots','sqrt(-1)',[0,1],'root(-8,3)',[1,Math.sqrt(3)],'root(1,0)'],
  ['complex-exp-log','exp(i*pi)',[-1,0],'ln(-1)',[0,Math.PI],'ln(0i)'],
] as const;
for(const [name,good,value,edge,boundary,bad] of cases) test(`P11 ${name}: тип, гілка і локальна відмова`,()=>{
  for(const [source,expected] of [[good,value],[edge,boundary]] as const){
    const result=row(source);
    assert.ok(result.ok,JSON.stringify(result));
    if(typeof expected==='number'){
      assert.equal(result.value.kind,'scalar');near(result.value.value,expected);
    }else{
      assert.equal(result.value.kind,'complex');near(result.value.re,expected[0]);near(result.value.im,expected[1]);
    }
  }
  assert.equal(row(bad).ok,false);
  if(name==='complex-roots')assert.equal(row('sqrt(-1)',real).ok,false);
});

test('P11 complex-plot: початок координат та невідомий операнд',async()=>{
  const rows=[{id:'origin',source:'0i'},{id:'unknown',source:'u+i'}];
  const viewport={xMin:-3,xMax:3,yMin:-3,yMax:3,width:400,height:400};
  const result=await createSnapshotEvaluator()({rows,complexMode:true,plot:{curves:[],automatic:true,viewport}},()=>false);
  assert.ok(result?.geometry&&result.result.ok);
  assert.deepEqual(result.geometry.curves.find(c=>c.id==='origin')?.result,{ok:true,value:{kind:'point',coordinates:[0,0]}});
  const invalid=result.result.value.rows[1].result;
  assert.ok(!invalid.ok);assert.equal(invalid.diagnostic.code,'unknown-symbol');
  assert.equal(result.geometry.curves.some(c=>c.id==='unknown'),false);
});

test('P11 derivative і prime: кут, константа та заборона рекурсивного prime',()=>{
  const at=(source:string,x:number)=>{
    const recipe=real.prepareExplicitCurve({id:'c',source});assert.ok(recipe.ok,JSON.stringify(recipe));
    return real.evaluateExplicitCurve(recipe.value,x);
  };
  assert.deepEqual(at('d/dx x^2',2),{ok:true,value:4});
  assert.equal(at('d/dx abs(x)',0).ok,false);
  const result=real.evaluate([
    {id:'f',source:'f(x)=7'},{id:'df',source:"f'(2)"},
    {id:'p',source:'p(n)=cases(n<=1:1,n*p(n-1))'},{id:'dp',source:"p'(2)"},
  ]);
  assert.ok(result.ok);
  assert.deepEqual(result.value.rows[1].result,{ok:true,value:{kind:'scalar',value:0}});
  assert.equal(result.value.rows[3].result.ok,false);
});

test('P11 recursion: базові F(0) і F(1) проходять аналіз як авторські рядки',async()=>{
  const rows=['F(n)=cases(n<=1:1,F(n-1)+F(n-2))','F(0)','F(1)'].map((source,i)=>({id:`r${i}`,source}));
  const {evaluateAnalysis}=await import('../../src/workers/analysis-evaluate.ts');
  const {entries,diagnostic}=await evaluateAnalysis({rows,viewport:{xMin:-3,xMax:3,yMin:-3,yMax:3,width:400,height:400}});
  assert.equal(diagnostic,undefined);
  const result=await createSnapshotEvaluator()({rows,analysis:entries},()=>false);
  assert.ok(result?.result.ok);
  for(const r of result.result.value.rows.slice(1))assert.deepEqual(r.result,{ok:true,value:{kind:'scalar',value:1}});
});
