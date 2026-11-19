import test from 'node:test';
import assert from 'node:assert/strict';
import {createCalculatorRuntime} from '../../src/calculator/dependencies.ts';
import {createSnapshotEvaluator} from '../../src/workers/evaluate.ts';
import {isPlotGeometry} from '../../src/workers/protocol.ts';
interface CatalogCase {group:string;name:string;ast?:readonly unknown[];expected?:number}
const {catalog}=await import(new URL('../../experiments/e0/catalog.mjs',import.meta.url).href) as {catalog:CatalogCase[]};
const runtime=createCalculatorRuntime();
function value(source:string,r=runtime){const result=r.evaluate([{id:'a',source}]);assert.ok(result.ok,source);const row=result.value.rows[0].result;assert.ok(row.ok,source+': '+JSON.stringify(row));assert.ok(row.value.kind==='scalar');return row.value.value;}
const near=(a:number,b:number)=>assert.ok(Math.abs(a-b)<=1e-12*Math.max(1,Math.abs(b)),`${a} ≈ ${b}`);
const arithmetic:Record<string,string>={add:'2+3',subtract:'5-2',multiply:'2*3',divide:'6/2',power:'2^3',nthroot:'root(8,3)','log-base':'log(8,2)'};
const sourceFor=(c:typeof catalog[number])=>arithmetic[c.name]??`${c.name}(${c.ast!.slice(1).map((a:unknown)=>Array.isArray(a)?'pi/'+a[2]:a).join(',')})`;
test('P4 every scalar/trig/combinatorics catalog positive uses formula path with independent expected values',()=>{
  const cases=catalog.filter(c=>c.group==='D-10'&&c.ast);
  assert.equal(cases.length,49);
  for(const c of cases)near(value(sourceFor(c)),c.expected as number);
  near(value('tau'),2*Math.PI);near(value('\\tau'),2*Math.PI);near(value('τ'),2*Math.PI);near(value('pi'),Math.PI);near(value('e'),Math.E);
});
test('P4 poles, branches, domains, rounding and finite extreme inputs',()=>{
  near(value('round(-1.5)'),-2);near(value('round(1.5)'),2);near(value('round(-1.25,1)'),-1.3);
  near(value('arccot(0)'),Math.PI/2);near(value('arccot(-1)'),3*Math.PI/4);near(value('arccot(1)'),Math.PI/4);
  near(value('arccot(0)',createCalculatorRuntime('degrees')),90);near(value('arcsin(1)',createCalculatorRuntime('degrees')),90);
  near(value('sin(90)',createCalculatorRuntime('degrees')),1);near(value('sin(pi/2)'),1);
  assert.equal(value('nCr(1000,3)'),166167000);assert.equal(value('nPr(1000,3)'),997002000);
  near(value('mod(-1,5)'),4);near(value('mod(1,-5)'),-4);near(value('sech(1000)'),0);near(value('csch(1000)'),0);near(value('tanh(1000)'),1);
  near(value('arcsch(1e-320)'),Math.LN2-Math.log(1e-320));
  for(const s of ['1/0','log(0)','log(-1)','log(8,1)','ln(0)','sqrt(-1)','root(-1,2)','tan(pi/2)','sec(pi/2)','csc(0)','cot(0)','arcsin(2)','arccos(2)','arccsc(0)','arcsec(0)','artanh(1)','arcosh(0)','arsech(2)','arcsch(0)','arcoth(1)','factorial(-1)','nPr(2,-1)','nCr(2,-1)','gcd(1.2,2)','lcm(1.2,2)','mod(1,0)','round(1,1.2)','exp(1000)','sinh(1000)','factorial(171)']){
    const result=runtime.evaluate([{id:'a',source:s}]);assert.ok(result.ok);assert.equal(result.value.rows[0].result.ok,false,s);
  }
});
test('P4 tan sampling leaves poles disconnected, sine is actually plotted',async()=>{
  const result=await createSnapshotEvaluator()({rows:[{id:'s',source:'y=sin(x)'},{id:'t',source:'y=tan(x)'}],plot:{curves:[],automatic:true,viewport:{xMin:-4,xMax:4,yMin:-5,yMax:5,width:800,height:400}}},()=>false);
  assert.ok(result?.geometry);assert.ok(isPlotGeometry(result.geometry));
  for(const r of result.geometry.curves){assert.ok(r.result.ok&&!('kind' in r.result.value));assert.ok(r.result.value.segments.length,r.id);for(const s of r.result.value.segments){for(const [x,y] of s)near(y,r.id==='s'?Math.sin(x):Math.tan(x));if(r.id==='t')for(let i=1;i<s.length;i++)for(const pole of [-Math.PI/2,Math.PI/2])assert.ok(!(s[i-1][0]<pole&&s[i][0]>pole));}}
});
test('P4 extreme trig arguments do not alias arbitrary finite numbers to poles; exact large Pi phases retain source provenance',()=>{
 // Independent 450-digit mpmath evaluation of the exact Float64 inputs (not
 // the mathematical decimal 10^100 or 10^308, which have different phases).
 const fixtures=[
  ['1e16',[-1.2451734357184064,-1.5970149921083335,1.2825642969061021,-.8031009747835225]],
  ['1e100',[-.4116229628832498,1.0814034693733811,-2.62716992705799,-2.4294077108706733]],
  ['1e308',[-.5086861259107567,-1.1219454419418505,2.205575078213718,-1.9658487799516646]],
 ] as const;
 for(const [argument,expected] of fixtures)for(const [i,name] of ['tan','sec','csc','cot'].entries())near(value(`${name}(${argument})`),expected[i]);
 for(const [source,expected] of [['sin(1e16*pi)',0],['cos(1e16*pi)',1],['tan(1e16*pi)',0],['tan((1e16+1/4)*pi)',1],['cot((1e16+1/4)*pi)',1],['csc((1e16+1/2)*pi)',1],['sin(-(1e16+1/2)*pi)',-1],['cos((1e16+1/3)*pi)',.5]] as const)near(value(source),expected);
 const degrees=createCalculatorRuntime('degrees');near(value('sin(1e16)',degrees),-.9848077530122081);near(value('cos(1e16)',degrees),.17364817766693035);
 for(const source of ['tan((1e16+.5)*pi)','sec((1e16+.5)*pi)','csc(1e16*pi)','cot(1e16*pi)','tan(1e16*pi+pi/2)']){const out=runtime.evaluate([{id:'g',source}]);assert.ok(out.ok);const result=out.value.rows[0].result;assert.ok(!result.ok&&result.diagnostic.code==='domain-error',source);}
 // Simplification must never remove an invalid original operation.
 for(const source of ['sin((1e16+1/0)*pi)','sin(1e308*pi)']){const out=runtime.evaluate([{id:'g',source}]);assert.ok(out.ok);assert.equal(out.value.rows[0].result.ok,false,source);}
});
test('P4 large exact Pi constants have the same numeric value and domain enclosure in Worker geometry',async()=>{
 const source='y=cos(1e16*pi)',out=await createSnapshotEvaluator()({rows:[{id:'g',source}],plot:{automatic:true,curves:[],viewport:{xMin:-2,xMax:2,yMin:.9,yMax:1.1,width:400,height:300}}},()=>false);assert.ok(out?.geometry&&isPlotGeometry(out.geometry));const result=out.geometry.curves[0].result;assert.ok(result.ok&&!('kind'in result.value));assert.equal(result.value.status,'sampled');assert.ok(result.value.segments.length);assert.ok(result.value.segments.flat().every(([,y])=>y===1));
});

