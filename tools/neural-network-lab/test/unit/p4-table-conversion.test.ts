import test from 'node:test';
import assert from 'node:assert/strict';
import {createSnapshotEvaluator} from '../../src/workers/evaluate.ts';
import {isComputeResponse} from '../../src/workers/protocol.ts';
import {createMathItem,createEmptyDocument,createDocumentStore,defaultWorkspaceLayout} from '../../src/state/index.ts';
import {tableFromExpression} from '../../src/calculator/tables/from-expression.ts';
import {calculatorRows} from '../../src/calculator/tables/projection.ts';
import {copyTable} from '../../src/calculator/tables/model.ts';
import type {CalculatorItem} from '../../src/state/items.ts';
import type {TableItem} from '../../src/calculator/tables/model.ts';
import {exportPortable,readPortable} from '../../src/persistence/serialize.ts';
import {newWork} from '../../src/persistence/work.ts';
const viewport={xMin:-3,xMax:3,yMin:-5,yMax:6,width:400,height:400};
const evaluate=async(items:readonly CalculatorItem[])=>{const out=await createSnapshotEvaluator()({rows:calculatorRows(items),plot:{automatic:true,curves:[],viewport}},()=>false);assert.ok(out?.result.ok);assert.ok(isComputeResponse({...out,type:'result',sessionId:'s',requestId:'r',documentEpoch:0,mathRevision:0,inputRevision:0,viewportRevision:0}),JSON.stringify(out));return {out,rows:out.result.value.rows};};
const points=(out:Awaited<ReturnType<typeof evaluate>>,table:TableItem)=>{const r=out.out.geometry?.curves.find(r=>r.id===table.columns[1].plotId)?.result;assert.ok(r?.ok&&!('kind'in r.value));return r.value.segments.map(s=>s[0]);};
test('P4 expression tables copy scalar formula source, retain shared parameters and isolate future original edits',async()=>{
 const a=createMathItem('a=2','a'),original=createMathItem('y=a*x^2+1','c'),initial=await evaluate([a,original]),row=initial.rows.find(r=>r.id==='c')!;assert.equal(row.tableExpression,'a*x^2+1');const table=tableFromExpression(original,row,[a,original]);assert.equal(table.columns[1].formula,'a*x^2+1 for x=x_{1}');assert.equal(original.source,'y=a*x^2+1');
 // Use a taller viewport so all copied data points remain visible.
 const data=await evaluate([a,table]);assert.deepEqual(points(data,table),[[-2,9],[-1,3],[0,1],[1,3],[2,9]]);
 const changed=await evaluate([{...a,source:'a=3'},{...original,source:'y=99'},table]);assert.deepEqual(points(changed,table),[[-2,13],[-1,4],[0,1],[1,4],[2,13]]);
 const live=await evaluate([a]),variable=tableFromExpression(a,live.rows[0],[a]);assert.equal(variable.columns[1].formula,'a for x=x_{1}');assert.deepEqual(points(await evaluate([{...a,source:'a=5'},variable]),variable),[[-2,5],[-1,5],[0,5],[1,5],[2,5]]);
});
test('P4 function tables are live calls; nested restrictions keep scalar row errors and sparse X positions',async()=>{
 const f=createMathItem('f(t)=sqrt(t){y<2}','f'),initial=await evaluate([f]),row=initial.rows.find(r=>r.id==='f')!;assert.equal(row.tableExpression,'f(x)');let table=tableFromExpression(f,row,[f]);
 table=copyTable({...table,columns:table.columns.map((c,i)=>i===0?{...c,cells:c.cells.map((cell,j)=>({...cell,source:['-1','','1','4','2'][j]}))}:c)});
 const out=await evaluate([f,table]);assert.deepEqual(points(out,table),[[1,1],[2,Math.sqrt(2)]]);const y=out.rows.find(r=>r.id===table.columns[1].id)!.result;assert.ok(y.ok&&y.value.kind==='list');assert.deepEqual(y.value.slots?.positions,[2,4]);assert.deepEqual(y.value.slots?.errors?.map(e=>e.position),[0,3]);
 const updated=await evaluate([{...f,source:'f(t)=t+1'},table]);assert.deepEqual(points(updated,table),[[-1,0],[1,2],[4,5],[2,3]]);
 const restricted=createMathItem('y=(x^2{x>0}){y<4}','r'),accepted=await evaluate([restricted]),mapped=tableFromExpression(restricted,accepted.rows[0],[restricted]);assert.deepEqual(points(await evaluate([mapped]),mapped),[[1,1]]);
});
test('P4 copied points become independent finite cells and one shared portable history command',async()=>{
 const original=createMathItem('P=[(1,2),(3,4),(1,2)]','p'),initial=await evaluate([original]),table=tableFromExpression(original,initial.rows[0],[original]);assert.equal(table.rowIds.length,3);assert.ok(table.columns.every(c=>c.formula===null));
 const store=createDocumentStore({...createEmptyDocument(),items:[original]}),before=store.getSnapshot();store.dispatch({type:'add-items',items:[table],afterId:original.id});const after=store.getSnapshot();assert.equal(after.history.undoDepth,before.history.undoDepth+1);store.undo();assert.deepEqual(store.getSnapshot().document,before.document);store.redo();
 const file=await exportPortable({document:after.document,selection:after.session,workspace:defaultWorkspaceLayout,work:newWork(),resources:[]}),read=await readPortable(file);assert.deepEqual(read.document,after.document);assert.deepEqual(points(await evaluate([{...original,source:'P=(99,99)'},table]),table),[[1,2],[3,4],[1,2]]);
 assert.throws(()=>tableFromExpression({...original,source:'(0,0)'},initial.rows[0],[original]),/актуальний/);
});
test('P4 Worker offers no scalar table source for implicit, parametric, polar, family, colors or legacy expression copies',async()=>{
 for(const source of ['x^2+y^2=1','(cos(t),sin(t))','r=2','y=[1,2]*x','rgb(1,2,3)']){const item=createMathItem(source,'c'),out=await evaluate([item]);assert.equal(out.rows[0].tableExpression,undefined,source);assert.throws(()=>tableFromExpression(item,out.rows[0],[item]));}
 const legacy={...createMathItem('x^2','c'),legacySyntax:true as const},out=await evaluate([legacy]);assert.equal(out.rows[0].tableExpression,undefined);
});
test('P4 contextual column evaluation is independent of source order and prior cell publications',async()=>{
 const {createCalculatorRuntime}=await import('../../src/calculator/dependencies.ts'),base=copyTable({...((await import('../../src/calculator/tables/model.ts')).createTable(['x_1','y_1'],3)),id:'table'}),table=copyTable({...base,columns:base.columns.map((c,i)=>({...c,id:i?'a-column':'z-column',plotId:i?'b-plot':'zz-unused',formula:i?'sqrt(x){y<2} for x=x_1':null,cells:c.cells.map((cell,j)=>({...cell,id:`z-cell-${i}-${j}`,source:i?'':['1','4','2'][j]}))}))});
 const rows=calculatorRows([table]);assert.equal(rows[0].id,'a-column');
 for(const order of [rows,[...rows].reverse(),[...rows.slice(1),rows[0]]]){
  const out=createCalculatorRuntime().evaluate(order);assert.ok(out.ok);const y=out.value.rows.find(r=>r.id==='a-column')!.result;assert.ok(y.ok&&y.value.kind==='list',JSON.stringify(y));assert.deepEqual(y.value.values,[1,Math.sqrt(2)]);assert.deepEqual(y.value.slots?.positions,[0,2]);assert.equal(y.value.slots?.errors?.[0].position,1);
 }
});
