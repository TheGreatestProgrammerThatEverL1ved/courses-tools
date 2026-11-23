import assert from 'node:assert/strict';
import test from 'node:test';
import {createCalculatorRuntime} from '../../src/calculator/dependencies.ts';
import {colorHex} from '../../src/math/colors.ts';
import {createSnapshotEvaluator} from '../../src/workers/evaluate.ts';
import {defaultCoordinates} from '../../src/plot/coordinates/settings.ts';
import {scheduleTone} from '../../src/interaction/audio.ts';
import {defaultTone} from '../../src/interaction/model.ts';

const runtime=createCalculatorRuntime();
const row=(source:string)=> {
  const result=runtime.evaluate([{id:'catalog',source}]);
  assert.ok(result.ok,source);
  return result.value.rows[0].result;
};

// Positive vectors for these 49 functions already run in p4-scalar. Here
// the operands come from the frozen boundary/error cases, not the CE AST.
const boundaries = [
  ['add','0+0',0,'u+1'], ['subtract','0-1',-1,'u-1'],
  ['multiply','0*1',0,'0*(1/0)'], ['divide','0/2',0,'1/0'],
  ['power','2^0',1,'0^(-1)'], ['sqrt','sqrt(0)',0,'sqrt(-1)'],
  ['nthroot','root(-8,3)',-2,'root(-1,2)'], ['abs','abs(0)',0,'abs(u)'],
  ['exp','exp(-1000)',0,'exp(1000)'], ['ln','ln(1e-10)',-10*Math.LN10,'ln(0)'],
  ['log','log(1)',0,'log(-1)'], ['log-base','log(1,2)',0,'log(8,1)'],
  ['sin','sin(pi)',0,'sin(u)'], ['cos','cos(pi/2)',0,'cos(u)'],
  ['tan','tan(-pi/4)',-1,'tan(pi/2)'], ['csc','csc(-pi/2)',-1,'csc(0)'],
  ['sec','sec(pi)',-1,'sec(pi/2)'], ['cot','cot(pi/2)',0,'cot(0)'],
  ['arcsin','arcsin(1)',Math.PI/2,'arcsin(2)'], ['arccos','arccos(-1)',Math.PI,'arccos(2)'],
  ['arctan','arctan(1)',Math.PI/4,'arctan(u)'], ['arccsc','arccsc(-1)',-Math.PI/2,'arccsc(0)'],
  ['arcsec','arcsec(-1)',Math.PI,'arcsec(0)'], ['arccot','arccot(0)',Math.PI/2,'arccot(u)'],
  ['sinh','sinh(-1)',-1.1752011936438014,'sinh(1000)'], ['cosh','cosh(-1)',1.5430806348152437,'cosh(1000)'],
  ['tanh','tanh(1000)',1,'tanh(u)'], ['csch','csch(-1)',-0.8509181282393216,'csch(0)'],
  ['sech','sech(1000)',0,'sech(u)'], ['coth','coth(-1)',-1.3130352854993313,'coth(0)'],
  ['arsinh','arsinh(-1)',-Math.log(1+Math.SQRT2),'arsinh(u)'],
  ['arcosh','arcosh(1)',0,'arcosh(0)'], ['artanh','artanh(.5)',Math.log(3)/2,'artanh(1)'],
  ['arcsch','arcsch(-1)',-Math.log(1+Math.SQRT2),'arcsch(0)'],
  ['arsech','arsech(.5)',Math.log(2+Math.sqrt(3)),'arsech(2)'], ['arcoth','arcoth(-2)',-Math.log(3)/2,'arcoth(1)'],
  ['floor','floor(-1)',-1,'floor(u)'], ['ceil','ceil(0)',0,'ceil(u)'],
  ['round','round(-1.5)',-2,'round(1.2,1.5)'], ['sign','sign(0)',0,'sign(u)'],
  ['factorial','0!',1,'(-1)!'], ['nPr','nPr(0,0)',1,'nPr(2,-1)'], ['nCr','nCr(0,0)',1,'nCr(2,-1)'],
  ['gcd','gcd(0,6)',6,'gcd(1.2,2)'], ['lcm','lcm(0,6)',0,'lcm(1.2,2)'],
  ['mod','mod(-1,5)',4,'mod(1,0)'], ['sigmoid','sigmoid(-1000)',0,'sigmoid(u)'],
  ['relu','relu(0)',0,'relu(u)'], ['identity','identity(0)',0,'identity(1/0)'],
  ['pi','sin(pi)',0,'pi=2'], ['tau','cos(tau)',1,'tau=2'], ['e','ln(e)',1,'e=2'],
] as const;
for(const [name,source,expected,bad] of boundaries) test(`P11 ${name}: формула, межа і локальна відмова`,()=>{
  const result=row(source);
  assert.ok(result.ok&&result.value.kind==='scalar',JSON.stringify(result));
  assert.ok(Math.abs(result.value.value-expected)<=1e-12*Math.max(1,Math.abs(expected)),source);
  const invalid=row(bad);
  assert.ok(!invalid.ok,bad);
  if(/\bu\b/.test(bad)) assert.equal(invalid.diagnostic.code,'unknown-symbol');
  if(bad.endsWith('=2')) assert.equal(invalid.diagnostic.code,'invalid-definition');
  if(name==='sigmoid') assert.deepEqual(row('sigmoid(1000)'),{ok:true,value:{kind:'scalar',value:1}});
});

