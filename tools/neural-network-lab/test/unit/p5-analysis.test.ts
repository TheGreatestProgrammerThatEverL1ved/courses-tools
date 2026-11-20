import test from 'node:test';
import assert from 'node:assert/strict';
import {createCalculatorRuntime} from '../../src/calculator/dependencies.ts';
import type {CalculatorResult,CalculatorValue} from '../../src/calculator/dependencies.ts';
import {readAnalysis,recordAnalysis} from '../../src/math/analysis/memo.ts';
import {createSnapshotEvaluator} from '../../src/workers/evaluate.ts';
import {createTable,copyTable} from '../../src/calculator/tables/model.ts';
import {calculatorRows} from '../../src/calculator/tables/projection.ts';
import {createMathItem} from '../../src/state/items.ts';
import {isComputeResponse} from '../../src/workers/protocol.ts';
import {derivative} from '../../src/math/analysis/derivative.ts';
import {defaultCoordinates} from '../../src/plot/coordinates/settings.ts';
import {prepareSingleExpressionPaste} from '../../src/calculator/editor/clipboard.ts';

const sources=(...rows:string[])=>rows.map((source,i)=>({id:`row-${i}`,source}));
function ok<T>(r:CalculatorResult<T>):T{assert.ok(r.ok,JSON.stringify(r));return r.value;}
function error(r:CalculatorResult<unknown>,code:string,reason?:string){
  assert.ok(!r.ok,JSON.stringify(r));assert.equal(r.diagnostic.code,code);if(reason)assert.equal(r.diagnostic.reason,reason);
}
function scalar(r:CalculatorResult<CalculatorValue>){const v=ok(r);assert.equal(v.kind,'scalar');return v.value;}
const near=(actual:number,expected:number,eps:number)=>assert.ok(Math.abs(actual-expected)<=eps,`${actual} ≠ ${expected} ± ${eps}`);
function analyze(rows:ReturnType<typeof sources>|ReturnType<typeof calculatorRows>){
  const memo=recordAnalysis();
  const worker=createCalculatorRuntime('radians',undefined,{analysis:memo.access,collectAnalysis:true});
  ok(worker.evaluate(rows));
  const entries=memo.entries(),reader=createCalculatorRuntime('radians',undefined,{analysis:readAnalysis(entries)});
  return {entries,reader,results:ok(reader.evaluate(rows)).rows.map(r=>r.result)};
}

test('E7.6 prime point, function, Leibniz, chain rule, local domain and dependency',()=>{
  const inputs=sources('f(x)=x^2',"a=f'(2)",'a^2','g(x)=f(x+1)',"g'(2)",'h(x)=abs(x)',"b=h'(0)",'b+2',"f'",'d/dx x^2');
  const rt=createCalculatorRuntime(),r=ok(rt.evaluate(inputs)).rows.map(r=>r.result);
  assert.equal(scalar(r[1]),4);assert.equal(scalar(r[2]),16);assert.equal(scalar(r[4]),6);
  error(r[6],'domain-error','derivative-undefined');error(r[7],'dependency-error');
  assert.equal(ok(rt.evaluateExplicitCurve(ok(rt.prepareExplicitCurve(inputs[8],inputs)),2)),4);
  assert.equal(ok(rt.evaluateExplicitCurve(ok(rt.prepareExplicitCurve(inputs[9],inputs)),2)),4);
  near(derivative(x=>x*x,2),4,2e-7);
  const numeric=ok(rt.evaluate(sources('f(x)=sinh(x)',"f'(0)")));
  near(scalar(numeric.rows[1].result),1,2e-7);
});

test('E7.7 typed integral: explicit projection, finite/reverse/zero/tail, pole and divergent tail',()=>{
  const inputs=sources('d=int_0^1 x^2 dx','measurementValue(d)','measurementError(d)','d+1','(d,0)','y=d*x',
    'int_1^0 x^2 dx','int_1^1 (1/(x-1)) dx','int_0^∞ exp(-x) dx','int_{-1}^1 (1/x) dx','int_1^∞ (1/x) dx');
  const {reader,results:r}=analyze(inputs);
  for(const [i,expected] of [[0,1/3],[6,-1/3],[7,0],[8,1]]){
    const v=ok(r[i]);assert.equal(v.kind,'measurement');near(v.value,expected,1e-8);
    assert.ok(v.error>=0&&v.error<=1e-8);assert.ok(Math.abs(v.value-expected)<=v.error);
  }
  near(scalar(r[1]),1/3,1e-8);assert.ok(scalar(r[2])>=0);
  error(r[3],'invalid-type');error(r[4],'invalid-type');
  error(reader.preparePlot(inputs[5],inputs),'invalid-type');
  error(r[9],'domain-error','integral-domain');error(r[10],'domain-error','integral-nonconvergence');
});

