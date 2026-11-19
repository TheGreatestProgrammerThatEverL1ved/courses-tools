import test from 'node:test';
import assert from 'node:assert/strict';
import {createCalculatorRuntime} from '../../src/calculator/dependencies.ts';
import type {CalculatorRow} from '../../src/calculator/dependencies.ts';
import {createSnapshotEvaluator} from '../../src/workers/evaluate.ts';
import {isComputeSnapshot,isComputeResponse} from '../../src/workers/protocol.ts';
const runtime=createCalculatorRuntime(),rowIds=['r0','r1','r2'];
function input(values:readonly string[],columnId='X',symbol='X_1'):CalculatorRow[]{const cellIds=values.map((_,i)=>columnId+i);return [...values.map((value,i)=>({id:cellIds[i],source:`q_{${columnId}${i}}=${value}`,tableCell:{tableId:'table',columnId,rowId:rowIds[i]}})),{id:columnId,source:symbol+'=[]',tableColumn:{tableId:'table',rowIds,cellIds}}];}
const result=(rows:CalculatorRow[],id:string)=>{const out=runtime.evaluate(rows);assert.ok(out.ok,JSON.stringify(out));const value=out.value.rows.find(r=>r.id===id)!.result;assert.ok(value.ok,JSON.stringify(out));return value.value;};
test('P4 table columns reuse source dependencies and preserve local invalid cells without X/Y row shifts',async()=>{
 const rows=[{id:'a',source:'a=3'},...input(['1','','a']),...input(['','20','30'],'Y','Y_1'),{id:'P',source:'(X_1,Y_1)'}];
 const points=result(rows,'P');assert.ok(points.kind==='list');assert.deepEqual(points.values,[{kind:'point',coordinates:[3,30]}]);assert.deepEqual(points.slots,{length:3,positions:[2]});
 const x=result(rows,'X');assert.ok(x.kind==='list');assert.deepEqual(x.values,[1,3]);const out=runtime.evaluate(rows);assert.ok(out.ok);assert.equal(out.value.rows.find(r=>r.id==='X1')!.result.ok,false);
 const snapshot={rows,plot:{automatic:true as const,curves:[],viewport:{xMin:0,xMax:5,yMin:0,yMax:40,width:400,height:400}}};assert.ok(isComputeSnapshot(snapshot));const frame=await createSnapshotEvaluator()(snapshot,()=>false);assert.ok(frame&&isComputeResponse({...frame,type:'result',sessionId:'s',requestId:'r',documentEpoch:0,mathRevision:0,inputRevision:0,viewportRevision:0}),JSON.stringify(frame));assert.deepEqual(frame.geometry?.curves.map(r=>r.id),['P']);
});
test('P4 dependent columns lift formulas, expose computed row errors and accept shared functions and exact source exponents',()=>{
 const rows=[...input(['1','0','4']),{id:'Y',source:'Y_1=1/X_1',tableColumn:{tableId:'table',rowIds}},{id:'F',source:'f(t)=t^2+1'},{id:'Z',source:'Z_1=f(X_1)',tableColumn:{tableId:'table',rowIds}}];
 const x=result(rows,'X');assert.ok(x.kind==='list');assert.deepEqual(x.values,[1,0,4]);
 const y=result(rows,'Y');assert.ok(y.kind==='list');assert.deepEqual(y.values,[1,.25]);assert.deepEqual(y.slots?.positions,[0,2]);assert.equal(y.slots?.errors?.[0].position,1);
 const z=result(rows,'Z');assert.ok(z.kind==='list');assert.deepEqual(z.values,[2,1,17]);
 const exponent=result([...input(['1/3','','2/3']),{id:'out',source:'(-8)^{X_1[1]}'}],'out');assert.deepEqual(exponent,{kind:'scalar',value:-2});
});
test('P4 table source cycles are refused; counterfactual For can replace globals inside cells',()=>{
 const cyclic=runtime.evaluate(input(['X_1[1]','2','3']));assert.ok(cyclic.ok);assert.ok(cyclic.value.rows.some(r=>!r.result.ok&&r.result.diagnostic.code==='cyclic-dependency'));
 const scoped=result([...input(['a','a+1','a+2']),{id:'out',source:'X_1 for a=[10]'}],'out');assert.ok(scoped.kind==='list');assert.deepEqual(scoped.values,[10,11,12]);
});
test('P4 table metadata cannot bypass ordinary row limits or claim another owner',()=>{
 const rows=input(['1','2','3']),wrong=rows.map((row,i)=>i===0?{...row,tableCell:{...row.tableCell!,columnId:'other'}}:row);assert.equal(isComputeSnapshot({rows:wrong}),false);
 const out=runtime.evaluate([...rows,{id:'e',source:'1'},{id:'f',source:'2'}],{maxRows:1});assert.equal(out.ok,false);
});
