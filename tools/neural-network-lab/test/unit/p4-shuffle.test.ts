import test from 'node:test';
import assert from 'node:assert/strict';
import {createCalculatorRuntime} from '../../src/calculator/dependencies.ts';
import type {CalculatorRow,CalculatorDocument} from '../../src/calculator/dependencies.ts';
import {createSnapshotEvaluator} from '../../src/workers/evaluate.ts';
import {isComputeResponse,isComputeSnapshot} from '../../src/workers/protocol.ts';
import {copyShuffleOrders} from '../../src/math/shuffle-orders.ts';
import {createEmptyDocument,copyDocument} from '../../src/state/document.ts';
import {createMathItem,requireMathItem} from '../../src/state/items.ts';
import {createDocumentStore,defaultWorkspaceLayout} from '../../src/state/index.ts';
import {exportPortable,readPortable} from '../../src/persistence/serialize.ts';
import {newWork} from '../../src/persistence/work.ts';
import {createShuffleCommand} from '../../src/calculator/shuffle-command.ts';
import type {ComputeInput,ComputeRequest} from '../../src/workers/protocol.ts';
const apply=(rows:readonly CalculatorRow[],doc:CalculatorDocument)=>rows.map(row=>{const p=doc.shuffleProposal?.find(p=>p.rowId===row.id);return p?{...row,shuffleOrders:p.orders}:row;});
test('P4 shuffle explicit action realizes only the target closure, ordinary evaluation draws nothing and saved keys reproduce values',()=>{
 const runtime=createCalculatorRuntime(),rows=[{id:'a',source:'a=10'},{id:'L',source:'L=[a,20,30]'},{id:'S',source:'S=shuffle(L)'},{id:'R',source:'S[1]'},{id:'other',source:'shuffle([4,5])'}];
 const initial=runtime.evaluate(rows);assert.ok(initial.ok);assert.equal(initial.value.rows[2].result.ok,false);if(!initial.value.rows[2].result.ok)assert.equal(initial.value.rows[2].result.diagnostic.reason,'unrealized-shuffle');assert.equal(initial.value.shuffleProposal,undefined);
 const realized=runtime.evaluate(rows,{},'R');assert.ok(realized.ok);assert.ok(realized.value.rows[3].result.ok,JSON.stringify(realized));assert.equal(realized.value.shuffleProposal?.length,1);assert.equal(realized.value.shuffleProposal[0].rowId,'S');assert.equal(realized.value.rows[4].result.ok,false);
 const saved=apply(rows,realized.value),savedJSON=JSON.stringify(saved),again=runtime.evaluate(saved);assert.ok(again.ok);assert.equal(again.value.shuffleProposal,undefined);
 for(const id of ['L','S','R'])assert.deepEqual(again.value.rows.find(r=>r.id===id)?.result,realized.value.rows.find(r=>r.id===id)?.result);
 assert.equal(JSON.stringify(saved),savedJSON);
 const edited=runtime.evaluate(saved.map(row=>row.id==='a'?{...row,source:'a=99'}:row));assert.ok(edited.ok);const s=edited.value.rows[2].result,old=again.value.rows[2].result;assert.ok(s.ok&&s.value.kind==='list'&&old.ok&&old.value.kind==='list');assert.deepEqual(s.value.keys,old.value.keys);assert.deepEqual(s.value.values,old.value.values.map(v=>v===10?99:v));
 const changed=runtime.evaluate(saved.map(row=>row.id==='L'?{...row,source:'L=[a,20,30,40]'}:row));assert.ok(changed.ok);assert.equal(changed.value.rows[2].result.ok,false);
});
test('P4 nested and function shuffle sites preserve actual outcomes and original exponent proofs',()=>{
 const r=createCalculatorRuntime(),rows=[{id:'f',source:'f(t)=shuffle(t)'},{id:'a',source:'A=f([1/3,2/3])'},{id:'b',source:'B=f([2,3,4])'},{id:'out',source:'(-8)^{A[1]}'}];
 const first=r.evaluate(rows,{},'a');assert.ok(first.ok);const a=first.value.rows[1].result;assert.ok(a.ok&&a.value.kind==='list');const saved=apply(rows,first.value);
 const second=r.evaluate(saved,{},'b');assert.ok(second.ok);assert.equal(second.value.shuffleProposal?.[0].orders.length,2);
 const all=apply(saved,second.value),out=r.evaluate(all);assert.ok(out.ok);for(const i of [1,2,3])assert.ok(out.value.rows[i].result.ok,JSON.stringify(out));assert.deepEqual(out.value.rows[1].result,first.value.rows[1].result);
 const nested=[{id:'s',source:'shuffle(shuffle([1,2,3]))'}],n=r.evaluate(nested,{},'s');assert.ok(n.ok);assert.equal(n.value.shuffleProposal?.[0].orders.length,2);const again=r.evaluate(apply(nested,n.value));assert.ok(again.ok);assert.deepEqual(again.value.rows[0].result,n.value.rows[0].result);
});
test('P4 shuffle Worker proposal is bounded protocol data and portable state with one shared Undo/Redo',async()=>{
 const rows=[{id:'s',source:'shuffle([1,2,3,4])'}],snapshot={rows,realizeShuffle:'s',environment:{width:400,height:300,xMin:-10,xMax:10,yMin:-10,yMax:10}};assert.ok(isComputeSnapshot(snapshot));
 const out=await createSnapshotEvaluator()(snapshot,()=>false);assert.ok(out?.result.ok);assert.ok(isComputeResponse({...out,type:'result',sessionId:'s',requestId:'r',documentEpoch:0,mathRevision:0,inputRevision:0,viewportRevision:0}));
 const proposal=out.result.value.shuffleProposal!;assert.equal(proposal.length,1);
 const store=createDocumentStore({...createEmptyDocument(),items:[createMathItem(rows[0].source,'s')]});const before=store.getSnapshot();store.dispatch({type:'batch',commands:proposal.map(p=>({type:'set-shuffle-orders',id:p.rowId,orders:p.orders}))});const saved=store.getSnapshot();assert.equal(saved.history.undoDepth,before.history.undoDepth+1);assert.equal(saved.versions.mathRevision,before.versions.mathRevision+1);
 store.undo();assert.equal(requireMathItem(store.getSnapshot().document,'s').shuffleOrders,undefined);store.redo();assert.deepEqual(store.getSnapshot().document,saved.document);
 const state={document:saved.document,selection:saved.session,workspace:defaultWorkspaceLayout,resources:[],work:newWork()},file=await exportPortable(state),restored=await readPortable(file);assert.deepEqual(restored.document,saved.document);
 const result=createCalculatorRuntime().evaluate(restored.document.items.map(i=>{assert.equal(i.kind,'math');return i as CalculatorRow;}));assert.ok(result.ok);assert.deepEqual(result.value.rows[0].result,out.result.value.rows[0].result);
 const json=JSON.parse(await file.text());assert.ok(json.requiredCapabilities.includes('calculator.shuffle.v1'));json.requiredCapabilities=json.requiredCapabilities.filter((c:string)=>c!=='calculator.shuffle.v1');await assert.rejects(readPortable(new Blob([JSON.stringify(json)])),/capability/);
 const original=store.getSnapshot();assert.throws(()=>store.dispatch({type:'set-shuffle-orders',id:'s',orders:[{site:'',order:['same','same']}]}));assert.equal(store.getSnapshot(),original);
});
test('P4 shuffle rejects sparse/getter/duplicate/oversized manifests without changing state',()=>{
 for(const bad of [Array(1),[{site:'',order:Array(1)}],[{site:'',order:['a','a']}],[{site:'',order:['a']},{site:'',order:['a']}],[{site:'',order:['x'.repeat(4097)]}],Array.from({length:33},(_,i)=>({site:String(i),order:[]}))])assert.throws(()=>copyShuffleOrders(bad));
 let read=false;const getter={order:[],get site(){read=true;return '';}};assert.throws(()=>copyShuffleOrders([getter]));assert.equal(read,false);
 assert.throws(()=>copyDocument({...createEmptyDocument(),items:[{...createMathItem('1','x'),shuffleOrders:[getter]}]}));assert.equal(read,false);
});
class WorkerFixture extends EventTarget{
 requests:ComputeInput[]=[];terminations=0;
 postMessage(input:ComputeInput){this.requests.push(structuredClone(input));}
 terminate(){this.terminations++;}
 ready(){this.dispatchEvent(new MessageEvent('message',{data:{...this.requests[0],type:'ready'}}));}
 async reply(){const request=this.requests.find((r):r is ComputeRequest=>r.type==='evaluate')!;const {type:_type,snapshot,...metadata}=request,out=await createSnapshotEvaluator()(snapshot,()=>false);this.dispatchEvent(new MessageEvent('message',{data:{...metadata,type:'result',...out}}));}
}
test('P4 shuffle command fences source/epoch/transaction/cancel/disposal and commits one atomic current proposal',async()=>{
 for(const action of ['success','source','epoch','transaction','extent','silent-extent','cancel','dispose'] as const){
  const store=createDocumentStore({...createEmptyDocument(),items:[createMathItem('shuffle([1,2,3])','s')]}),worker=new WorkerFixture(),updates:{busy:boolean;message:string}[]=[];
  let viewport={width:400,height:300,xMin:-10,xMax:10,yMin:-10,yMax:10};
  const command=createShuffleCommand(store,(busy,message)=>updates.push({busy,message}),{createWorker:()=>worker},()=>viewport),promise=command.run('s',viewport);worker.ready();assert.equal(worker.requests.filter(r=>r.type==='evaluate').length,1);
  const initial=store.getSnapshot();
  if(action==='source')store.setItemSource('s','shuffle([5,6,7])');
  if(action==='epoch')store.replaceDocument(store.getSnapshot().document);
  if(action==='transaction')store.beginTransaction(['s']);
  if(action==='extent'){viewport={...viewport,width:500};command.revalidate(viewport);}
  if(action==='silent-extent')viewport={...viewport,width:500};
  if(action==='cancel')command.cancel();
  if(action==='dispose')command.dispose();
  await worker.reply();await promise;
  const after=store.getSnapshot(),item=requireMathItem(after.document,'s');
  if(action==='success'){assert.ok(item.shuffleOrders);assert.equal(after.history.undoDepth,initial.history.undoDepth+1);assert.match(updates.at(-1)!.message,/збережено/);}
  else assert.equal(item.shuffleOrders,undefined,action);
  assert.equal(worker.terminations,1,action);command.dispose();assert.equal(worker.terminations,1);
 }
});
test('P4 duplicated shuffle retains its actual order under fresh local IDs',()=>{
 const r=createCalculatorRuntime(),row={id:'s',source:'shuffle([10,20,30])'},out=r.evaluate([row],{},'s');assert.ok(out.ok);const saved=apply([row],out.value)[0],store=createDocumentStore({...createEmptyDocument(),items:[{...createMathItem(saved.source,saved.id),shuffleOrders:saved.shuffleOrders}]});store.dispatch({type:'duplicate-item',id:'s'});
 const values=store.getSnapshot().document.items.map(item=>{assert.ok(item.kind==='math');const evaluated=r.evaluate([item]);assert.ok(evaluated.ok);return evaluated.value.rows[0].result;});assert.ok(values[0].ok&&values[0].value.kind==='list'&&values[1].ok&&values[1].value.kind==='list');assert.deepEqual(values[0].value.values,values[1].value.values);assert.notDeepEqual(values[0].value.keys,values[1].value.keys);
});
test('P4 explicit shuffle reaches curve/function/polar/parametric/inequality paths with bounded domain probes',()=>{
 const r=createCalculatorRuntime();
 for(const source of ['y=shuffle([1,2])*x','y=1/x+shuffle([2,3])[1]','y>shuffle([1,2])[1]','r=shuffle([1,2])[1]','(shuffle([1,2])[1]*cos(t),sin(t))']){
  const row={id:'curve',source},out=r.evaluate([row],{},row.id);assert.ok(out.ok,source);assert.ok(out.value.rows[0].result.ok,JSON.stringify(out));assert.equal(out.value.shuffleProposal?.[0].rowId,row.id,source);assert.equal(out.value.shuffleProposal[0].orders.length,1);
  const saved=apply([row],out.value),p=r.preparePlot(saved[0],saved);assert.ok(p.ok,JSON.stringify(p));
 }
 const rows=[{id:'f',source:'f(t)=shuffle([1,2])[1]*t'},{id:'c',source:'y=f(x)'}],out=r.evaluate(rows,{},'c');assert.ok(out.ok);assert.equal(out.value.shuffleProposal?.[0].rowId,'f');const saved=apply(rows,out.value),p=r.prepareExplicitCurve(saved[1],saved);assert.ok(p.ok);const a=r.evaluateExplicitCurve(p.value,2),b=r.evaluateExplicitCurve(p.value,3);assert.ok(a.ok&&b.ok);assert.ok(a.value===2||a.value===4);assert.equal(b.value,a.value*1.5);
});
