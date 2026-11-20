import test from 'node:test';
import assert from 'node:assert/strict';
import {createCalculatorRuntime} from '../../src/calculator/dependencies.ts';
import type {CalculatorResult,CalculatorValue} from '../../src/calculator/dependencies.ts';
import {readAnalysis,recordAnalysis} from '../../src/math/analysis/memo.ts';
import {createSnapshotEvaluator} from '../../src/workers/evaluate.ts';
import {createTable,copyTable} from '../../src/calculator/tables/model.ts';
import {calculatorRows} from '../../src/calculator/tables/projection.ts';
import {createMathItem} from '../../src/state/items.ts';
import {isAnalysisEntries,isComputeResponse} from '../../src/workers/protocol.ts';
import {derivative} from '../../src/math/analysis/derivative.ts';
import {integrate} from '../../src/math/analysis/integral.ts';
import {ANALYSIS_LIMITS} from '../../src/math/analysis/values.ts';
import {MathFailure} from '../../src/math/contract.ts';
import {defaultCoordinates} from '../../src/plot/coordinates/settings.ts';
import {prepareSingleExpressionPaste} from '../../src/calculator/editor/clipboard.ts';
import {rowUsesAnalysis} from '../../src/calculator/syntax/analysis-source.ts';
import {sampleExplicitCurve} from '../../src/plot/sampling/explicit.ts';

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
  const computed=ok(worker.evaluate(rows)).rows.map(r=>r.result);
  const entries=structuredClone(memo.entries());assert.ok(isAnalysisEntries(entries));
  const reader=createCalculatorRuntime('radians',undefined,{analysis:readAnalysis(entries)});
  return {entries,reader,computed,results:ok(reader.evaluate(rows)).rows.map(r=>r.result)};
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

