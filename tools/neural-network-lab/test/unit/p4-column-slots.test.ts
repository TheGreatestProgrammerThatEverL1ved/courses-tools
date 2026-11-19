import test from 'node:test';
import assert from 'node:assert/strict';
import {createRealRuntime} from '../../src/math/runtime.ts';
import {validateRealAst} from '../../src/math/engine-adapter.ts';
import {REAL_LIMITS} from '../../src/math/contract.ts';
import type {RealAst} from '../../src/math/contract.ts';
import {copyColumnSlots} from '../../src/math/column-slots.ts';
const column=(values:readonly (RealAst|null)[]):RealAst=>['Column',JSON.stringify(['table',values.map((_,i)=>'row'+i)]),...values.map(value=>value===null?['AbsentCell'] as RealAst:value)];
const value=(rawAst:RealAst)=>{const result=createRealRuntime().evaluateValue({source:'table',rawAst,symbols:[]});assert.ok(result.ok,JSON.stringify(result));return result.value;};
test('P4 table column slots preserve missing positions, never substitute zeros or shift X/Y rows',()=>{
 const x=column([1,null,3]),y=column([null,20,30]),points=value(['Point',x,y]);assert.ok(typeof points!=='number'&&points.kind==='list');assert.deepEqual(points.values,[{kind:'point',coordinates:[3,30]}]);assert.deepEqual(points.slots,{length:3,positions:[2]});assert.deepEqual(points.keys,['row2']);
 const doubled=value(['Multiply',x,2]);assert.ok(typeof doubled!=='number'&&doubled.kind==='list');assert.deepEqual(doubled.values,[2,6]);assert.deepEqual(doubled.slots,{length:3,positions:[0,2]});
 assert.equal(value(['At',x,3]),3);const missing=createRealRuntime().evaluateValue({source:'table',rawAst:['At',x,2],symbols:[]});assert.ok(!missing.ok&&missing.diagnostic.reason==='missing-cell');
});
test('P4 table arithmetic isolates domain failures per physical row with diagnostics; ordinary lists remain atomic',()=>{
 const values=value(['Divide',1,column([2,0,4])]);assert.ok(typeof values!=='number'&&values.kind==='list');assert.deepEqual(values.values,[.5,.25]);assert.deepEqual(values.slots?.positions,[0,2]);assert.equal(values.slots?.errors?.[0].position,1);assert.equal(values.slots?.errors?.[0].diagnostic.reason,'divide-by-zero');
 const ordinary=createRealRuntime().evaluateValue({source:'list',rawAst:['Divide',1,['List',2,0,4]],symbols:[]});assert.equal(ordinary.ok,false);
 const limited=createRealRuntime().evaluateValue({source:'table',rawAst:['Multiply',column([1,2,3]),3],symbols:[]},{},{maxOperations:5});assert.ok(!limited.ok&&limited.diagnostic.code==='operation-budget');
});
test('P4 table index-list and explicit reorder make dense lists, while source exact exponents survive slots',()=>{
 assert.equal(value(['Power',-8,['At',column([['Divide',1,3],null]),1]]),-2);
 const sorted=value(['Sort',column([3,null,1])]);assert.ok(typeof sorted!=='number'&&sorted.kind==='list');assert.deepEqual(sorted.values,[1,3]);assert.equal(sorted.slots,undefined);
 const selected=value(['At',column([4,null,8]),['List',3,1]]);assert.ok(typeof selected!=='number'&&selected.kind==='list');assert.deepEqual(selected.values,[8,4]);assert.equal(selected.slots,undefined);
});
test('P4 column raw AST and slots metadata reject malformed coordinates, sparse positions and duplicate slots',()=>{
 for(const node of [['Column','table',1],['ColumnCell','',1],['AbsentCell',1]])assert.throws(()=>validateRealAst(node,REAL_LIMITS,performance.now()+1000));
 for(const slots of [{length:3,positions:[0,0]},{length:3,positions:[3]},{length:3,positions:Array(1)},{length:3,positions:[1],errors:[{position:1,diagnostic:{code:'domain-error',message:'bad'}}]}])assert.throws(()=>copyColumnSlots(slots as never,slots.positions.length));
});
test('P4 scalar/point For maps preserve a column row domain; explicit flattening remains dense and cannot hide a failed map',()=>{
 const mapped=value(['For',['Divide',1,'u'],['Bind','u',column([2,null,0,4])]]);assert.ok(typeof mapped!=='number'&&mapped.kind==='list');assert.deepEqual(mapped.values,[.5,.25]);assert.deepEqual(mapped.slots?.positions,[0,3]);assert.equal(mapped.slots?.length,4);assert.equal(mapped.slots?.errors?.[0].position,2);
 const points=value(['For',['Point','u',['Multiply',2,'u']],['Bind','u',column([1,null,3])]]);assert.ok(typeof points!=='number'&&points.kind==='list');assert.deepEqual(points.slots?.positions,[0,2]);
 const flat=value(['For',['List','u',['Add','u',1]],['Bind','u',column([1,null,3])]]);assert.ok(typeof flat!=='number'&&flat.kind==='list');assert.deepEqual(flat.values,[1,2,3,4]);assert.equal(flat.slots,undefined);
 const runtime=createRealRuntime(),run=(rawAst:RealAst)=>runtime.evaluateValue({source:'map',rawAst,symbols:[]});assert.equal(run(['For',['Divide',1,'u'],['Bind','u',['List',2,0,4]]]).ok,false);
 const conditional:RealAst=['Which',['Less','u',0],['Divide',1,0],'True',['List','u']];assert.equal(run(['For',conditional,['Bind','u',column([-1,2])]]).ok,false);assert.equal(run(['For',conditional,['Bind','u',column([2,-1])]]).ok,false);
 const limited=runtime.evaluateValue({source:'map',rawAst:['For',['Multiply','u',3],['Bind','u',column([1,2,3])]],symbols:[]},{},{maxOperations:5});assert.ok(!limited.ok&&limited.diagnostic.code==='operation-budget');
});
test('P4 list range restrictions preserve physical table rows while ordinary filtered lists are dense',()=>{
 const restricted=value(['Restrict',['Multiply',column([1,null,3]),2],['Greater','y',4]]);assert.ok(typeof restricted!=='number'&&restricted.kind==='list');assert.deepEqual(restricted.values,[6]);assert.deepEqual(restricted.slots,{length:3,positions:[2]});
 const ordinary=value(['Restrict',['List',2,6],['Greater','y',4]]);assert.ok(typeof ordinary!=='number'&&ordinary.kind==='list');assert.deepEqual(ordinary.values,[6]);assert.equal(ordinary.slots,undefined);
 const bad=value(['Restrict',['Divide',1,column([0,null,2])],['Less','y',1]]);assert.ok(typeof bad!=='number'&&bad.kind==='list');assert.deepEqual(bad.values,[.5]);assert.deepEqual(bad.slots?.positions,[2]);assert.equal(bad.slots?.errors?.[0].position,0);
});
