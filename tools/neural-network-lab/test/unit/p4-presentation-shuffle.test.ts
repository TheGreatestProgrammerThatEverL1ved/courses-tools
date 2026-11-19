import test from 'node:test';
import assert from 'node:assert/strict';
import {createShuffleCommand} from '../../src/calculator/shuffle-command.ts';
import {createSnapshotEvaluator} from '../../src/workers/evaluate.ts';
import type {ComputeInput,ComputeRequest} from '../../src/workers/protocol.ts';
import {createDocumentStore,createEmptyDocument,createMathItem,defaultWorkspaceLayout} from '../../src/state/index.ts';
import {createTable,copyTable} from '../../src/calculator/tables/model.ts';
import {removeTableRow} from '../../src/calculator/tables/edit.ts';
import {calculatorRows} from '../../src/calculator/tables/projection.ts';
import {createCalculatorRuntime} from '../../src/calculator/dependencies.ts';
import {exportPortable,readPortable} from '../../src/persistence/serialize.ts';
import {newWork} from '../../src/persistence/work.ts';
class WorkerFixture extends EventTarget{
 requests:ComputeInput[]=[];terminations=0;
 postMessage(input:ComputeInput){this.requests.push(structuredClone(input));}terminate(){this.terminations++;}
 ready(){this.dispatchEvent(new MessageEvent('message',{data:{...this.requests[0],type:'ready'}}));}
 async reply(){const request=this.requests.find((r):r is ComputeRequest=>r.type==='evaluate')!;const {type:_type,snapshot,...metadata}=request,out=await createSnapshotEvaluator()(snapshot,()=>false);this.dispatchEvent(new MessageEvent('message',{data:{...metadata,type:'result',...out}}));}
}
test('P4 shuffle command includes presentation sources and shared tables, stores palette outcomes with one Undo and portable capability',async()=>{
 for(const kind of ['math','table'] as const){
  const table=createTable(['X_1','Y_1'],3),prepared=copyTable({...table,columns:table.columns.map((c,i)=>({...c,cells:c.cells.map((cell,j)=>({...cell,source:String(j+i)})),...(i===1?{presentation:{pointColor:'shuffle(hsv([0,120,240],1,1))'}}:{})}))}),item=kind==='math'?{...createMathItem('[(1,1),(2,2),(3,3)]','p'),presentation:{pointColor:'shuffle(hsv([0,120,240],1,1))'}}:prepared;
  const store=createDocumentStore({...createEmptyDocument(),items:[item]}),worker=new WorkerFixture(),messages:string[]=[],command=createShuffleCommand(store,(_,message)=>messages.push(message),{createWorker:()=>worker}),rowId=kind==='math'?'p':prepared.columns[1].plotId,before=store.getSnapshot(),pending=command.run(rowId);worker.ready();await worker.reply();await pending;command.dispose();
  assert.match(messages.at(-1)??'',/збережено/);const after=store.getSnapshot();assert.equal(after.history.undoDepth,before.history.undoDepth+1);
  const evaluate=()=>{const result=createCalculatorRuntime().evaluate(calculatorRows(store.getSnapshot().document.items));assert.ok(result.ok);const row=result.value.rows.find(r=>r.id===rowId)!;assert.ok(row.presentationResult?.pointColor?.ok,JSON.stringify(row));return row.presentationResult.pointColor;};const saved=evaluate();assert.deepEqual(evaluate(),saved);
  store.undo();assert.deepEqual(store.getSnapshot().document,before.document);store.redo();assert.deepEqual(evaluate(),saved);
  const file=await exportPortable({document:after.document,selection:after.session,workspace:defaultWorkspaceLayout,resources:[],work:newWork()}),read=await readPortable(file),json=JSON.parse(await file.text());assert.deepEqual(read.document,after.document);assert.ok(json.requiredCapabilities.includes('calculator.shuffle.v1'));json.requiredCapabilities=json.requiredCapabilities.filter((c:string)=>c!=='calculator.shuffle.v1');await assert.rejects(()=>readPortable(new Blob([JSON.stringify(json)])),/capability/);
  if(kind==='table'){
   store.dispatch({type:'duplicate-item',id:prepared.id});const duplicate=store.getSnapshot().document.items[1];assert.ok(duplicate.kind==='table');const result=createCalculatorRuntime().evaluate(calculatorRows([duplicate]));assert.ok(result.ok);assert.deepEqual(result.value.rows.find(r=>r.id===duplicate.columns[1].plotId)?.presentationResult?.pointColor?.ok,true);
  }
 }
});
test('P4 table shuffle manifests validate ownership and deletion retires only deleted owners',()=>{
 const table=createTable(['X_1','Y_1'],2),rowId=table.columns[0].cells[0].id,manifest=copyTable({...table,shuffleOrders:[{rowId,orders:[{site:'',order:['a','b']}]}]});assert.throws(()=>copyTable({...table,shuffleOrders:[{rowId:'foreign',orders:[]}]}));assert.equal(removeTableRow(manifest,manifest.rowIds[0]).shuffleOrders,undefined);assert.equal(removeTableRow(manifest,manifest.rowIds[1]).shuffleOrders?.[0].rowId,rowId);
});
