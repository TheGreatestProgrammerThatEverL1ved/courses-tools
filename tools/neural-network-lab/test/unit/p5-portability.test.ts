import test from 'node:test';
import assert from 'node:assert/strict';
import {createDocumentStore} from '../../src/state/store.ts';
import {createMathItem,createTextItem} from '../../src/state/items.ts';
import {createEmptyDocument} from '../../src/state/document.ts';
import {exportPortable,readPortable} from '../../src/persistence/serialize.ts';
import {calculatorRows} from '../../src/calculator/tables/projection.ts';
import {createCalculatorRuntime} from '../../src/calculator/dependencies.ts';
import {recordAnalysis} from '../../src/math/analysis/memo.ts';
import type {PortableWork} from '../../src/persistence/schema.ts';

const capture=(store:ReturnType<typeof createDocumentStore>)=>{
  const {document,workspace,session:selection,work,resources}=store.getSnapshot();
  return {document,workspace,selection,work,resources};
};
const omit=(data:PortableWork,...capabilities:string[])=>new Blob([JSON.stringify({...data,
  requiredCapabilities:data.requiredCapabilities.filter(c=>!capabilities.includes(c))})]);

test('P5 authored modes/history/capabilities and fresh analyses after import',async()=>{
  const store=createDocumentStore();
  store.setExpressionSource('1+i');
  store.dispatch({type:'add-items',items:[createMathItem('d=int_0^1 x^2 dx','integral'),createMathItem('measurementValue(d)','projection'),
    createMathItem('F(n)=cases(n<=1:1,F(n-1)+F(n-2))','recur'),createMathItem('F(40)','fib'),
    createMathItem('L=[0,1,2]','predictor'),createMathItem('M=[1,3,5]','target'),createMathItem('M~m L+b','fit')]});
  const revision=store.getSnapshot().versions.mathRevision;
  store.dispatch({type:'set-complex-mode',enabled:true});
  assert.equal(store.getSnapshot().versions.mathRevision,revision+1);
  assert.ok(store.undo());assert.equal(store.getSnapshot().document.complexMode,undefined);
  assert.ok(store.redo());assert.equal(store.getSnapshot().document.complexMode,true);
  const {document,workspace,session:selection,work,resources}=store.getSnapshot();
  const file=await exportPortable({document,workspace,selection,work,resources});
  const original=await file.text(),data=JSON.parse(original);
  assert.ok(data.requiredCapabilities.includes('calculator.analysis.v1'));
  assert.ok(data.requiredCapabilities.includes('calculator.complex.v1'));
  assert.equal(data.document.complexMode,true);
  assert.doesNotMatch(original,/"(?:entries|residuals|parameters|geometry|rmse|requestId|measurement)"\s*:/);
  const restored=await readPortable(file);assert.deepEqual(restored.document,document);
  store.replaceWork(restored);assert.equal(store.getSnapshot().versions.documentEpoch,1);assert.equal(store.getSnapshot().history.undoDepth,0);
  const recorder=recordAnalysis(),runtime=createCalculatorRuntime('radians',undefined,{complexMode:true,analysis:recorder.access});
  const d=runtime.evaluate(calculatorRows(restored.document.items));assert.ok(d.ok);
  const value=(id:string)=>{const r=d.value.rows.find(r=>r.id===id)!.result;assert.ok(r.ok);return r.value;};
  assert.deepEqual(value('fib'),{kind:'scalar',value:165580141});
  assert.equal(value('fit').kind,'regression');
  assert.deepEqual(value('editor-expression'),{kind:'complex',re:1,im:1});
  const v=value('projection');assert.equal(v.kind,'scalar');assert.ok(Math.abs(v.value-1/3)<=1e-8);
  for(const bad of ['calculator.extended-real.v1','calculator.analysis.v1','calculator.complex.v1','future.unknown']){
    const candidate=JSON.parse(original);
    candidate.requiredCapabilities=candidate.requiredCapabilities.filter((c:string)=>c!==bad);
    if(bad.startsWith('future'))candidate.requiredCapabilities.push(bad);
    await assert.rejects(readPortable(new Blob([JSON.stringify(candidate)])),/capability/);
  }
  data.document.complexMode=false;
  await assert.rejects(readPortable(new Blob([JSON.stringify(data)])),/режим/);
});

