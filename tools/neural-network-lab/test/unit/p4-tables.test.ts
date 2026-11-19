import {createCalculatorRuntime} from '../../src/calculator/dependencies.ts';
import {tableClipboard} from '../../src/calculator/tables/clipboard.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {copyTable,createTable,tableEntityIds} from '../../src/calculator/tables/model.ts';
import {appendTableRow,parseTablePaste,pasteTable,reorderTableRows,removeTableRow} from '../../src/calculator/tables/edit.ts';
import {calculatorRows,plotItems} from '../../src/calculator/tables/projection.ts';
import {createEmptyDocument,createMathItem,createDocumentStore,defaultWorkspaceLayout} from '../../src/state/index.ts';
import {createSnapshotEvaluator} from '../../src/workers/evaluate.ts';
import {isComputeSnapshot,isComputeResponse} from '../../src/workers/protocol.ts';
import {exportPortable,readPortable} from '../../src/persistence/serialize.ts';
import {newWork} from '../../src/persistence/work.ts';
const viewport={xMin:-4,xMax:4,yMin:-1,yMax:10,width:400,height:400};
async function run(items:Parameters<typeof calculatorRows>[0]){const rows=calculatorRows(items),snapshot={rows,plot:{automatic:true as const,curves:[],viewport}};assert.ok(isComputeSnapshot(snapshot));const out=await createSnapshotEvaluator()(snapshot,()=>false);assert.ok(out?.result.ok,JSON.stringify(out));assert.ok(isComputeResponse({...out,type:'result',sessionId:'s',requestId:'r',documentEpoch:0,mathRevision:0,inputRevision:0,viewportRevision:0}),JSON.stringify(out));return out;}
test('P4 native table compiles through Worker: zeros, holes, dependent formulas, function table and point series',async()=>{
 const literal=pasteTable(createTable(['x_1','y_1'],3),[['-1','1'],['0',''],['2','9']],0,0),table=copyTable({...literal,columns:literal.columns.map((c,i)=>i?{...c,formula:'f(x_1)'}:c)}),f=createMathItem('f(t)=t^2+a','f'),a=createMathItem('a=1','a');
 const out=await run([table,f,a]),plot=out.geometry?.curves.find(r=>r.id===table.columns[1].plotId);assert.ok(out.result.ok);assert.ok(plot?.result.ok&&!('kind' in plot.result.value));assert.deepEqual(plot.result.value.segments.map(s=>s.map(p=>[...p])),[[[-1,2]],[[0,1]],[[2,5]]]);
 assert.equal(tableClipboard(table,out.result.value.rows),'-1\t2\n0\t1\n2\t5');
 const column=out.result.value.rows.find(r=>r.id===table.columns[1].id)!.result;assert.ok(column.ok&&column.value.kind==='list');assert.deepEqual(column.value.values,[2,1,5]);
 assert.equal(plotItems([table]).length,1);const ordinary=await run([literal]);assert.ok(ordinary.geometry?.curves[0].result.ok&&!('kind' in ordinary.geometry.curves[0].result.value));assert.equal(ordinary.geometry.curves[0].result.value.segments.length,2);
});
test('P4 rectangular paste is atomic, preserves invalid/empty drafts, expands with stable old IDs and refuses computed cells',()=>{
 const data=parseTablePaste('1\t2\n\t1/0\n3\tbroken(')!;assert.equal(data.length,3);assert.equal(data[1][0],'');assert.equal(data[2][1],'broken(');
 assert.deepEqual(parseTablePaste('"1","sin(0)"\n"2","3"'),[['1','sin(0)'],['2','3']]);
 assert.equal(parseTablePaste('(1,2)'),undefined);assert.throws(()=>parseTablePaste('1\t2\n3'));assert.throws(()=>parseTablePaste('"1,2'));
 const table=createTable(['x_1','y_1'],1),pasted=pasteTable(table,data,0,0);assert.equal(pasted.rowIds[0],table.rowIds[0]);assert.equal(pasted.columns[0].cells[0].id,table.columns[0].cells[0].id);assert.equal(table.rowIds.length,1);
 const computed=copyTable({...pasted,columns:pasted.columns.map((c,i)=>i?{...c,formula:'x_1^2'}:c)});assert.throws(()=>pasteTable(computed,[['8','9']],0,0));assert.equal(computed.columns[0].cells[0].source,'1');
 const reordered=reorderTableRows(pasted,[...pasted.rowIds].reverse());assert.deepEqual(reordered.columns[0].cells.map(c=>c.id),pasted.columns[0].cells.map(c=>c.id).reverse());assert.equal(removeTableRow(appendTableRow(pasted),pasted.rowIds[1]).rowIds.length,3);
});
test('P4 table model is immutable, validates ownership and bounded shape before invoking getters',()=>{
 const t=createTable();assert.equal(copyTable(t),t);assert.ok(Object.isFrozen(t.columns[0].cells[0]));let reads=0;const bad={...t,get columns(){reads++;return t.columns;}};assert.throws(()=>copyTable(bad));assert.equal(reads,0);
 assert.throws(()=>copyTable({...t,rowIds:[t.rowIds[0],t.rowIds[0]]}));assert.throws(()=>copyTable({...t,columns:t.columns.map(c=>({...c,symbol:'x'}))}));assert.throws(()=>copyTable({...t,columns:t.columns.map(c=>({...c,cells:Array(5)}))}));assert.equal(new Set(tableEntityIds(t)).size,tableEntityIds(t).length);
});
test('P4 tables use shared history/revisions, stable IDs and portable capability while computed values stay derived',async()=>{
 const table=pasteTable(createTable(),[['1','2'],['3','4']],0,0),store=createDocumentStore({...createEmptyDocument(),items:[table]});
 const versions=store.getSnapshot().versions;store.dispatch({type:'set-table',table:copyTable({...table,columns:table.columns.map((c,i)=>i?{...c,visible:false}:c)})});assert.equal(store.getSnapshot().versions.mathRevision,versions.mathRevision);store.undo();
 store.dispatch({type:'set-table',table:pasteTable(table,[['5']],0,0)});assert.ok(store.getSnapshot().versions.mathRevision>versions.mathRevision);assert.equal(store.getSnapshot().history.undoDepth,1);store.undo();assert.deepEqual(store.getSnapshot().document.items,[table]);store.redo();
 store.dispatch({type:'duplicate-item',id:table.id});const duplicate=store.getSnapshot().document.items[1];assert.ok(duplicate.kind==='table');assert.ok(tableEntityIds(duplicate).every(id=>!tableEntityIds(table).includes(id)));
 const work={document:store.getSnapshot().document,selection:store.getSnapshot().session,workspace:defaultWorkspaceLayout,work:newWork(),resources:[]},file=await exportPortable(work),json=JSON.parse(await file.text());assert.ok(json.requiredCapabilities.includes('calculator.tables.v1'));const restored=await readPortable(file);assert.deepEqual(restored.document.items,work.document.items);
 json.requiredCapabilities=json.requiredCapabilities.filter((c:string)=>c!=='calculator.tables.v1');await assert.rejects(()=>readPortable(new Blob([JSON.stringify(json)])),/capability/);
});