test('E7.6 one-sided agreement is sensitive to a scaled corner, not a small smooth slope',()=>{
  const inputs=sources('f(x)=relu(x/10000000)',"f'(0)",'g(x)=1e-7*x',"g'(0)",
    'h(x)=sqrt(x)',"h'(0)","f'(1)");
  const r=ok(createCalculatorRuntime().evaluate(inputs)).rows.map(row=>row.result);
  error(r[1],'domain-error','derivative-undefined');near(scalar(r[3]),1e-7,1e-15);
  error(r[5],'domain-error','derivative-undefined');near(scalar(r[6]),1e-7,1e-15);
  near(derivative(x=>x**4,0),0,1e-15);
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

test('E7.7 an empty or initially decaying prefix is not enough evidence for an improper tail',()=>{
  const {results:r}=analyze(sources('int_0^∞ relu(x-16) dx','int_{-∞}^0 relu(-x-16) dx',
    'int_0^∞ (exp(-x)+relu(x-128)) dx'));
  for(const result of r)error(result,'domain-error','integral-nonconvergence');
});

test('E7.7 off-grid probe breaks dyadic Simpson aliasing on a finite interval',()=>{
  const result=integrate(x=>Math.sin(8*Math.PI*x)**2,0,1,()=>{});
  near(result.value,.5,1e-10);
  assert.ok(Math.abs(result.value-.5)<=result.error&&result.error<1e-9);
});

test('E7.7 ordinary refinement must not accept aliased children',async t=>{
  for(const {cycles,c,a,length,reverse} of [
    {cycles:8,c:1e-6,a:0,length:1},
    {cycles:8,c:8e-7,a:0,length:1},
    {cycles:8,c:1.2e-6,a:0,length:1},
    {cycles:16,c:1e-6,a:0,length:1},
    {cycles:12,c:1.2e-6,a:-1.25,length:2.5},
    {cycles:8,c:1e-6,a:2,length:1.75,reverse:true},
  ]){
    await t.test(JSON.stringify({cycles,c,a,length,reverse}),()=>{
      const f=(x:number)=>{const u=(x-a)/length;return Math.sin(cycles*Math.PI*u)**2+c*u**4;};
      const result=integrate(f,reverse?a+length:a,reverse?a:a+length,()=>{});
      // An integer number of periods of sin², plus the exact quartic area.
      const expected=(reverse?-1:1)*length*(.5+c/5);
      near(result.value,expected,1e-10);
      assert.ok(Math.abs(result.value-expected)<=result.error&&result.error<1e-9,JSON.stringify(result));
    });
  }
});

test('E7.7 agreement of nested quadratures is not enough when their errors cancel',()=>{
  // Exact integral from the even-power moments: 48·(2/9)−91·(2/7).
  const expected=-46/3;
  const result=integrate(x=>48*x**8-91*x**6,-1,1,()=>{});
  near(result.value,expected,1e-10);
  assert.ok(Math.abs(result.value-expected)<=result.error&&result.error<1e-9,JSON.stringify(result));
});

test('E7.7 bounded refinement refuses an unresolved integral and honors interruption',()=>{
  const coarse=2**52;
  assert.throws(()=>integrate(x=>(x-coarse)**2,coarse,coarse+2,()=>{}),
    (e:unknown)=>e instanceof MathFailure&&e.diagnostic.code==='domain-error'&&e.diagnostic.reason==='integral-nonconvergence');
  for(const [b,code,reason] of [[1,'operation-budget','integral-budget'],
    [Infinity,'domain-error','integral-nonconvergence']] as const){
    let samples=0;
    assert.throws(()=>integrate(x=>{samples++;return Math.sin(1234567*x)**2;},0,b,()=>{}),
      (e:unknown)=>e instanceof MathFailure&&e.diagnostic.code===code&&e.diagnostic.reason===reason);
    assert.equal(samples,ANALYSIS_LIMITS.evaluations);
  }
  const interrupted=new MathFailure('time-budget','test deadline');
  let samples=0,checks=0;
  assert.throws(()=>integrate(x=>{samples++;return Math.sin(1234567*x)**2;},0,1,()=>{
    if(++checks===8)throw interrupted;
  }),(e:unknown)=>e===interrupted);
  assert.equal(samples,7,'a rejected budget/cancellation check cannot evaluate another sample');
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

test('E7.8 a shared exact-work refusal stays in its row, even when a later row publishes the same aggregate',()=>{
  const a=String.raw`sum_(n=1)^400 ((-8)^{\frac{1}{3}})`;
  const b=String.raw`sum_(n=1)^400 ((-8)^{\frac{1}{3}}+1)`;
  const rows=sources(`(${a})+(${b})`,b,b,`y=x+(${b})`);
  const {computed,results,reader}=analyze(rows);
  for(const r of [computed,results]){
    error(r[0],'operation-budget');
    assert.match(!r[0].ok?r[0].diagnostic.message:'',/точної перевірки показника/);
    assert.equal(scalar(r[1]),-400);assert.equal(scalar(r[2]),-400);
  }
  const curve=ok(reader.prepareExplicitCurve(rows[3],rows));
  assert.equal(ok(reader.evaluateExplicitCurve(curve,2)),-398);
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

test('E7.9 native regression skips a blank, never an unknown or malformed cell',()=>{
  const base=createTable(['x_1','y_1'],3);
  for(const middle of ['', 'q', '1+']){
    const table=copyTable({...base,columns:base.columns.map((c,j)=>({...c,cells:c.cells.map((cell,i)=>({...cell,source:(j?['1',middle,'5']:['-1','0','1'])[i]}))}))});
    const rows=calculatorRows([table,createMathItem('y_1~m x_1+b','fit')]);
    const {computed,results}=analyze(rows);
    const index=(id:string)=>rows.findIndex(row=>row.id===id);
    for(const r of [computed,results]){
      const column=ok(r[index(table.columns[1].id)]);
      assert.equal(column.kind,'list');assert.deepEqual(column.slots?.positions,[0,2]);
      const fit=r[index('fit')];
      if(middle){
        const cell=r[index(table.columns[1].cells[1].id)];
        error(cell,middle==='q'?'unknown-symbol':'syntax-error');
        assert.deepEqual(column.slots?.errors?.map(e=>e.position),[1]);
        assert.equal(column.slots?.errors?.[0].diagnostic.reason,middle==='q'?'table-cell:unknown-symbol':'table-cell:syntax-error');
        error(fit,'domain-error','regression-cell-error');
      }else{
        assert.equal(column.slots?.errors?.length??0,0);
        const v=ok(fit);assert.equal(v.kind,'regression');
        near(v.parameters.find(p=>p.name==='m')!.value,2,1e-8);
        near(v.parameters.find(p=>p.name==='b')!.value,3,1e-8);
      }
    }
  }
});

test('E7.9 finite tiny residuals and response variation are not rounded to a perfect or constant fit',()=>{
  const fit=ok(analyze(sources('L=[0,1,2]','M=[1e-200,2e-200,4e-200]','M~m L+b')).results[2]);
  assert.equal(fit.kind,'regression');
  near(fit.parameters.find(p=>p.name==='m')!.value/1e-200,1.5,1e-8);
  near(fit.parameters.find(p=>p.name==='b')!.value/1e-200,5/6,1e-8);
  fit.residuals.forEach((value,i)=>near(value/1e-200,[1/6,-1/3,1/6][i],1e-8));
  near(fit.rmse/1e-200,Math.sqrt(1/18),1e-8);
  assert.notEqual(fit.rSquared,null);near(fit.rSquared!,27/28,1e-8);
});

test('E7.9 refuses numerically non-affine basis probes rather than reporting a worse least-squares fit',()=>{
  // At a=2 all predictions are exactly [2,4,6] (SSE=0). The Float64
  // basis at a=1 instead gives [0,2,4], not a column we can extrapolate.
  assert.deepEqual([1,2,3].map(x=>(1e16+2*x)-1e16),[2,4,6]);
  const {computed,results}=analyze(sources('L=[1,2,3]','M=[2,4,6]',
    'M~(10000000000000000+a*L)-10000000000000000','M~(16+b*L)-16'));
  for(const r of [computed,results]){
    error(r[2],'domain-error','regression-nonconvergence');
    const fit=ok(r[3]);assert.equal(fit.kind,'regression');near(fit.parameters[0].value,2,1e-8);
    near(fit.rmse,0,1e-8);
  }

  const offset=analyze(sources('L=[1,2,3]','M=[10000000000000002,10000000000000004,10000000000000006]',
    'M~10000000000000000+a*L','M~10000000000000000+4*b+0*L'));
  for(const r of [offset.computed,offset.results]){
    error(r[2],'domain-error','regression-nonconvergence');
    const fit=ok(r[3]);assert.equal(fit.kind,'regression');near(fit.parameters[0].value,1,1e-8);
    assert.deepEqual(fit.residuals,[-2,0,2]);near(fit.rmse,Math.sqrt(8/3),1e-8);
    assert.equal(fit.rSquared,0);
  }
});

test('E7.9 an exact Float64 fit remains optimal despite final rounded superposition',()=>{
  const {computed,results}=analyze(sources('u=1/4503599627370496','v=1/1048576','L=[1,2,3]',
    'M=[1+v,1+2*v+u,1+3*v+u]','M~1+a*L'));
  const u=2**-52,v=2**-20;
  for(const r of [computed,results]){
    const fit=ok(r[4]);assert.equal(fit.kind,'regression');
    const a=fit.parameters[0].value;
    assert.deepEqual([1+a,1+2*a,1+3*a],[1+v,1+2*v+u,1+3*v+u]);
    assert.deepEqual(fit.residuals,[0,0,0]);assert.equal(fit.rmse,0);assert.equal(fit.rSquared,1);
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

test('E7.10 a zero Gauss–Newton step is not enough at a maximum or mixed-direction saddle',()=>{
  const {results:r}=analyze(sources('L=[-1,0,1]','M=[1,2,1]',
    // With t=a-1, SSE=6-6t²+3t⁴. Reversing the sign of t² instead gives SSE=6+10t²+3t⁴.
    'M~(a-1)*L+(a-1)^2','M~(b-1)*L-(b-1)^2',
    // The coordinate directions have positive curvature but moving both parameters together lowers SSE.
    'M~(c-1)*L+(d-1)*(L^2-0.5)+5*(c-1)*(d-1)'));
  error(r[2],'domain-error','regression-nonconvergence');
  const minimum=ok(r[3]);assert.equal(minimum.kind,'regression');
  near(minimum.parameters[0].value,1,1e-9);near(minimum.rmse,Math.SQRT2,1e-9);
  error(r[4],'domain-error','regression-nonconvergence');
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

test('E7.22 only free RHS uses can refer to the unbound with name',()=>{
  const {results:r}=analyze(sources('a+1 with a=(sum_(a=1)^2 a)','a+1 with a=(sum_(a=1)^a a)',
    'a+1 with a=(a for a=[2])[1]'));
  assert.equal(scalar(r[0]),4);error(r[1],'cyclic-dependency','with-cycle');
  assert.equal(scalar(r[2]),3);
});

test('E7.22/E7.8 memo distinguishes authored fractions from identical Float64 decimals in both orders',()=>{
  for(const rational of ['1/3','2/6','(sqrt(2)^2)/6']){
    const compare=[rational,'0.333333333333333','0.3333333333333333'];
    for(const ordered of [compare,[...compare].reverse()]){
      const rows=sources(...ordered.flatMap(a=>[`((-8)^a) with a=${a}`,`(sum_(n=1)^1 ((-8)^{t with t=a})) with a=${a}`]));
      const {computed,results}=analyze(rows);
      for(const r of [computed,results])for(let i=0;i<r.length;i++){
        if(ordered[i>>1]===rational)assert.equal(scalar(r[i]),-2);
        else error(r[i],'domain-error','complex-in-real');
      }
    }
  }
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

test('E7.23 surrounding delimiters do not hide recursive cases or a missing base',()=>{
  const {computed,results}=analyze(sources('p(n)=((cases(n<=1:1,n*p(n-1))))','p(5)',
    'g(n)=(cases(n>0:g(n-1),g(n)))'));
  for(const r of [computed,results]){
    assert.equal(scalar(r[1]),120);error(r[2],'domain-error','recursion-no-base');
  }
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

test('E7.24 complex exp checks the finite components, not the overflowing polar radius',()=>{
  const rows=sources('exp(710+i*pi/4)','exp(710+i*pi/2)','exp(711+i*pi/4)');
  const r=ok(createCalculatorRuntime('radians',undefined,{complexMode:true}).evaluate(rows)).rows.map(row=>row.result);
  const v=ok(r[0]);assert.equal(v.kind,'complex');
  // Independent high-precision reference: e^710 / sqrt(2).
  for(const c of [v.re,v.im])near(c/1e308,1.5796728482882015,1e-14);
  error(r[1],'nonfinite-result');error(r[2],'nonfinite-result');
});

test('E7.24 complex multiply and divide recover finite components after intermediate overflow',()=>{
  const rows=sources('(1.5e308+0i)/(0.75+0.75i)','(1.7e308+1e307i)*(1.06+0.2i)',
    '(1.7e308+0i)*(1.06+0i)','(1.5e308+0i)/(0.75+0i)','(1+i)*(1-i)');
  const r=ok(createCalculatorRuntime('radians',undefined,{complexMode:true}).evaluate(rows)).rows.map(row=>row.result);
  const scaled=(i:number,re:number,im:number)=>{
    const v=ok(r[i]);assert.equal(v.kind,'complex');
    near(v.re/1e308,re,5e-15);near(v.im/1e308,im,5e-15);
  };
  scaled(0,1,-1);scaled(1,1.782,.446);
  error(r[2],'nonfinite-result');error(r[3],'nonfinite-result');
  assert.deepEqual(ok(r[4]),{kind:'complex',re:2,im:0});
});

test('E7.24 complex division preserves a representable component even when the denominator ratio underflows',()=>{
  const rows=sources('Im((1e308+0i)/(1e200+1e-200i))/1e-292','Re((1e308+0i)/(1e-200+1e200i))/1e-292',
    '(1e308+0i)/(1e200+1e-200i)','Im((1+0i)/(1e200+1e-200i))',
    'Im((1e308+0i)/(1e120+1e-200i))/1e-132','(5e-324+5e-324i)/(1+i)','(1+i)/(0+0i)',
    'Im((1e308+2e-12i)/(1e120+1e-200i))/1e-132');
  const r=ok(createCalculatorRuntime('radians',undefined,{complexMode:true}).evaluate(rows)).rows.map(row=>row.result);
  // |b|² rounds to 1e400 in real arithmetic; the small nonzero
  // component is ±(1e308·1e-200)/1e400 = ±1e-292.
  near(scalar(r[0]),-1,1e-14);near(scalar(r[1]),1,1e-14);
  const z=ok(r[2]);assert.equal(z.kind,'complex');near(z.re/1e108,1,1e-14);near(z.im/1e-292,-1,1e-14);
  assert.equal(scalar(r[3]),0);
  near(scalar(r[4]),-1,1e-14);
  assert.deepEqual(ok(r[5]),{kind:'complex',re:Number.MIN_VALUE,im:0});
  error(r[6],'domain-error','divide-by-zero');
  near(scalar(r[7]),1,1e-14); // The other term contributes +2e-132, not the whole result.
});

test('E7.25 explicit sampling respects a scalar projection of a closed complex subexpression',async()=>{
  const rows=sources('y=x+Re(sqrt(-1))');
  const runtime=createCalculatorRuntime('radians',undefined,{complexMode:true});
  const viewport={xMin:-2,xMax:2,yMin:-3,yMax:3,width:128,height:128};
  const curve=ok(runtime.prepareExplicitCurve(rows[0],rows));
  const result=await sampleExplicitCurve(curve,viewport);
  assert.equal(result.status,'sampled');assert.deepEqual(result.gaps,[]);
  assert.equal(result.segments.length,1);
  assert.deepEqual(result.segments[0][0],[-2,-2]);assert.deepEqual(result.segments[0].at(-1),[2,2]);
  for(const [x,y] of result.segments[0])assert.equal(y,x);
});

test('analysis scheduling looks only at math inside presentation templates',()=>{
  const row={id:'label',source:'y=x'};
  assert.equal(rowUsesAnalysis({...row,presentation:{curveLabel:"x' with ∫ or ~"}}),false);
  assert.equal(rowUsesAnalysis({...row,presentation:{curveLabel:"x' with ∫ or ~ = ${2}"}}),false);
  assert.equal(rowUsesAnalysis({...row,presentation:{curveLabel:'sum = ${sum_(n=1)^{2} n}'}}),true);
  assert.equal(rowUsesAnalysis({...row,presentation:{pointSize:'sum_(n=1)^2 n'}}),true);
});