test('P4 all circular and hyperbolic branches have independent signed/degree and endpoint fixtures',()=>{
 const radians=createCalculatorRuntime(),degrees=createCalculatorRuntime('degrees');
 const circular=[['sin(30)',.5],['cos(60)',.5],['tan(45)',1],['sec(60)',2],['csc(30)',2],['cot(45)',1]] as const;
 for(const [source,expected] of circular)near(value(source,degrees),expected);
 const inverse=[['arcsin(-0.5)',-Math.PI/6],['arccos(-0.5)',2*Math.PI/3],['arctan(-1)',-Math.PI/4],['arccsc(-2)',-Math.PI/6],['arcsec(-2)',2*Math.PI/3],['arccot(-1)',3*Math.PI/4]] as const;
 for(const [source,expected] of inverse){near(value(source,radians),expected);near(value(source,degrees),expected*180/Math.PI);}
 for(const [name,expected] of [['sinh',.75],['cosh',1.25],['tanh',.6],['csch',4/3],['sech',.8],['coth',5/3]] as const){near(value(`${name}(ln(2))`,radians),expected);near(value(`${name}(ln(2))`,degrees),expected);near(value(`${name}(-ln(2))`),['cosh','sech'].includes(name)?expected:-expected);}
 for(const [name,input] of [['arsinh',.75],['arcosh',1.25],['artanh',.6],['arcsch',4/3],['arsech',.8],['arcoth',5/3]] as const){near(value(`${name}(${input})`,radians),Math.LN2);near(value(`${name}(${input})`,degrees),Math.LN2);if(!['arcosh','arsech'].includes(name))near(value(`${name}(-${input})`),-Math.LN2);}
 for(const [source,expected] of [['arcsin(-1)',-Math.PI/2],['arcsin(1)',Math.PI/2],['arccos(1)',0],['arccos(-1)',Math.PI],['arccsc(-1)',-Math.PI/2],['arcsec(-1)',Math.PI],['arsech(1)',0],['arcosh(1)',0]] as const)near(value(source),expected);
});
test('P4 scalar catalog domain and finite-limit failures remain explicit at both sides of branches',()=>{
 const invalid=['arcsin(1.0000000000000002)','arcsin(-1.0000000000000002)','arccos(-2)','arccsc(0.5)','arccsc(-0.5)','arcsec(-0.5)','arcsec(0.5)','artanh(-1)','artanh(2)','arcosh(-1)','arsech(0)','arsech(-1)','arsech(1.0000000000000002)','arcoth(-1)','arcoth(0.5)','arcoth(-0.5)','arcsch(-0)','csch(0)','coth(0)','sinh(-1000)','cosh(1000)','csch(5e-324)','coth(5e-324)','sin(1e309)','sqrt(-5e-324)','root(1,0)','ln(-5e-324)','log(1,0)','log(1,-2)','log(1,1+1e-16)','round(1,309)','round(1,-309)','factorial(1.5)','nPr(1.5,1)','nPr(2,3)','nCr(2,3)','nCr(2002,1001)','nPr(2002,1001)','lcm(9007199254740991,2)','gcd(1e16,2)'];
 for(const source of invalid){const out=runtime.evaluate([{id:'a',source}]);assert.ok(out.ok);assert.equal(out.value.rows[0].result.ok,false,source);}
 for(const [source,expected] of [['root(-8,3)',-2],['root(-8,-3)',-.5],['factorial(0)',1],['nPr(1000000,0)',1],['nCr(1000000,1000000)',1],['gcd(0,-54,24)',6],['gcd(0,0)',0],['lcm(-6,8)',24],['lcm(0,9007199254740991)',0],['floor(-1.2)',-2],['ceil(-1.2)',-1],['sign(0)',0]] as const)near(value(source),expected);
 const maximum='1.7976931348623157e308',logLimit=Math.LN2+Math.log(Number.MAX_VALUE);
 near(value(`arsinh(${maximum})`),logLimit);near(value(`arsinh(-${maximum})`),-logLimit);near(value(`arcosh(${maximum})`),logLimit);near(value('arcsch(5e-324)'),Math.LN2-Math.log(Number.MIN_VALUE));near(value('arsech(5e-324)'),Math.LN2-Math.log(Number.MIN_VALUE));
 for(const source of [`arcoth(${maximum})`,`arcsch(${maximum})`,`arccot(${maximum})`]){const actual=value(source),expected=1/Number.MAX_VALUE;assert.ok(actual>0);assert.ok(Math.abs(actual-expected)<=expected*1e-12+4*Number.MIN_VALUE,source);}
 near(value('artanh(0.9999999999999999)'),18.714973875118524);near(value('sin(1e308)'),.4533964905016491);near(value('cos(1e308)'),-.8913089376870335);
});
test('P4 decimal rounding preserves the confirmed tie rule without scaled overflow or a manufactured Float64 tie',()=>{
 for(const [source,expected] of [['round(2.5)',3],['round(-2.5)',-3],['round(-1.25,1)',-1.3],['round(0.045,2)',.04],['round(1e308,308)',1e308],['round(1.4e308,-308)',1e308],['round(5e-324,308)',0]] as const)assert.equal(value(source),expected,source);
 for(const source of ['round(1.5e308,-308)','round(-1.5e308,-308)']){const out=runtime.evaluate([{id:'a',source}]);assert.ok(out.ok);assert.equal(out.value.rows[0].result.ok,false,source);}
});