test('P4 external-list headers extend a shared finite row domain for scalar columns, indexing and Worker points independent of row order',async()=>{
 const base=createTable(['x_1','y_1'],2),table=copyTable({...base,columns:base.columns.map((c,i)=>({...c,formula:i?'2':'L'}))}),out=await run([createMathItem('v=y_1[8]','read-first'),table,createMathItem('L=[1...8]','list')]);assert.ok(out.result.ok);
 for(const id of [table.columns[0].id,table.columns[1].id]){const result:import('../../src/calculator/dependencies.ts').CalculatorResult<import('../../src/calculator/dependencies.ts').CalculatorValue>=out.result.value.rows.find(candidate=>candidate.id===id)!.result;assert.ok(result.ok&&result.value.kind==='list');assert.equal(result.value.slots?.length,8);assert.equal(result.value.values.length,8);}
 const read=out.result.value.rows.find(r=>r.id==='read-first')!.result;assert.deepEqual(read,{ok:true,value:{kind:'scalar',value:2}});
 const plot=out.geometry?.curves.find(r=>r.id===table.columns[1].plotId)?.result;assert.ok(plot?.ok&&!('kind' in plot.value));assert.equal(plot.value.segments.length,8);
 const shorter=await run([table,createMathItem('L=[1,2,3]','list')]);assert.ok(shorter.result.ok);const value=shorter.result.value.rows.find(r=>r.id===table.columns[1].id)!.result;assert.ok(value.ok&&value.value.kind==='list');assert.equal(value.value.values.length,3);
 const literal=copyTable({...table,columns:table.columns.map((c,i)=>i?{...c,formula:null,cells:c.cells.map((cell,j)=>({...cell,source:String(j+4)}))}:c)}),holes=await run([literal,createMathItem('L=[1...8]','list')]);assert.ok(holes.geometry?.curves.some(r=>r.id===table.columns[1].plotId&&r.result.ok&&!('kind' in r.result.value)&&r.result.value.segments.length===2));
});