const colors=[
  ['rgb','255,0,0','#ff0000','255,255,255','#ffffff'],
  ['hsv','0,1,1','#ff0000','720,1,1','#ff0000'],
  ['okhsv','0,0,1','#ffffff','30,1,0','#000000'],
  ['oklab','0,0,0','#000000','1,0,0','#ffffff'],
  ['oklch','0,0,0','#000000','.5,0,720','#636363'],
] as const;
for(const [name,good,hex,edge,edgeHex] of colors) test(`P11 ${name}: типізований колір із формули`,()=>{
  for(const [args,expected] of [[good,hex],[edge,edgeHex]]){
    const result=row(`${name}(${args})`);
    assert.ok(result.ok&&result.value.kind==='color',JSON.stringify(result));
    assert.equal(colorHex(result.value),expected);
  }
  assert.equal(row(`${name}(1/0,0,0)`).ok,false);
});

const collections=[
  ['repeat','repeat([2,4],[1,2])',[2,4,4],'repeat([2,4],[0,0])',[],'repeat([2],[.5])'],
  ['join','join([1],[2])',[1,2],'join([],[])',[],'join([1],2)'],
  ['sort','sort([2,1,2])',[1,2,2],'sort([10,20,30],[2,1,1])',[20,30,10],'sort([1,2],[1])'],
  ['unique','unique([1,2,1])',[1,2],'unique([])',[],'unique(1)'],
] as const;
for(const [name,good,expected,edge,edgeExpected,bad] of collections) test(`P11 ${name}: список із формули`,()=>{
  for(const [source,want] of [[good,expected],[edge,edgeExpected]] as const){
    const result=row(source);
    assert.ok(result.ok&&result.value.kind==='list',JSON.stringify(result));
    assert.deepEqual(result.value.values,want);
  }
  assert.equal(row(bad).ok,false);
});

for(const [name,good,edge,bad] of [
  ['and','1>0 and 1<2','0>0 and 0<2','1 and 1<2'],
  ['or','3<0 or 3>2','1<0 or 1>2','1 or 1<2'],
] as const) test(`P11 ${name}: істина, хиба і не-boolean операнд`,()=>{
  assert.deepEqual(row(`cases(${good}:1,0)`),{ok:true,value:{kind:'scalar',value:1}});
  assert.deepEqual(row(`cases(${edge}:1,0)`),{ok:true,value:{kind:'scalar',value:0}});
  const invalid=row(`cases(${bad}:1,0)`);
  assert.ok(!invalid.ok);assert.equal(invalid.diagnostic.code,'invalid-type');
});