test('released P4 literal labels are not P5 expressions, and invalid interpolation drafts round-trip unchanged',async()=>{
  const pointLabel="Bob's point ~ Re(z) with ∫",curveLabel='point ${2+3} ~ sum_(n=1)^4 n';
  const store=createDocumentStore({...createEmptyDocument(),items:[
    {...createMathItem('(1,2)','point'),presentation:{pointLabel,curveLabel}},
  ]});
  const previous=JSON.parse(await (await exportPortable(capture(store))).text()) as PortableWork;
  assert.ok(previous.requiredCapabilities.includes('plot.dependent-presentation.v1'));
  assert.ok(!previous.requiredCapabilities.includes('calculator.analysis.v1'));
  assert.ok(!previous.requiredCapabilities.includes('calculator.complex.v1'));
  const old=await readPortable(omit(previous,'calculator.analysis.v1','calculator.complex.v1'));
  assert.deepEqual(old.document,capture(store).document);
  const result=createCalculatorRuntime().evaluate(calculatorRows(old.document.items));
  assert.ok(result.ok);
  assert.deepEqual(result.value.rows[0].presentationResult?.curveLabel,{ok:true,value:'point 5 ~ sum_(n=1)^4 n'});

  const draft="Bob's draft ${\\operatorname{Re}(2)} ${sum_{n=1}^4";
  store.dispatch({type:'set-presentation',id:'point',sources:{pointLabel:draft,curveLabel}});
  const file=await exportPortable(capture(store)),data=JSON.parse(await file.text()) as PortableWork;
  assert.ok(data.requiredCapabilities.includes('calculator.analysis.v1'));
  assert.ok(data.requiredCapabilities.includes('calculator.complex.v1'));
  assert.deepEqual((await readPortable(file)).document,capture(store).document);
  await assert.rejects(readPortable(omit(data,'calculator.analysis.v1')),/calculator\.analysis\.v1/);
});

test('P5 semantics cannot be silently reclassified as released legacy math when profile markers are removed',async()=>{
  const regressions=createDocumentStore({...createEmptyDocument(),items:[
    createMathItem('L=[0,1,2]','x'),createMathItem('M=[1,3,5]','y'),createMathItem('M~m L+b','fit'),
  ]});
  const regression=JSON.parse(await (await exportPortable(capture(regressions))).text()) as PortableWork;
  const extended='calculator.extended-real.v1';
  assert.ok(regression.requiredCapabilities.includes('calculator.analysis.v1'));
  for(const removed of [[extended],[extended,'calculator.analysis.v1']]){
    await assert.rejects(readPortable(omit(regression,...removed)),/calculator\.extended-real\.v1/);
  }
  const complex=createDocumentStore({...createEmptyDocument(),items:[createMathItem('Re\\left(2+i\\right)','complex')]});
  const complexSource=JSON.parse(await (await exportPortable(capture(complex))).text()) as PortableWork;
  assert.ok(complexSource.requiredCapabilities.includes('calculator.complex.v1'));
  await assert.rejects(readPortable(omit(complexSource,extended,'calculator.complex.v1')),/calculator\.extended-real\.v1/);
  const modeWithRows=createDocumentStore({...createEmptyDocument(),complexMode:true,items:[createMathItem('1+i','complex')]});
  const modeWithSource=JSON.parse(await (await exportPortable(capture(modeWithRows))).text()) as PortableWork;
  await assert.rejects(readPortable(omit(modeWithSource,extended)),/calculator\.extended-real\.v1/);
});

test('P5 complex mode without mathematical items needs no syntax profile marker',async()=>{
  for(const items of [[],[createTextItem('folder',"Bob's folder"),createTextItem('note','Note: Re(z) ~ z')]]){
    const store=createDocumentStore({...createEmptyDocument(),items});
    store.dispatch({type:'set-complex-mode',enabled:true});
    const work=capture(store),file=await exportPortable(work),data=JSON.parse(await file.text()) as PortableWork;
    assert.ok(data.requiredCapabilities.includes('calculator.complex.v1'));
    assert.ok(!data.requiredCapabilities.includes('calculator.extended-real.v1'));
    assert.ok(!data.requiredCapabilities.includes('calculator.analysis.v1'));
    assert.deepEqual((await readPortable(file)).document,work.document);
    await assert.rejects(readPortable(omit(data,'calculator.complex.v1')),/calculator\.complex\.v1/);
  }
});

test('P4 identifier indices with complex operator spellings do not require a new capability',async()=>{
  const store=createDocumentStore({...createEmptyDocument(),items:[
    createMathItem('a_{Re}=2','definition'),createMathItem('a_{Re}','reference'),
  ]});
  const previous=JSON.parse(await (await exportPortable(capture(store))).text()) as PortableWork;
  const restored=await readPortable(omit(previous,'calculator.complex.v1'));
  assert.ok(!previous.requiredCapabilities.includes('calculator.complex.v1'));
  const evaluated=createCalculatorRuntime().evaluate(calculatorRows(restored.document.items));
  assert.ok(evaluated.ok);
  assert.deepEqual(evaluated.value.rows[1].result,{ok:true,value:{kind:'scalar',value:2}});

  for(const source of ['2Re(1+i)','\\operatorname{\\mathrm{Re}}(1+i)','\\mathrm{Im}\\left(i\\right)','conj(1+i)','arg(i)']){
    store.setExpressionSource(source);
    const file=await exportPortable(capture(store)),data=JSON.parse(await file.text()) as PortableWork;
    assert.ok(data.requiredCapabilities.includes('calculator.complex.v1'),source);
    await assert.rejects(readPortable(omit(data,'calculator.complex.v1')),/calculator\.complex\.v1/);
  }
});
