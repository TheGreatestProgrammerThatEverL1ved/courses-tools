import test from 'node:test';
import assert from 'node:assert/strict';
import {createCalculatorRuntime} from '../../src/calculator/dependencies.ts';
import type {CalculatorRow} from '../../src/calculator/dependencies.ts';
import {createSnapshotEvaluator} from '../../src/workers/evaluate.ts';
import {isComputeSnapshot,isComputeResponse} from '../../src/workers/protocol.ts';
import {createDocumentStore,createMathItem} from '../../src/state/index.ts';
import {copyDocument,createEmptyDocument} from '../../src/state/document.ts';
import {copySliderBounds} from '../../src/calculator/sliders/bounds.ts';
import {exportPortable,readPortable} from '../../src/persistence/serialize.ts';
import {defaultWorkspaceLayout} from '../../src/state/workspace.ts';
import {newWork} from '../../src/persistence/work.ts';
const bound={min:'-b',max:'b',step:'b/10'};
const rows=(b:number):CalculatorRow[]=>[{id:'a',source:'a=2',sliderBounds:bound},{id:'b',source:`b=${b}`},{id:'f',source:'a+b'}];
const get=(input:CalculatorRow[],id='a')=>{const r=createCalculatorRuntime().evaluate(input);assert.ok(r.ok,JSON.stringify(r));return r.value.rows.find(r=>r.id===id)!;};
test('P4 slider expressions use shared definitions and update without replacing source value',()=>{
 const r=createCalculatorRuntime();for(const b of [4,1,10]){
  const out=r.evaluate(rows(b));assert.ok(out.ok);assert.equal(out.value.rows.length,3);
  const a=out.value.rows[0];assert.deepEqual(a.result,{ok:true,value:{kind:'scalar',value:2}});
  assert.deepEqual(a.sliderResult,{ok:true,value:{min:-b,max:b,step:b/10}});assert.deepEqual(a.sliderDependencies,['b']);
  assert.equal(a.source,'a=2');assert.deepEqual(out.value.rows[2].result,{ok:true,value:{kind:'scalar',value:2+b}});
 }
});
test('P4 slider dependencies include transitive functions and obey angle and viewport semantics',()=>{
 const r=createCalculatorRuntime('degrees',{width:800,height:400});
 const out=r.evaluate([{id:'a',source:'a=2',sliderBounds:{min:'0',max:'f(b)+width/height',step:'sin(90)'}},{id:'f',source:'f(t)=t^2'},{id:'b',source:'b=3'}]);
 assert.ok(out.ok);assert.deepEqual(out.value.rows[0].sliderResult,{ok:true,value:{min:0,max:11,step:1}});assert.deepEqual(out.value.rows[0].sliderDependencies,['b','f']);
});
test('P4 direct, source-mediated and mutual slider bounds cycles are visible and scalar values stay valid',()=>{
 const examples:CalculatorRow[][]=[
  [{id:'a',source:'a=2',sliderBounds:{...bound,max:'a'}},{id:'b',source:'b=4'}],
  [{id:'a',source:'a=2',sliderBounds:bound},{id:'b',source:'b=a+2'}],
  [{id:'a',source:'a=2',sliderBounds:bound},{id:'b',source:'b=4',sliderBounds:{min:'0',max:'a',step:'1'}}],
 ];
 for(const input of examples){const row=get(input);assert.ok(row.result.ok);assert.equal(row.sliderResult?.ok,false);if(row.sliderResult&&!row.sliderResult.ok)assert.equal(row.sliderResult.diagnostic.code,'cyclic-dependency');}
});
test('P4 invalid bounds, step and domains never return last valid numbers or poison ordinary dependents',()=>{
 for(const expression of ['0','-1','100','1/0','sqrt(-1)','unknown','(1,2)','1=2','x']){
  const input=rows(4);input[0]={...input[0],sliderBounds:{...bound,step:expression}};
  const row=get(input);assert.ok(row.result.ok);assert.equal(row.sliderResult?.ok,false,expression);assert.ok(get(input,'f').result.ok);
 }
 const input=rows(4);input[0]={...input[0],sliderBounds:{min:'b',max:'-b',step:'1'}};assert.equal(get(input).sliderResult?.ok,false);
 const r=createCalculatorRuntime();assert.ok(r.evaluate(rows(4)).ok);const bad=rows(0);const out=r.evaluate(bad);assert.ok(out.ok);assert.equal(out.value.rows[0].sliderResult?.ok,false);
});
test('P4 bound parsing/expansion shares document budgets and rejects accessors without invoking them',()=>{
 const hostile=Object.defineProperty({min:'0',max:'2'},'step',{enumerable:true,get(){assert.fail('getter invoked');}});assert.throws(()=>copySliderBounds(hostile as never));
 const r=createCalculatorRuntime();const row=Object.defineProperty({id:'a',source:'a=1'},'sliderBounds',{enumerable:true,get(){assert.fail('getter invoked');}});assert.equal(r.evaluate([row]).ok,false);
 const out=r.evaluate(rows(4),{maxTotalSourceLength:12});assert.equal(out.ok,false);
 const low=r.evaluate(rows(4),{maxTotalNodes:10});assert.equal(low.ok,false);
});
test('P4 Worker validates bound metadata and returned diagnostics/numbers',async()=>{
 assert.ok(isComputeSnapshot({rows:rows(4)}));assert.equal(isComputeSnapshot({rows:[{id:'a',source:'a=2',sliderBounds:{...bound,step:''}}]}),false);
 for(const input of [rows(4),rows(0)]){
  const out=await createSnapshotEvaluator()({rows:input},()=>false);assert.ok(out);
  const message={type:'result',sessionId:'test',documentEpoch:1,mathRevision:1,inputRevision:1,viewportRevision:1,requestId:'one',...out};
  assert.ok(isComputeResponse(message),JSON.stringify(message));
  if(out.result.ok){const altered=JSON.parse(JSON.stringify(message));if(altered.result.ok)altered.result.value.rows[0]={...altered.result.value.rows[0],sliderResult:{ok:true,value:{min:0,max:1,step:-1}}};assert.equal(isComputeResponse(altered),false);}
 }
});
test('P4 bound changes are mathematical, undoable and static/dynamic bounds are mutually exclusive',()=>{
 const store=createDocumentStore();store.dispatch({type:'add-items',items:rows(4).map(r=>({...createMathItem(r.source,r.id),...(r.sliderBounds?{sliderBounds:r.sliderBounds}:{})}))});
 const before=store.getSnapshot();store.dispatch({type:'set-slider-bounds',id:'a',bounds:{...bound,max:'b+1'}});const after=store.getSnapshot();assert.equal(after.versions.mathRevision,before.versions.mathRevision+1);assert.equal(after.history.undoDepth,before.history.undoDepth+1);
 store.undo();assert.deepEqual(store.getSnapshot().document.items,before.document.items);store.redo();assert.deepEqual(store.getSnapshot().document.items,after.document.items);
 store.dispatch({type:'set-slider',id:'a',settings:{min:0,max:5,step:1}});const a=store.getSnapshot().document.items.find(i=>i.id==='a');assert.ok(a?.kind==='math');assert.equal(a.sliderBounds,undefined);
 assert.throws(()=>copyDocument({...createEmptyDocument(),items:[{...createMathItem('a=2','a'),slider:{min:0,max:4,step:1},sliderBounds:bound}]}));
});
test('P4 bound sources roundtrip with capability and stable IDs, invalid authored math stays portable',async()=>{
 const document=copyDocument({...createEmptyDocument(),items:rows(4).map(r=>({...createMathItem(r.source,r.id),...(r.sliderBounds?{sliderBounds:{...r.sliderBounds,step:'sqrt(-1)'}}:{})}))});
 const capture={document,selection:{selectedEntityId:null,selectedNetworkId:null,selectedItemId:null,numericDraft:null},workspace:defaultWorkspaceLayout,resources:[],work:newWork()};
 const file=await exportPortable(capture),restored=await readPortable(file);assert.deepEqual(restored.document,document);
 const parsed=JSON.parse(await file.text());assert.ok(parsed.requiredCapabilities.includes('calculator.slider-bounds.v1'));parsed.requiredCapabilities=parsed.requiredCapabilities.filter((c:string)=>c!=='calculator.slider-bounds.v1');await assert.rejects(readPortable(new Blob([JSON.stringify(parsed)])),/capability/);
});
