import test from 'node:test';
import assert from 'node:assert/strict';
import {makeList,collectionOperation,applyStoredShuffle,drawShuffleOrder} from '../../src/math/collections.ts';
import type {NumericList,RuntimeValue} from '../../src/math/contract.ts';
import {createCalculatorRuntime} from '../../src/calculator/dependencies.ts';
import {createSnapshotEvaluator} from '../../src/workers/evaluate.ts';
import {isComputeResponse,isPlotGeometry} from '../../src/workers/protocol.ts';
const meter={check:()=>{},charge:()=>{}};
const list=(values:readonly number[],prefix='k')=>makeList(values,values.map((_,i)=>prefix+i));
const call=(op:Parameters<typeof collectionOperation>[0],...args:RuntimeValue[])=>collectionOperation(op,args,meter);
const values=(value:RuntimeValue)=>{assert.ok(typeof value!=='number'&&value.kind==='list');return value.values;};
test('P4 collections core: catalog repeat/join/sort/unique and one-based index have independent values',()=>{
 assert.deepEqual(values(call('Repeat',list([2,4]),list([1,2])).value),[2,4,4]);assert.deepEqual(values(call('Join',list([1]),list([2])).value),[1,2]);
 const s=call('Sort',list([2,1,2]));assert.deepEqual(values(s.value),[1,2,2]);assert.deepEqual((s.value as NumericList).keys,['k1','k0','k2']);
 const u=call('Unique',list([2,1,2]));assert.deepEqual(values(u.value),[2,1]);assert.deepEqual(u.origins,[{argument:0,index:0},{argument:0,index:1}]);
 assert.equal(call('At',list([2,4,8]),2).value,4);assert.deepEqual(values(call('At',list([2,4,8]),list([3,1,3],'index')).value),[8,2,8]);
 assert.deepEqual(values(call('Sort',list([1e308,-1e308])).value),[-1e308,1e308]);
});
test('P4 list keys follow elements across ties, repeats, joins and duplicate selections',()=>{
 const a=list([2,4]);for(const result of [call('Join',a,a),call('Repeat',a,list([2,2])),call('At',a,list([1,1,2],'i'))]){
  assert.ok(typeof result.value!=='number'&&result.value.kind==='list');assert.equal(new Set(result.value.keys).size,result.value.values.length);assert.equal(result.origins?.length,result.value.values.length);assert.deepEqual(structuredClone(result),result);
 }
 const points=makeList([{kind:'point',coordinates:[1,2]},{kind:'point',coordinates:[1,2]},{kind:'point',coordinates:[0,0]}],['a','b','c']);
 const unique=call('Unique',points).value;assert.deepEqual((unique as NumericList).keys,['a','c']);const sorted=call('Sort',points,list([3,1,2])).value;assert.deepEqual((sorted as NumericList).keys,['b','c','a']);
 assert.ok(Object.isFrozen(points.values)&&Object.isFrozen(points.values[0]));assert.deepEqual(values(call('Unique',list([-0,0,1,1])).value),[-0,1]);
});
test('P4 empty lists retain known type and invalid indices/counts/keys/mismatches fail visibly',()=>{
 assert.deepEqual(values(call('Join',list([]),list([])).value),[]);assert.deepEqual(values(call('Sort',list([])).value),[]);assert.deepEqual(values(call('Unique',list([])).value),[]);
 const empty=call('Repeat',list([1,2]),list([0,0])).value;assert.ok(typeof empty!=='number'&&empty.kind==='list');assert.equal(empty.elementType,'scalar');assert.deepEqual(empty.values,[]);
 for(const index of [0,-1,1.5,3,NaN,Infinity])assert.throws(()=>call('At',list([1,2]),index));
 for(const counts of [[-1,2],[1.5,2],[4097,0],[1]])assert.throws(()=>call('Repeat',list([1,2]),list(counts)));
 assert.throws(()=>call('Join',list([1]),2));assert.throws(()=>call('Sort',list([1,2]),list([1])));assert.throws(()=>makeList([1,2],['same','same']));assert.throws(()=>makeList([1,{kind:'point',coordinates:[0,0]}],['a','b']));
 assert.throws(()=>makeList(Array.from({length:4097},()=>1),Array.from({length:4097},(_,i)=>String(i))));
});
test('P4 Fisher–Yates realizes one actual bounded permutation; stored keys apply without drawing again',()=>{
 const samples=[2**32-1,0,1];let draws=0;const original=['a','b','c'],order=drawShuffleOrder(original,meter,()=>{draws++;return samples.shift()!;});assert.deepEqual(order,['c','b','a']);assert.equal(draws,3);assert.deepEqual(original,['a','b','c']);
 const input=makeList([10,20,30],original),out=applyStoredShuffle(input,order,meter);assert.deepEqual(values(out.value),[30,20,10]);assert.deepEqual((out.value as NumericList).keys,order);assert.deepEqual(out.origins,[{argument:0,index:2},{argument:0,index:1},{argument:0,index:0}]);
 assert.throws(()=>applyStoredShuffle(input,['a','a','c'],meter));assert.throws(()=>applyStoredShuffle(input,['a','b','missing'],meter));let retries=0;assert.throws(()=>drawShuffleOrder(original,meter,()=>{retries++;return 2**32-1;}));assert.equal(retries,256);
 assert.deepEqual(drawShuffleOrder([],meter),[]);assert.deepEqual(drawShuffleOrder(['a'],meter),['a']);
});
test('P4 list runtime retains exact source exponents through arithmetic, selection and sort',()=>{
 const r=createCalculatorRuntime();
 const value=(source:string)=>{const out=r.evaluate([{id:'list',source}]);assert.ok(out.ok);const row=out.value.rows[0].result;assert.ok(row.ok,JSON.stringify(row));return row.value;};
 for(const [source,expected] of [['[1,2,3]^2',[1,4,9]],['repeat([2,4],[1,2])',[2,4,4]],['[2,4,8][3,1,3]',[8,2,8]],['(-8)^{[1/3,2/3]}',[-2,4]]] as const){const actual=value(source);assert.equal(actual.kind,'list');assert.ok(actual.kind==='list');actual.values.forEach((n,i)=>assert.ok(typeof n==='number'&&Math.abs(n-expected[i])<1e-12));}
 for(const source of ['(-8)^{sort([2/3,1/3])[1]}','(-2)^{[9007199254740993-9007199254740992][1]}'])assert.deepEqual(value(source),{kind:'scalar',value:-2});
 for(const source of ['(-8)^{[1/3+1e-17][1]}','[1,2]+[1]','[1,2][0]','[1,(2,3)]','[[1,2]]']){const out=r.evaluate([{id:'a',source}]);assert.ok(out.ok);assert.equal(out.value.rows[0].result.ok,false,source);}
});
test('P4 authored list keys survive dependencies and row reorder and follow stable sort ties',()=>{
 const r=createCalculatorRuntime(),rows=[{id:'a',source:'a=1'},{id:'L',source:'L=[3,a,2]'},{id:'S',source:'S=sort(L)'},{id:'C',source:'L'}];
 const read=(input:typeof rows)=>{const out=r.evaluate(input);assert.ok(out.ok);return new Map(out.value.rows.map(row=>{assert.ok(row.result.ok&&row.result.value.kind==='list'||row.id==='a');return [row.id,row.result.ok?row.result.value:undefined];}));};
 const initial=read(rows),L=initial.get('L') as NumericList,S=initial.get('S') as NumericList;assert.deepEqual((initial.get('C') as NumericList).keys,L.keys);assert.deepEqual(S.keys,[L.keys[1],L.keys[2],L.keys[0]]);
 assert.deepEqual(read([...rows].reverse()).get('S'),S);
 const changed=read(rows.map(row=>row.id==='a'?{...row,source:'a=4'}:row));assert.deepEqual((changed.get('L') as NumericList).keys,L.keys);assert.deepEqual((changed.get('S') as NumericList).keys,[L.keys[2],L.keys[0],L.keys[1]]);
});
test('P4 point lists traverse Worker as keyed point sets, preserve scalar consumers and respect shared budgets',async()=>{
 const viewport={xMin:-1,xMax:5,yMin:-1,yMax:5,width:400,height:400},rows=[{id:'L',source:'L=[1,2,3]'},{id:'P',source:'P=(L,L^2)'},{id:'D',source:'distance(P,(0,0))'}];
 const run=(maxVertices=100)=>createSnapshotEvaluator()({rows,plot:{automatic:true,curves:[],viewport,budget:{maxVertices}}},()=>false);
 const out=await run();assert.ok(out?.result.ok&&out.geometry&&isPlotGeometry(out.geometry));assert.equal(out.geometry.curves.length,1);
 const point=out.geometry.curves[0];assert.equal(point.id,'P');assert.ok(point.result.ok&&!('kind' in point.result.value));assert.deepEqual(point.result.value.segments,[[[1,1]],[[2,4]],[[3,9]]]);assert.equal(point.result.value.topology,'points');assert.equal(new Set(point.result.value.elementKeys).size,3);
 assert.ok(isComputeResponse({...out,type:'result',sessionId:'s',requestId:'r',documentEpoch:0,mathRevision:0,inputRevision:0,viewportRevision:0}));
 const lengths=out.result.value.rows[2].result;assert.ok(lengths.ok&&lengths.value.kind==='list');assert.deepEqual(lengths.value.values,[Math.sqrt(2),Math.sqrt(20),Math.sqrt(90)]);
 const small=await run(2);assert.ok(small?.geometry&&isPlotGeometry(small.geometry));assert.equal(small.geometry.curves[0].result.ok,false);
 const malformed=structuredClone(out.geometry);const sample=malformed.curves[0].result;assert.ok(sample.ok&&!('kind' in sample.value));(sample.value as any).elementKeys=['same','same','third'];assert.equal(isPlotGeometry(malformed),false);
});
