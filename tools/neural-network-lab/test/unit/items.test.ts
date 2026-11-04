import assert from 'node:assert/strict';
import test from 'node:test';
import {createDocumentStore,createEmptyDocument,createMathItem,createTextItem,requireMathItem} from '../../src/state/index.ts';
import {prepareDocumentPaste} from '../../src/calculator/editor/clipboard.ts';
import {scalarLiteral,numericLiteral,scalarSource} from '../../src/calculator/scalar-literal.ts';
import {createSnapshotEvaluator} from '../../src/workers/evaluate.ts';
import {createCalculatorRuntime} from '../../src/calculator/dependencies.ts';
const initial=(sources:string[])=>({...createEmptyDocument(),items:sources.map((s,i)=>createMathItem(s,'r'+i))});

test('package/P1: canonical clone, stable IDs, independent presentation, reorder and deep-copy isolation',()=>{
 const input=initial(['f(x)=x^2','f(3)','(2,4)']),store=createDocumentStore(input),start=store.getSnapshot();
 assert.deepEqual(Object.keys(start.document).sort(),['entities','initialization','items','viewport']);
 assert.deepEqual(structuredClone(start.document),JSON.parse(JSON.stringify(start.document)));
 store.dispatch({type:'set-curve-style',id:'r0',style:{color:'#ff0000',width:4,opacity:0.5,line:'dashed'}});
 store.dispatch({type:'set-expression-visible',id:'r0',visible:false});
 store.dispatch({type:'duplicate-item',id:'r0'});const copied=store.getSnapshot().document.items.find(i=>!input.items.some(old=>old.id===i.id))!;
 assert.notEqual(copied.id,'r0');assert.notEqual(requireMathItem(store.getSnapshot().document,copied.id).curveStyle,requireMathItem(store.getSnapshot().document,'r0').curveStyle);
 store.dispatch({type:'set-curve-style',id:copied.id,style:{color:'#00ff00',width:2,opacity:1,line:'solid'}});
 assert.equal(requireMathItem(store.getSnapshot().document,'r0').curveStyle.color,'#ff0000');
 const before=store.getSnapshot();store.dispatch({type:'reorder-items',ids:before.document.items.map(i=>i.id).reverse()});
 assert.equal(store.getSnapshot().versions.mathRevision,before.versions.mathRevision);
 assert.equal(store.getSnapshot().document.items.find(i=>i.id==='r0')?.id,'r0');
 assert.equal(start.document.items[0].kind==='math'&&start.document.items[0].source,'f(x)=x^2');
});

test('package/P1: folder subtrees, fresh duplicate IDs, parent validation and atomic undo',()=>{
 const folder=createTextItem('folder','Назва'),note=createTextItem('note','<script>alert(1)</script>',folder.id),row=createMathItem('7','r',folder.id);
 const store=createDocumentStore({...createEmptyDocument(),items:[folder,note,row]});
 store.dispatch({type:'duplicate-item',id:folder.id});const after=store.getSnapshot().document.items,copy=after.find(i=>i.kind==='folder'&&i.id!==folder.id)!;
 assert.equal(after.filter(i=>i.parentId===copy.id).length,2);assert.equal(new Set(after.map(i=>i.id)).size,6);
 const before=store.getSnapshot();assert.throws(()=>store.dispatch({type:'update-item',id:folder.id,patch:{parentId:folder.id}}));assert.equal(store.getSnapshot(),before);
 store.dispatch({type:'delete-item',id:folder.id});assert.equal(store.getSnapshot().document.items.length,3);store.undo();assert.deepEqual(store.getSnapshot().document.items,after);
});

test('package/P1: atomic multiline paste boundaries, whole wrappers, all-or-nothing failure and one Undo',()=>{
 for(const source of ['a=2\ny=ax\n(a,a^2)','$x$\n$y$','\\(x\\)\n\\(y\\)']){const p=prepareDocumentPaste(source);assert.ok(p.ok,JSON.stringify(p));assert.ok(p.sources.length>=2);}
 const fraction=prepareDocumentPaste('\\frac{\n1\n}{\n2\n}');assert.ok(fraction.ok);assert.equal(fraction.sources.length,1);
 const wrapped=prepareDocumentPaste('$$x+\n1$$');assert.ok(wrapped.ok);assert.equal(wrapped.sources.length,1);
 for(const bad of ['x\n1+','x\n<script>alert(1)</script>','$x\ny','text $x$\ny','\\frac{\n1\n}{\n}'])assert.equal(prepareDocumentPaste(bad).ok,false,bad);
 const store=createDocumentStore(initial(['','5']));const before=store.getSnapshot(),p=prepareDocumentPaste('a=2\ny=ax');assert.ok(p.ok);
 store.dispatch({type:'batch',commands:[{type:'update-item',id:'r0',patch:{source:p.sources[0]}},{type:'add-items',items:[createMathItem(p.sources[1],'new')],afterId:'r0'}]});
 assert.equal(store.getSnapshot().history.undoDepth,1);store.setItemSource('r1','6');store.undo();
 assert.deepEqual(store.getSnapshot().document.items.map(i=>i.kind==='math'&&i.source),['','6']);store.redo();assert.deepEqual(store.getSnapshot().document.items.map(i=>i.kind==='math'&&i.source),['a=2','y=ax','6']);
 assert.equal(before.document.items.length,2);
});

