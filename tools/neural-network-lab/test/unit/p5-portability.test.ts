import test from 'node:test';
import assert from 'node:assert/strict';
import {createDocumentStore} from '../../src/state/store.ts';
import {createMathItem} from '../../src/state/items.ts';
import {exportPortable,readPortable} from '../../src/persistence/serialize.ts';
import {calculatorRows} from '../../src/calculator/tables/projection.ts';
import {createCalculatorRuntime} from '../../src/calculator/dependencies.ts';
import {recordAnalysis} from '../../src/math/analysis/memo.ts';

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
  for(const bad of ['calculator.analysis.v1','calculator.complex.v1','future.unknown']){
    const candidate=JSON.parse(original);
    candidate.requiredCapabilities=candidate.requiredCapabilities.filter((c:string)=>c!==bad);
    if(bad.startsWith('future'))candidate.requiredCapabilities.push(bad);
    await assert.rejects(readPortable(new Blob([JSON.stringify(candidate)])),/capability/);
  }
  data.document.complexMode=false;
  await assert.rejects(readPortable(new Blob([JSON.stringify(data)])),/режим/);
});