test('E7.8 aggregate identities, nested lexical index, dependency, limits and overflow',()=>{
  const inputs=sources('n=9','s=sum_(n=1)^4 n','prod_(n=1)^4 n','sum_(n=1)^4(n+sum_(n=1)^n n)','n+s',
    'sum_(n=3)^2 n','prod_(n=3)^2 n','sum_(n=0.5)^4 n','prod_(n=1)^400 100','sum_(n=1)^{250001} n',
    '(sum_(n=1)^m n) with m=4');
  const {results:r}=analyze(inputs);
  for(const [i,n] of [[0,9],[1,10],[2,24],[3,30],[4,19],[5,0],[6,1],[10,10]])assert.equal(scalar(r[i]),n);
  error(r[7],'domain-error','integer-bounds');error(r[8],'nonfinite-result');error(r[9],'operation-budget');
  error(ok(createCalculatorRuntime().evaluate(inputs)).rows[1].result,'invalid-input','analysis-pending');
});

test('E7.9 native table coefficients, paired sparse slots, revision update and audited quality',()=>{
  const t=createTable(['x_1','y_1'],4);
  const table=(ys:string[])=>copyTable({...t,columns:t.columns.map((c,j)=>({...c,cells:c.cells.map((cell,i)=>({...cell,source:(j?ys:['-1','0','','1'])[i]}))}))});
  const items=[createMathItem('y_1~m x_1+b','fit'),createMathItem('q=m+b','dependent')];
  const first=calculatorRows([...items,table(['-1','1','','3'])]),second=calculatorRows([...items,table(['0','2','','2'])]);
  const result=analyze(first),fit=(rows:typeof first,r:typeof result)=>ok(r.results[rows.findIndex(row=>row.id==='fit')]);
  const f=fit(first,result);assert.equal(f.kind,'regression');assert.equal(f.method,'linear');near(f.parameters.find(p=>p.name==='m')!.value,2,1e-8);
  near(f.parameters.find(p=>p.name==='b')!.value,1,1e-8);near(f.rmse,0,1e-8);assert.equal(f.rSquared,1);
  near(scalar(result.results[first.findIndex(row=>row.id==='dependent')]),3,1e-8);
  const updated=fit(second,analyze(second));assert.equal(updated.kind,'regression');
  updated.residuals.forEach((v,i)=>near(v,[-1/3,2/3,-1/3][i],1e-8));
  near(updated.rmse,Math.SQRT2/3,1e-8);near(updated.rSquared!,.75,1e-8);
  const noOld=ok(result.reader.evaluate(second)).rows.find(row=>row.id==='fit')!;
  error(noOld.result,'invalid-input','analysis-missing');
  const singular=analyze(sources('L=[1,1,1]','M=[0,1,2]','M~m L+b')).results;
  error(singular[2],'domain-error','regression-rank');
  const constant=ok(analyze(sources('L=[1,2,3]','M=[5,5,5]','M~m L+b')).results[2]);
  assert.equal(constant.kind,'regression');assert.equal(constant.rSquared,null);near(constant.rmse,0,1e-8);
  const aliases=analyze(sources('L=[1,2,3]','M=[5,10,15]','M~n_{local0} L','M~n_{local1} L')).results;
  for(let i=2;i<4;i++){
    const fit=ok(aliases[i]);assert.equal(fit.kind,'regression');
    assert.equal(fit.parameters[0].name,`n_local${i-2}`);near(fit.parameters[0].value,5,1e-8);
  }
});

test('E7.10 nonlinear fit: independent exponential optimum, rank, constant response, nonconvergence',()=>{
  const x='L=[0,1,2,3]';
  const y='M=[2,3.2974425414002564,5.43656365691809,8.963378140676129]';
  const result=ok(analyze(sources(x,y,'M~a exp(b L)')).results[2]);
  assert.equal(result.kind,'regression');assert.equal(result.method,'nonlinear');
  near(result.parameters.find(p=>p.name==='a')!.value,2,1e-7);near(result.parameters.find(p=>p.name==='b')!.value,.5,1e-7);
  result.residuals.forEach(r=>near(r,0,1e-8));near(result.rmse,0,1e-8);
  error(analyze(sources(x,y,'M~(a+b) exp(L)')).results[2],'domain-error','regression-rank');
  error(analyze(sources(x,'M=[4,4,4,4]','M~a exp(b L)')).results[2],'domain-error','regression-constant-response');
  error(analyze(sources(x,'M=[-1,-2,-3,-4]','M~exp(a L)')).results[2],'domain-error','regression-nonconvergence');
});

test('E7.22 with nested lexical evaluation, missing/cycle and capture refusals',()=>{
  const r=ok(createCalculatorRuntime().evaluate(sources('a=9','a+1 with a=2','a','2*((a+b with a=2) with b=3)',
    'x+1 with x=2','x+u with x=2','z+1 with z=z+1','f(a)=a+1 with a=2',
    '(x+1 with x=2) with x=3','g(a,b)=a+b','g(x+1 with x=2,5)','cases((x>0 with x=1):2,0)','(-8)^{a with a=1/3}'))).rows.map(r=>r.result);
  for(const [i,n] of [[0,9],[1,3],[2,9],[3,10],[4,3]])assert.equal(scalar(r[i]),n);
  error(r[5],'unknown-symbol');error(r[6],'cyclic-dependency','with-cycle');
  error(r[7],'invalid-symbol','with-capture');error(r[8],'invalid-symbol','with-capture');
  assert.equal(scalar(r[10]),8);assert.equal(scalar(r[11]),2);assert.equal(scalar(r[12]),-2);
  const pasted=prepareSingleExpressionPaste('a with a=2');assert.ok(pasted.ok);
  assert.equal(scalar(ok(createCalculatorRuntime().evaluate(sources(pasted.latex))).rows[0].result),2);
});