test('P11 r і theta: нульовий радіус, іменований кут та локальні помилки геометрії',async()=>{
  const run=createSnapshotEvaluator(),viewport={xMin:-3,xMax:3,yMin:-3,yMax:3,width:400,height:400};
  for(const angle of ['radians','degrees'] as const){
    const max=angle==='radians'?'pi/2':'90';
    const result=await run({rows:[
      {id:'origin',source:'r=0'}, {id:'arc',source:'r=1',parameterBounds:{min:'0',max}},
      {id:'angle',source:'r=sin(theta)',parameterBounds:{min:'0',max}},
      {id:'nonfinite',source:'r=1/0'}, {id:'unknown',source:'r=u+theta'},
    ],plot:{curves:[],automatic:true,viewport:{...viewport,coordinates:{...defaultCoordinates,angle}}}},()=>false);
    assert.ok(result?.geometry&&result.result.ok);
    const curve=(id:string)=>result.geometry!.curves.find(c=>c.id===id)?.result;
    const origin=curve('origin');
    assert.ok(origin?.ok&&'segments' in origin.value);
    assert.deepEqual(origin.value.markers?.filter(m=>m.closed).map(m=>m.coordinates),[[0,0]]);
    for(const id of ['arc','angle']){
      const value=curve(id);
      assert.ok(value?.ok&&'segments' in value.value);
      const points=value.value.segments.flat();
      assert.ok(points.length>2);
      const [x,y]=points.at(-1)!;
      assert.ok(Math.abs(x)<1e-12&&Math.abs(y-1)<1e-12);
    }
    const nonfinite=curve('nonfinite');
    assert.ok(nonfinite?.ok&&'segments' in nonfinite.value);
    assert.deepEqual(nonfinite.value.segments,[]);
    assert.ok(nonfinite.value.gaps?.some(g=>g.reason==='domain'));
    const unknown=result.result.value.rows.find(r=>r.id==='unknown')?.result;
    assert.ok(unknown&&!unknown.ok);assert.equal(unknown.diagnostic.code,'unknown-symbol');
    assert.equal(curve('unknown'),undefined);
  }
});

test('P11 shuffle: явна пропозиція зберігає multiset, singleton та відхиляє не-список',async()=>{
  const run=createSnapshotEvaluator();
  for(const [source,expected] of [['shuffle([1,2,3])',[1,2,3]],['shuffle([4])',[4]]] as const){
    const out=await run({rows:[{id:'s',source}],realizeShuffle:'s'},()=>false);
    assert.ok(out?.result.ok);
    const result=out.result.value.rows[0].result;
    assert.ok(result.ok&&result.value.kind==='list',JSON.stringify(result));
    assert.deepEqual([...result.value.values].sort(),expected);
    assert.equal(out.result.value.shuffleProposal?.length,1);
  }
  const invalid=await run({rows:[{id:'s',source:'shuffle(1)'}],realizeShuffle:'s'},()=>false);
  assert.ok(invalid?.result.ok);
  assert.equal(invalid.result.value.rows[0].result.ok,false);
  assert.equal(invalid.result.value.shuffleProposal?.length??0,0);
});

test('P11 tone: параметри 440 Гц, нульова огинаюча і відмова до створення вузлів',()=>{
  const frequency:number[]=[],gain:number[]=[],starts:number[]=[],stops:number[]=[];
  let nodes=0;
  const context={
    currentTime:2,destination:{},
    createOscillator(){nodes++;return {
      frequency:{setValueAtTime:(value:number)=>frequency.push(value)},connect(){},
      start:(at:number)=>starts.push(at),stop:(at:number)=>stops.push(at),
    };},
    createGain(){nodes++;return {gain:{
      setValueAtTime:(value:number)=>gain.push(value),linearRampToValueAtTime:(value:number)=>gain.push(value),
    },connect(){}};},
  } as unknown as BaseAudioContext;
  assert.equal(nodes,0);
  for(const invalid of [{frequency:0},{volume:-1},{volume:2}]){
    assert.throws(()=>scheduleTone(context,{...defaultTone,...invalid}));
    assert.equal(nodes,0);
  }
  scheduleTone(context,{...defaultTone,volume:0});
  assert.equal(nodes,2);
  assert.deepEqual(frequency,[440]);assert.deepEqual(gain,[0,0,0,0]);
  assert.deepEqual(starts,[2]);assert.deepEqual(stops,[2.5]);
});

test('P11 log-base: структурований LaTeX із явною основою',()=>{
  assert.deepEqual(row(String.raw`\log_{2}(8)`),{ok:true,value:{kind:'scalar',value:3}});
});

test('P11 midpoint і distance: збіжні точки та нескінченна координата з authored source',()=>{
  assert.deepEqual(row('midpoint((2,4),(2,4))'),{ok:true,value:{kind:'point',coordinates:[2,4]}});
  assert.equal(row('distance((1/0,0),(2,4))').ok,false);
});
