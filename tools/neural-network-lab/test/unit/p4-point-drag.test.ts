import test from 'node:test';
import assert from 'node:assert/strict';
import {createCalculatorRuntime} from '../../src/calculator/dependencies.ts';
import {createDocumentStore,createMathItem} from '../../src/state/index.ts';
import {pointDragPlan,createPointDrag,pointFromScreen} from '../../src/plot/drag-point.ts';
import {defaultCoordinates} from '../../src/plot/coordinates/settings.ts';
import {defaultWorkspaceLayout} from '../../src/state/workspace.ts';
import {newWork} from '../../src/persistence/work.ts';
const setup=(sources:readonly string[])=>{const store=createDocumentStore();store.dispatch({type:'add-items',items:sources.map((s,i)=>createMathItem(s,'i'+i))});const document=store.getSnapshot().document;const result=createCalculatorRuntime().evaluate(document.items.flatMap(i=>i.kind==='math'&&i.source?[{id:i.id,source:i.source,...(i.sliderBounds?{sliderBounds:i.sliderBounds}:{})}]:[]));assert.ok(result.ok);return {store,document,calculation:result.value};};
const source=(store:ReturnType<typeof createDocumentStore>,id:string)=>{const i=store.getSnapshot().document.items.find(i=>i.id===id);assert.ok(i?.kind==='math');return i.source;};
test('P4 drag shared a in (a,a²): a changes atomically, one Undo and dependent formulas keep source',()=>{
 const {store,document,calculation}=setup(['a=2','(a,a^2)','y=ax']),row=calculation.rows.find(r=>r.id==='i1')!,plan=pointDragPlan(row,calculation,document);assert.ok(plan);assert.deepEqual(plan.axes,[0]);
 const before=store.getSnapshot(),g=createPointDrag(store,plan);assert.ok(g.update([3,123]));assert.ok(g.update([4,456]));assert.equal(source(store,'i0'),'a=4');assert.equal(source(store,'i1'),'(a,a^2)');assert.equal(store.getSnapshot().history.undoDepth,before.history.undoDepth);g.finish();assert.equal(store.getSnapshot().history.undoDepth,before.history.undoDepth+1);
 store.undo();assert.equal(source(store,'i0'),'a=2');store.redo();assert.equal(source(store,'i0'),'a=4');assert.equal(source(store,'i2'),'y=ax');
});
test('P4 drag two independent variables shares one transaction; same-variable axes have one inverse',()=>{
 const {store,document,calculation}=setup(['a=1','b=2','P=(a,b)','(a,a)']),plan=pointDragPlan(calculation.rows[2],calculation,document);assert.ok(plan);assert.deepEqual(plan.axes,[0,1]);const g=createPointDrag(store,plan);g.update([3,4]);g.finish();assert.equal(source(store,'i0'),'a=3');assert.equal(source(store,'i1'),'b=4');store.undo();assert.equal(source(store,'i0'),'a=1');assert.equal(source(store,'i1'),'b=2');
 const diagonal=pointDragPlan(calculation.rows[3],calculation,document);assert.ok(diagonal);assert.deepEqual(diagonal.axes,[0]);
});
test('P4 literal point drag preserves ID, cancels, and moving back/clicking has no history or normalization change',()=>{
 const {store,document,calculation}=setup(['P=\\left(2,4\\right)']),plan=pointDragPlan(calculation.rows[0],calculation,document);assert.ok(plan);const before=store.getSnapshot(),g=createPointDrag(store,plan);g.update([3,5]);assert.equal(source(store,'i0'),'P=(3,5)');g.update([2,4]);g.finish();assert.equal(source(store,'i0'),'P=\\left(2,4\\right)');assert.equal(store.getSnapshot().history.undoDepth,before.history.undoDepth);
 const cancelled=createPointDrag(store,plan);cancelled.update([-1,7]);cancelled.cancel();assert.equal(source(store,'i0'),'P=\\left(2,4\\right)');assert.equal(store.getSnapshot().document.items.find(i=>i.id==='i0')!.id,'i0');
});
test('P4 mixed literal/shared coordinates update both sources atomically and negative literals remain movable',()=>{
 const {store,document,calculation}=setup(['a=2','P=\\left(a,-1\\right)']),plan=pointDragPlan(calculation.rows[1],calculation,document);assert.ok(plan);assert.deepEqual(plan.axes,[0,1]);
 const before=store.getSnapshot(),g=createPointDrag(store,plan);g.update([3,-4]);g.finish();assert.equal(source(store,'i0'),'a=3');assert.equal(source(store,'i1'),'P=(a,-4)');assert.equal(store.getSnapshot().history.undoDepth,before.history.undoDepth+1);store.undo();assert.equal(source(store,'i0'),'a=2');assert.equal(source(store,'i1'),'P=\\left(a,-1\\right)');
});
test('P4 own source editing cancels drag without overwriting new draft or applying stale tail',()=>{
 const {store,document,calculation}=setup(['a=2','(a,a^2)']),plan=pointDragPlan(calculation.rows[1],calculation,document);assert.ok(plan);let cleaned=0;const g=createPointDrag(store,plan,()=>cleaned++);g.update([3,9]);store.setItemSource('i0','a=7');assert.equal(g.owned(),false);assert.equal(cleaned,1);assert.equal(g.update([9,81]),false);g.cancel();assert.equal(source(store,'i0'),'a=7');
});
test('P4 dependency draft, replacement epoch and viewport changes revoke drag and preserve foreign state',async()=>{
 const {store,document,calculation}=setup(['a=2','b=3','(a,b^2)']),plan=pointDragPlan(calculation.rows[2],calculation,document);assert.ok(plan);const g=createPointDrag(store,plan);g.update([4,9]);store.setItemSource('i1','b=5');await Promise.resolve();assert.equal(g.owned(),false);assert.equal(source(store,'i0'),'a=2');assert.equal(source(store,'i1'),'b=5');
 assert.throws(()=>createPointDrag(store,plan),/актуального/);
 const fresh=createCalculatorRuntime().evaluate(store.getSnapshot().document.items.flatMap(i=>i.kind==='math'&&i.source?[{id:i.id,source:i.source}]:[]));assert.ok(fresh.ok);const p=pointDragPlan(fresh.value.rows.find(r=>r.id==='i2')!,fresh.value,store.getSnapshot().document);assert.ok(p);const next=createPointDrag(store,p);next.update([6,25]);store.updateTransaction({type:'set-viewport',viewport:{xMin:1,xMax:10,yMin:1,yMax:10}});await Promise.resolve();assert.equal(next.owned(),false);assert.equal(source(store,'i0'),'a=2');
});
test('P4 log drag inverse returns raw 1/10/100 and refuses underflow/overflow',()=>{
 const v={xMin:1,xMax:100,yMin:1,yMax:100,width:400,height:400,coordinates:{...defaultCoordinates,x:{...defaultCoordinates.x,scale:'log' as const},y:{...defaultCoordinates.y,scale:'log' as const}}};
 assert.deepEqual(pointFromScreen(v,0,400),[1,1]);assert.deepEqual(pointFromScreen(v,200,200),[10,10]);assert.deepEqual(pointFromScreen(v,400,0),[100,100]);assert.throws(()=>pointFromScreen(v,1000000,0));assert.throws(()=>pointFromScreen(v,-1000000,0));
});
test('P4 computed points have no guessed inverse; invalid/shared bound restrictions are explicit',()=>{
 const {store,document,calculation}=setup(['a=2','A=(a,0)','midpoint(A,(0,4))']);assert.equal(pointDragPlan(calculation.rows[2],calculation,document),undefined);
 store.dispatch({type:'set-slider',id:'i0',settings:{min:0,max:3,step:1}});const d=store.getSnapshot().document,p=pointDragPlan(calculation.rows[1],calculation,d);assert.ok(p);const g=createPointDrag(store,p);assert.throws(()=>g.update([4,0]),/межами/);g.cancel();assert.equal(source(store,'i0'),'a=2');
});
test('P4 document replacement fences the retired gesture from new sources and epoch',()=>{
 const {store,document,calculation}=setup(['a=2','(a,a^2)']),plan=pointDragPlan(calculation.rows[1],calculation,document);assert.ok(plan);const g=createPointDrag(store,plan);g.update([3,9]);
 store.replaceWork({document,workspace:defaultWorkspaceLayout,work:newWork(),resources:[]});const replaced=store.getSnapshot();assert.equal(g.owned(),false);assert.equal(g.update([9,81]),false);g.cancel();assert.equal(store.getSnapshot(),replaced);assert.equal(source(store,'i0'),'a=2');
});