test('P4 local table domains honor counterfactual For values, coordinate order and indexing without leaking between iterations',async()=>{
 const base=createTable(['X_1','Y_1'],2),table=copyTable({...base,columns:base.columns.map((c,i)=>({...c,formula:i?'2':'[1...a]'}))});
 for(const a of [2,8])for(const expression of ['(X_1,Y_1)','(Y_1,X_1)']){
  const out=await run([table,createMathItem('a='+a,'a'),createMathItem(expression+' for a=[8,3]','scoped')]);assert.ok(out.result.ok);const result=out.result.value.rows.find(r=>r.id==='scoped')!.result;assert.ok(result.ok&&result.value.kind==='list');assert.deepEqual(result.value.values,[...Array.from({length:8},(_,i)=>expression[1]==='X'?{kind:'point',coordinates:[i+1,2]}:{kind:'point',coordinates:[2,i+1]}),...Array.from({length:3},(_,i)=>expression[1]==='X'?{kind:'point',coordinates:[i+1,2]}:{kind:'point',coordinates:[2,i+1]})]);
 }
 const healed=await run([table,createMathItem('Y_1[8] for a=[8]','read')]);assert.ok(healed.result.ok);const read=healed.result.value.rows.find(r=>r.id==='read')!.result;assert.ok(read.ok&&read.value.kind==='list');assert.deepEqual(read.value.values,[2]);
});


test('P4 unstable global/local table row domains stop within shared budgets and never publish provisional point values',()=>{
 const base=createTable(['X_1','Y_1'],2),runtime=(formula:string)=>copyTable({...base,columns:base.columns.map((c,i)=>({...c,formula:i?'2':formula}))});
 const global=createCalculatorRuntime().evaluate(calculatorRows([runtime('join(Y_1,[1])')]),{maxDocumentTimeMs:40});assert.ok(!global.ok&&['document-budget','operation-budget'].includes(global.diagnostic.code));
 const local=createCalculatorRuntime().evaluate(calculatorRows([runtime('repeat(Y_1,0*Y_1+a)'),createMathItem('a=0','a'),createMathItem('(X_1,Y_1) for a=[2]','out')]),{maxOperations:100});assert.ok(local.ok);const result=local.value.rows.find(r=>r.id==='out')!.result;assert.ok(!result.ok&&['operation-budget','time-budget','document-budget'].includes(result.diagnostic.code));
});


test('P4 inactive table branches remain lazy; table-domain probes never realize a shuffle',()=>{
 const base=createTable(['X_1','Y_1'],2),table=copyTable({...base,columns:base.columns.map((c,i)=>({...c,formula:i?'2':'[1...1000]'}))}),rows=calculatorRows([table,createMathItem('cases(a>0:1,Y_1[1]) for a=[1]','out')]);
 const result=createCalculatorRuntime().evaluate(rows,{maxOperations:100});assert.ok(result.ok);const out=result.value.rows.find(r=>r.id==='out')!.result;assert.ok(out.ok&&out.value.kind==='list');assert.deepEqual(out.value.values,[1]);
 const shuffled=copyTable({...base,columns:base.columns.map((c,i)=>({...c,formula:i?'2':'shuffle([1,2,3])'}))}),ordinary=createCalculatorRuntime().evaluate(calculatorRows([shuffled,createMathItem('Y_1[1] for a=[1]','out')]));assert.ok(ordinary.ok);const read=ordinary.value.rows.find(r=>r.id==='out')!.result;assert.ok(read.ok&&read.value.kind==='list');assert.deepEqual(read.value.values,[2]);assert.equal(ordinary.value.shuffleProposal,undefined);
});


test('P4 local shared row domains follow source dependencies across tables without requiring the growing column in the body',async()=>{
 const first=createTable(['X_1','Y_1'],2),a=copyTable({...first,columns:first.columns.map((c,i)=>({...c,formula:i?'2':'[1...a]'}))}),second=createTable(['Z_1','W_1'],2),b=copyTable({...second,columns:second.columns.map((c,i)=>({...c,formula:i?'3':'Y_1'}))});
 const out=await run([a,b,createMathItem('a=2','a'),createMathItem('W_1[8] for a=[8]','read'),createMathItem('(Z_1,W_1) for a=[8]','points')]);assert.ok(out.result.ok);
 const read=out.result.value.rows.find(r=>r.id==='read')!.result;assert.ok(read.ok&&read.value.kind==='list');assert.deepEqual(read.value.values,[3]);const points=out.result.value.rows.find(r=>r.id==='points')!.result;assert.ok(points.ok&&points.value.kind==='list');assert.equal(points.value.values.length,8);assert.deepEqual(points.value.values,Array.from({length:8},()=>({kind:'point',coordinates:[2,3]})));
});