test('package/P1: scalar source alone owns values, one gesture undo, cancel and external-source fence',()=>{
 const store=createDocumentStore(initial(['a=2','y=ax']));store.dispatch({type:'set-slider',id:'r0',settings:{min:-5,max:5,step:0.25}});const depth=store.getSnapshot().history.undoDepth;
 store.beginTransaction(['r0']);for(const value of [3,1,-2])store.updateTransaction({type:'set-item-value',id:'r0',value});store.setItemSource('r1','y=ax+1');store.commitTransaction();
 assert.equal(requireMathItem(store.getSnapshot().document,'r0').source,'a=-2');assert.equal(store.getSnapshot().history.undoDepth,depth+1);
 store.undo();assert.equal(requireMathItem(store.getSnapshot().document,'r0').source,'a=2');assert.equal(requireMathItem(store.getSnapshot().document,'r1').source,'y=ax+1');store.redo();
 store.beginTransaction(['r0']);store.updateTransaction({type:'set-item-value',id:'r0',value:4});const token=store.getTransactionToken();store.setItemSource('r0','a=-3');assert.notEqual(store.getTransactionToken(),token);assert.equal(store.getTransactionToken(),null);assert.equal(requireMathItem(store.getSnapshot().document,'r0').source,'a=-3');
 const before=store.getSnapshot();assert.throws(()=>store.dispatch({type:'set-item-value',id:'r0',value:6}));assert.equal(store.getSnapshot(),before);
 for(const value of [-3,0,0.125,1e-50])assert.equal(scalarLiteral(scalarSource('a',value))?.value,value);
 for(const bad of ['','1.','NaN','Infinity','1e-','2+3'])assert.equal(numericLiteral(bad),undefined,bad);
});

test('package/P1: shared Worker context, independent numerical values, A02/A03 and explicit plot limit',async()=>{
 const evaluate=createSnapshotEvaluator(),viewport={xMin:-4,xMax:4,yMin:-10,yMax:10,width:800,height:600};
 const scene=await evaluate({rows:initial(['f(x)=x^2','g(x)=2x+1','(2,4)','f(3)']).items.map(i=>({id:i.id,source:i.source})),plot:{automatic:true,curves:[],viewport}},()=>false);
 assert.ok(scene?.result.ok);assert.equal(scene.geometry?.curves.length,4);assert.deepEqual(scene.result.value.rows[3].result,{ok:true,value:{kind:'scalar',value:9}});
 for(const a of [2,-3]){
  const rows=[{id:'a',source:`a=${a}`},{id:'curve',source:'y=ax'},{id:'point',source:'(a,a^2)'}];
  const result=await evaluate({rows,plot:{automatic:true,curves:[],viewport}},()=>false);assert.ok(result?.result.ok);
  assert.deepEqual(result.geometry?.curves.find(r=>r.id==='point')?.result,{ok:true,value:{kind:'point',coordinates:[a,a*a]}});
  const runtime=createCalculatorRuntime(),curve=runtime.prepareExplicitCurve(rows[1],rows);assert.ok(curve.ok);assert.deepEqual(runtime.evaluateExplicitCurve(curve.value,2),{ok:true,value:2*a});
 }
 const runtime=createCalculatorRuntime(),rows=[{id:'f',source:'f(x)=x^2'},{id:'g',source:'g(x)=f(x)+1'}],g=runtime.prepareExplicitCurve(rows[1],rows);assert.ok(g.ok);assert.deepEqual(runtime.evaluateExplicitCurve(g.value,3),{ok:true,value:10});
 const over=await evaluate({rows:Array.from({length:9},(_,i)=>({id:'p'+i,source:`(${i},${i})`})),plot:{automatic:true,curves:[],viewport}},()=>false);assert.ok(over?.result.ok);assert.equal(over.result.value.rows.length,9);assert.equal(over.geometry?.curves.length,0);assert.match(over.geometry?.diagnostic?.message??'',/8/);
});


test('package/P1: own-row preparation never invokes source/array accessors',()=>{
 const runtime=createCalculatorRuntime();let reads=0;
 const malicious={id:'f',get source():string{reads++;throw Error('getter');}};
 const result=runtime.preparePlot({id:'f',source:'f(x)=x'},[malicious]);assert.equal(result.ok,false);assert.equal(reads,0);
 const array=[{id:'f',source:'f(x)=x'}];Object.defineProperty(array,'0',{get(){reads++;throw Error('index getter');}});
 assert.equal(runtime.preparePlot({id:'f',source:'f(x)=x'},array).ok,false);assert.equal(reads,0);
});
