import test from 'node:test';
import assert from 'node:assert/strict';
import {createCalculatorRuntime} from '../../src/calculator/dependencies.ts';
import {createRealRuntime} from '../../src/math/runtime.ts';
import {symbolsIn} from '../../src/math/engine-adapter.ts';
import {createSnapshotEvaluator} from '../../src/workers/evaluate.ts';
import {isComputeResponse,isPlotGeometry} from '../../src/workers/protocol.ts';
import {prepareDocumentPaste,prepareSingleExpressionPaste} from '../../src/calculator/editor/clipboard.ts';
import {createDocumentStore,createEmptyDocument,createMathItem,defaultWorkspaceLayout} from '../../src/state/index.ts';
import {exportPortable,readPortable} from '../../src/persistence/serialize.ts';
import {newWork} from '../../src/persistence/work.ts';
const r=createCalculatorRuntime();
const value=(source:string)=>{const out=r.evaluate([{id:'g',source}]);assert.ok(out.ok);const row=out.value.rows[0].result;assert.ok(row.ok,JSON.stringify(row));return row.value;};
const numbers=(source:string)=>{const out=value(source);assert.ok(out.kind==='list');return out.values;};
test('P4 finite ranges: independent integer/decimal/descending/empty values without epsilon endpoints',()=>{
 for(const [source,expected] of [['[1...5]',[1,2,3,4,5]],['[1,3...9]',[1,3,5,7,9]],['[0,.1...0.3]',[0,.1,.2,.3]],['[0,.1...0.29999999999999999]',[0,.1,.2]],['[5,4...1]',[5,4,3,2,1]],['[5...1]',[]],['[2...2]',[2]]] as const)assert.deepEqual(numbers(source),expected,source);
 for(const source of ['[1,1...5]','[1...1000000000]','[1e300,1e300+1...1e300+2]']){const out=r.evaluate([{id:'g',source}]);assert.ok(out.ok);assert.equal(out.value.rows[0].result.ok,false,source);}
});
test('P4 comprehensions: Cartesian/dependent/nested scopes, points, empty and no capture',()=>{
 assert.deepEqual(numbers('x^2 for x=[1,2]'),[1,4]);assert.deepEqual(numbers('a*b for a=[1...3],b=[1...a]'),[1,2,4,3,6,9]);
 const grid=value('(a,b) for a=[1,2],b=[3,4]');assert.ok(grid.kind==='list');assert.deepEqual(grid.values.map(p=>{assert.ok(typeof p!=='number'&&p.kind==='point');return p.coordinates;}),[[1,3],[1,4],[2,3],[2,4]]);assert.equal(new Set(grid.keys).size,4);
 assert.deepEqual(numbers('(a+b for b=[1,2]) for a=[10,20]'),[11,12,21,22]);assert.deepEqual(numbers('(a^2 for a=[1,2]) for a=[10]'),[1,4]);
 assert.deepEqual(numbers('sqrt(-1) for x=[]'),[]);assert.deepEqual(numbers('x^2 for x=[],y=[1/0]'),[]);
 const out=r.evaluate([{id:'a',source:'a=99'},{id:'f',source:'f(t)=(t+a for a=[1,2])'},{id:'c',source:'f(a)'}]);assert.ok(out.ok);const result=out.value.rows[2].result;assert.ok(result.ok&&result.value.kind==='list');assert.deepEqual(result.value.values,[100,101]);assert.deepEqual(out.value.rows[0].result,{ok:true,value:{kind:'scalar',value:99}});
});
test('P4 generator raw AST and exact exponent provenance survive decimal/rational generation',()=>{
 const runtime=createRealRuntime(),parsed=runtime.parse('x^2 for x=[1/3,2/3]');assert.ok(parsed.ok);assert.deepEqual(parsed.value.rawAst,['For',['Power','x',2],['Bind','x',['List',['Divide',1,3],['Divide',2,3]]]]);assert.deepEqual(symbolsIn(parsed.value.rawAst),[]);
 assert.deepEqual(value('(-8)^{[0,1/3...1][2]}'),{kind:'scalar',value:-2});assert.deepEqual(value('(-8)^{(x for x=[1/3])[1]}'),{kind:'scalar',value:-2});assert.deepEqual(value('(-8)^{(cases(x>0:1/3,2/3) for x=[1])[1]}'),{kind:'scalar',value:-2});
 assert.deepEqual(value('([0,.1...0.3])[4]'),{kind:'scalar',value:.3});
});
test('P4 generator budgets and invalid binder/index/input/type refuse atomically and recover',()=>{
 for(const source of ['a for a=2','a for a=[1],a=[2]','a for pi=[1]','a for width=[1]','(a,b) for a=[1...100],b=[1...100]','x for x=[1,2,3],y=[1...4096]','(a,a) for a=[(1,2)]']){const out=r.evaluate([{id:'g',source}]);assert.ok(out.ok);assert.equal(out.value.rows[0].result.ok,false,source);}
 const limited=r.evaluate([{id:'g',source:'x^2 for x=[1...10]'}],{maxOperations:5});assert.ok(limited.ok);assert.equal(limited.value.rows[0].result.ok,false);assert.deepEqual(numbers('x^2 for x=[1,2]'),[1,4]);
});
test('P4 generated point sets and scalar families use existing Worker wire and geometry contracts',async()=>{
 const viewport={xMin:-1,xMax:5,yMin:-1,yMax:10,width:400,height:400};
 for(const source of ['(a,a^2) for a=[1...3]','y=(a*x for a=[1,2])']){
  const out=await createSnapshotEvaluator()({rows:[{id:'g',source}],plot:{automatic:true,curves:[],viewport}},()=>false);assert.ok(out?.geometry&&isPlotGeometry(out.geometry),JSON.stringify(out));assert.ok(isComputeResponse({...out,type:'result',sessionId:'s',requestId:'r',documentEpoch:0,mathRevision:0,inputRevision:0,viewportRevision:0}));const sample=out.geometry.curves[0].result;assert.ok(sample.ok&&!('kind' in sample.value));assert.equal(sample.value.status,'sampled',JSON.stringify(sample));
 }
});
test('P4 generator paste preserves scoped AST/range indexing and rejects incomplete payloads atomically',()=>{
 for(const source of ['x^2 for x=[1,2]','(a,b) for a=[1...3],b=[1,3...5]','y=(a*x for a=[1,2])','[0,.1...0.3]',String.raw`\left[1,3\ldots9\right]`]){
  const p=prepareSingleExpressionPaste(source);assert.ok(p.ok,source);const out=r.evaluate([{id:'g',source:p.latex}]);assert.ok(out.ok);assert.ok(out.value.rows[0].result.ok,JSON.stringify(out));
 }
 const p=prepareSingleExpressionPaste('L[1...3]');assert.ok(p.ok);const out=r.evaluate([{id:'L',source:'L=[10,20,30,40]'},{id:'g',source:p.latex}]);assert.ok(out.ok);const result=out.value.rows[1].result;assert.ok(result.ok&&result.value.kind==='list');assert.deepEqual(result.value.values,[10,20,30]);
 for(const bad of ['x^2 for','x for x=','[1...]','[...3]','[1,2,3...5]','a=2\nx for x='])assert.equal(prepareDocumentPaste(bad).ok,false,bad);
});
test('P4 for generalizes dependent definitions without mutating global values or capturing function parameters',()=>{
 const run=(rows:{id:string;source:string}[])=>{const out=r.evaluate(rows);assert.ok(out.ok);const result=out.value.rows.at(-1)!.result;assert.ok(result.ok&&result.value.kind==='list',JSON.stringify(out));return {doc:out.value,values:result.value.values};};
 for(const source of ['b=4','b=1/0',undefined]){
  const out=run([...(source?[{id:'b',source}]:[]),{id:'V',source:'V=(b,b^2)'},{id:'g',source:'V for b=[1,2]'}]);assert.deepEqual(out.values.map(v=>{assert.ok(typeof v!=='number'&&v.kind==='point');return v.coordinates;}),[[1,1],[2,4]]);if(source==='b=4')assert.deepEqual(out.doc.rows[0].result,{ok:true,value:{kind:'scalar',value:4}});
 }
 assert.deepEqual(run([{id:'a',source:'a=99'},{id:'f',source:'f(t)=a*t'},{id:'g',source:'f(2) for a=[1,2]'}]).values,[2,4]);
 assert.deepEqual(run([{id:'a',source:'a=99'},{id:'f',source:'f(a)=a+1'},{id:'g',source:'f(10) for a=[1,2]'}]).values,[11,11]);
 assert.deepEqual(run([{id:'a',source:'a=99'},{id:'g',source:'a for a=[a,2]'}]).values,[99,2]);
 assert.deepEqual(run([{id:'a',source:'a=99'},{id:'g',source:'join((a for a=[1]),[a])'}]).values,[1,99]);
 const curve=r.preparePlot({id:'c',source:'y=f(x)'},[{id:'f',source:'f(t)=(t for x=[1,2])'}]);assert.ok(curve.ok&&curve.value.kind==='curve-family');const traced=createRealRuntime().evaluateValue(curve.value,{x:7});assert.ok(traced.ok&&typeof traced.value!=='number'&&traced.value.kind==='list');assert.deepEqual(traced.value.values,[7,7]);
});
test('P4 scoped source cycles are diagnosed only when still active; duplicate definitions never choose an arbitrary value',()=>{
 const out=r.evaluate([{id:'a',source:'a=b'},{id:'b',source:'b=a'},{id:'g',source:'a for b=[1,2]'}]);assert.ok(out.ok);assert.equal(out.value.rows[0].result.ok,false);const result=out.value.rows[2].result;assert.ok(result.ok&&result.value.kind==='list');assert.deepEqual(result.value.values,[1,2]);
 const healed=r.evaluate([{id:'a',source:'a=(b for a=[1,2])'},{id:'b',source:'b=a'}]);assert.ok(healed.ok);assert.ok(healed.value.rows.every(row=>row.result.ok));
 const cycle=r.evaluate([{id:'a',source:'a=(b for x=[1,2])'},{id:'b',source:'b=a'}]);assert.ok(cycle.ok);assert.ok(cycle.value.rows.some(row=>!row.result.ok&&row.result.diagnostic.code==='cyclic-dependency'));
 for(const sources of [['c=1','c=2','c for x=[1,2]'],['f(t)=(f(t) for a=[1])','f(2)']]){const result=r.evaluate(sources.map((source,i)=>({id:'r'+i,source})));assert.ok(result.ok);assert.equal(result.value.rows.at(-1)!.result.ok,false,JSON.stringify(result));}
});
test('P4 generators require portable capability, preserve raw source and duplicate realized composite keys',async()=>{
 const sources=['x^2 for x=[1...3]','(a,b) for a=[1,2],b=[3,4]','shuffle((x for x=[1...4]))'],rows=sources.map((source,i)=>({id:'g'+i,source})),out=r.evaluate(rows,{},'g2');assert.ok(out.ok);const proposal=out.value.shuffleProposal!;
 const store=createDocumentStore({...createEmptyDocument(),items:rows.map(row=>({...createMathItem(row.source,row.id),...(proposal.find(p=>p.rowId===row.id)?{shuffleOrders:proposal.find(p=>p.rowId===row.id)!.orders}:{})}))});
 const state={document:store.getSnapshot().document,selection:store.getSnapshot().session,workspace:defaultWorkspaceLayout,resources:[],work:newWork()},file=await exportPortable(state),read=await readPortable(file);assert.deepEqual(read.document,state.document);
 const json=JSON.parse(await file.text());assert.ok(json.requiredCapabilities.includes('calculator.generators.v1'));json.requiredCapabilities=json.requiredCapabilities.filter((c:string)=>c!=='calculator.generators.v1');await assert.rejects(readPortable(new Blob([JSON.stringify(json)])),/capability/);
 store.dispatch({type:'duplicate-item',id:'g2'});const duplicated=store.getSnapshot().document.items.filter(item=>item.kind==='math'&&item.source===sources[2]);assert.equal(duplicated.length,2);
 const results=duplicated.map(item=>{assert.ok(item.kind==='math');const d=r.evaluate([item]);assert.ok(d.ok);const result=d.value.rows[0].result;assert.ok(result.ok&&result.value.kind==='list');return result.value;});assert.deepEqual(results[0].values,results[1].values);assert.notDeepEqual(results[0].keys,results[1].keys);
});