test('E7.5/E7.22 closed long dependencies reach curves without per-sample analysis or eager failure',()=>{
  for(const [source,x,expected] of [
    ['y=(sum_(n=1)^m n)*x with m=4',2,20],
    ['f(x)=x+sum_(n=1)^4 n',2,12],
    ['y=cases(x<=2:x,measurementValue(int_0^1 1/(x-0.5) dx))',1,1],
  ] as const){
    const rows=sources(source),{reader}=analyze(rows);
    const curve=ok(reader.prepareExplicitCurve(rows[0],rows));
    assert.equal(ok(reader.evaluateExplicitCurve(curve,x)),expected);
    if(source.includes('cases'))error(reader.evaluateExplicitCurve(curve,3),'domain-error','integral-domain');
  }
});

test('E7.23 authored recursion, Fibonacci with F(0)=F(1)=1, depth/overflow/no base and dependencies',()=>{
  const {results:r}=analyze(sources('p(n)=cases(n<=1:1,n*p(n-1))','a=p(5)','a+1',
    'F(n)=cases(n<=1:1,F(n-1)+F(n-2))','F(40)','g(n)=cases(n>0:g(n-1),g(n))','g(5)',
    'h(n)=cases(n=0:0,h(n-1))','h(140)','k(n)=cases(n<=1:2,10000*k(n-1))','k(100)',
    'j(n)=cases(n=0:0,j(n))','j(2)','u(n)=cases(n>=40000:1,u(2*n+1)+u(2*n+2))','u(0)'));
  assert.equal(scalar(r[1]),120);assert.equal(scalar(r[2]),121);assert.equal(scalar(r[4]),165580141);
  error(r[5],'domain-error','recursion-no-base');error(r[6],'dependency-error');
  error(r[8],'depth-budget','recursion-depth');
  error(r[10],'nonfinite-result');error(r[12],'domain-error','recursion-cycle');
  error(r[14],'operation-budget','recursion-steps');
});

test('E7.24–25 complex principal operations, real refusals and unscaled world coordinates',async()=>{
  const inputs=sources('1+i','d=i^2','c=1/i','conj(1+i)','Re(1+i)','Im(1+i)','abs(3+4i)','arg(i)','arg(0)',
    'sqrt(-1)','ln(-1)','exp(i*pi)','root(-8,3)','exp(1000+i)','(i,0)');
  const r=ok(createCalculatorRuntime('radians',undefined,{complexMode:true}).evaluate(inputs)).rows.map(r=>r.result);
  const z=(i:number,re:number,im:number,eps=0)=>{const v=ok(r[i]);assert.equal(v.kind,'complex');near(v.re,re,eps);near(v.im,im,eps);};
  z(0,1,1);z(1,-1,0);z(2,0,-1);z(3,1,-1);z(9,0,1);z(10,0,Math.PI);z(11,-1,0,1e-14);z(12,1,Math.sqrt(3),1e-14);
  assert.equal(scalar(r[4]),1);assert.equal(scalar(r[5]),1);assert.equal(scalar(r[6]),5);near(scalar(r[7]),Math.PI/2,1e-14);
  error(r[8],'domain-error','arg-zero');error(r[13],'nonfinite-result');error(r[14],'invalid-type');
  error(ok(createCalculatorRuntime().evaluate(inputs)).rows[0].result,'domain-error','complex-in-real');
  const viewport={xMin:-2,xMax:2,yMin:-20,yMax:20,width:810,height:280};
  const response=await createSnapshotEvaluator()({rows:[inputs[0]],complexMode:true,plot:{curves:[],automatic:true,viewport}},()=>false);
  assert.deepEqual(response?.geometry?.curves[0].result,{ok:true,value:{kind:'point',coordinates:[1,1]}});
  assert.equal(isComputeResponse({type:'result',sessionId:'s',requestId:'r',documentEpoch:0,mathRevision:1,inputRevision:0,viewportRevision:0,...response}),true);
  const logView={...viewport,xMin:.1,xMax:100,coordinates:{...defaultCoordinates,x:{...defaultCoordinates.x,scale:'log' as const}}};
  const logResponse=await createSnapshotEvaluator()({rows:sources('-1+i'),complexMode:true,plot:{curves:[],automatic:true,viewport:logView}},()=>false);
  assert.ok(logResponse?.result.ok);
  assert.deepEqual(ok(logResponse.result.value.rows[0].result),{kind:'complex',re:-1,im:1});
  error(logResponse.geometry!.curves[0].result,'domain-error','complex-log-axis');
});
