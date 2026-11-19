import {createComputationScheduler} from '../../src/workers/scheduler.ts';
import {resolveFeatureRows} from '../../src/workers/feature-evaluate.ts';
import {createCalculatorRuntime} from '../../src/calculator/dependencies.ts';
import {createSamplingMeter} from '../../src/plot/sampling/explicit.ts';
import {createFitEvaluator} from '../../src/workers/fit-evaluate.ts';
import {isFitSnapshot} from '../../src/workers/fit-protocol.ts';
import {CURVE_FIT_OPTIONS} from '../../src/plot/curve-fit-ui.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createSnapshotEvaluator} from '../../src/workers/evaluate.ts';
import {isComputeSnapshot,isComputeResponse} from '../../src/workers/protocol.ts';
import type {ComputeInput,ComputeRequest,ComputeSnapshot} from '../../src/workers/protocol.ts';
import {copyFeatureBinding,featureSource} from '../../src/math/analysis/feature-binding.ts';
import type {FeatureBinding} from '../../src/math/analysis/feature-binding.ts';
import {createEmptyDocument,createMathItem,createDocumentStore,mathItems,requireMathItem,defaultWorkspaceLayout} from '../../src/state/index.ts';
import {createFeatureCommand} from '../../src/plot/feature-command.ts';
import {exportPortable,readPortable} from '../../src/persistence/serialize.ts';
import {newWork} from '../../src/persistence/work.ts';
import {defaultCoordinates} from '../../src/plot/coordinates/settings.ts';
const viewport={xMin:-5,xMax:5,yMin:-5,yMax:5,width:400,height:400};
const bound=(featureBinding:FeatureBinding,id='p')=>({...createMathItem(featureSource(featureBinding),id),featureBinding});
const row=(item:ReturnType<typeof bound>)=>({id:item.id,source:item.source,featureBinding:item.featureBinding});
const recipe=copyFeatureBinding({kind:'root',symbol:'P_1',sources:['c'],interval:[-5,5],ordinal:1,expectedCount:2});
const wire=<T extends object>(out:T)=>({...out,type:'result',sessionId:'s',requestId:'r',documentEpoch:0,mathRevision:0,inputRevision:0,viewportRevision:0});
async function evaluate(snapshot:ComputeSnapshot){assert.ok(isComputeSnapshot(snapshot));const out=await createSnapshotEvaluator()(snapshot,()=>false);assert.ok(out&&isComputeResponse(wire(out)),JSON.stringify(out));assert.ok(out.result.ok);return out;}
const value=(out:Awaited<ReturnType<typeof evaluate>>,id:string)=>{assert.ok(out.result.ok);const row=out.result.value.rows.find(r=>r.id===id)!;assert.ok(row.result.ok,JSON.stringify(row));return row.result.value;};
test('P4 inspection Worker returns original roots/intersections/extrema and raw log/degrees trace with strict wire guards',async()=>{
 const rows=[{id:'c',source:'y=x^2-1'},{id:'b',source:'y=x'}];
 for(const mode of ['roots','extrema','intersections'] as const){const out=await evaluate({rows,inspection:{sourceId:'c',mode,viewport,...(mode==='intersections'?{otherId:'b'}:{})}});assert.ok(out.inspection?.ok);const points=out.inspection.value.points;if(mode==='roots')assert.equal(points.length,2);if(mode==='extrema'){assert.equal(points.length,1);assert.deepEqual(points[0].coordinates,[0,-1]);}if(mode==='intersections')assert.equal(points.length,2);const corrupt={...wire(out),inspection:{ok:true,value:{...out.inspection.value,points:[{...points[0],coordinates:[Infinity,0]},...points.slice(1)]}}};assert.equal(isComputeResponse(corrupt),false);}
 const trace=await evaluate({rows:[{id:'c',source:'y=sin(x)'}],inspection:{sourceId:'c',mode:'trace',x:90,viewport:{...viewport,xMin:1,xMax:100,coordinates:{...defaultCoordinates,x:{...defaultCoordinates.x,scale:'log'},angle:'degrees'}}}});assert.ok(trace.inspection?.ok);assert.deepEqual(trace.inspection.value.points,[{kind:'trace',coordinates:[90,1]}]);
 for(const inspection of [{sourceId:'c',mode:'trace',x:NaN,viewport},{sourceId:'c',mode:'roots',x:1,viewport},{sourceId:'c',otherId:'c',mode:'intersections',viewport}])assert.equal(isComputeSnapshot({rows,inspection}),false);
 const pole=await evaluate({rows:[{id:'c',source:'y=1/x'}],inspection:{sourceId:'c',mode:'roots',viewport}});assert.ok(pole.inspection?.ok);assert.deepEqual(pole.inspection.value.points,[]);
});
test('P4 live roots use stable curve IDs, feed dependent formulas, change with parameters and refuse changed branch counts',async()=>{
 const run=(a:number)=>evaluate({rows:[{id:'a',source:'a='+a},{id:'c',source:'y=x^2-a'},row(bound(recipe)),{id:'d',source:'distance(P_1,(0,0))'}],plot:{automatic:true,curves:[],viewport}});
 for(const a of [1,4]){const out=await run(a),p=value(out,'p'),d=value(out,'d');assert.ok(p.kind==='point'&&d.kind==='scalar');assert.ok(Math.abs(p.coordinates[0]-Math.sqrt(a))<1e-10);assert.equal(p.coordinates[1],0);assert.ok(Math.abs(d.value-Math.sqrt(a))<1e-10);assert.ok(out.result.ok);assert.deepEqual(out.result.value.rows.find(r=>r.id==='p')!.dependencies,['c']);}
 const missing=await run(-1);assert.ok(missing.result.ok);const p=missing.result.value.rows.find(r=>r.id==='p')!.result;assert.ok(!p.ok&&p.diagnostic.reason==='feature-branch-changed');assert.ok(!missing.geometry?.curves.some(r=>r.id==='p'));assert.ok(!missing.result.value.rows.find(r=>r.id==='d')!.result.ok);
 const restored=await run(1);assert.equal(value(restored,'p').kind,'point');
 const removed=await evaluate({rows:[row(bound(recipe))]});assert.ok(removed.result.ok);assert.ok(!removed.result.value.rows[0].result.ok);if(!removed.result.value.rows[0].result.ok)assert.match(removed.result.value.rows[0].result.diagnostic.message,/missing-source/);
});
test('P4 live trace and extrema remain dependent; actual source cycles never publish provisional coordinates',async()=>{
 const trace=copyFeatureBinding({kind:'trace',sources:['c'],symbol:'P_1',x:2}),minimum=copyFeatureBinding({kind:'minimum',sources:['c'],symbol:'P_2',interval:[-3,3],ordinal:0,expectedCount:1});
 const out=await evaluate({rows:[{id:'a',source:'a=3'},{id:'c',source:'y=(x-a+3)^2+1'},row(bound(trace)),row(bound(minimum,'m'))]});assert.deepEqual(value(out,'p'),{kind:'point',coordinates:[2,5]});const m=value(out,'m');assert.ok(m.kind==='point');assert.ok(Math.abs(m.coordinates[0])<1e-8&&Math.abs(m.coordinates[1]-1)<1e-8);
 const cycle=await evaluate({rows:[{id:'c',source:'y=x+distance(P_1,(0,0))'},row(bound(recipe))]});assert.ok(cycle.result.ok);const p=cycle.result.value.rows.find(r=>r.id==='p')!.result;assert.ok(!p.ok&&p.diagnostic.code==='cyclic-dependency',JSON.stringify(cycle));
});
test('P4 feature bindings validate without invoking getters, stay immutable and roundtrip with capability and shared Undo',async()=>{
 let reads=0;const bad={...recipe,get ordinal(){reads++;return 0;}};assert.throws(()=>copyFeatureBinding(bad));assert.equal(reads,0);for(const candidate of [{...recipe,expectedCount:0},{...recipe,ordinal:2},{...recipe,sources:['a','b']},{...recipe,interval:[1,1]},{...recipe,extra:0}])assert.throws(()=>copyFeatureBinding(candidate));
 const store=createDocumentStore({...createEmptyDocument(),items:[createMathItem('y=x^2-1','c')]}),before=store.getSnapshot();store.dispatch({type:'add-items',items:[bound(recipe)],afterId:'c'});const after=store.getSnapshot();assert.equal(after.history.undoDepth,before.history.undoDepth+1);assert.ok(Object.isFrozen(requireMathItem(after.document,'p').featureBinding));store.undo();assert.deepEqual(store.getSnapshot().document,before.document);store.redo();assert.deepEqual(store.getSnapshot().document,after.document);
 assert.throws(()=>store.setItemSource('p','P_1=(99,99)'));
 const file=await exportPortable({document:after.document,selection:after.session,workspace:defaultWorkspaceLayout,resources:[],work:newWork()}),read=await readPortable(file);assert.deepEqual(read.document,after.document);const json=JSON.parse(await file.text());assert.ok(json.requiredCapabilities.includes('plot.live-features.v1'));json.requiredCapabilities=json.requiredCapabilities.filter((c:string)=>c!=='plot.live-features.v1');await assert.rejects(readPortable(new Blob([JSON.stringify(json)])),/capability/);
 const rows=mathItems(read.document).map(({id,source,featureBinding})=>({id,source,...(featureBinding?{featureBinding}:{})}));const reopened=await evaluate({rows});assert.equal(value(reopened,'p').kind,'point');
});
class WorkerFixture extends EventTarget{
 requests:ComputeInput[]=[];terminations=0;tamper=false;
 postMessage(input:ComputeInput){this.requests.push(structuredClone(input));}terminate(){this.terminations++;}
 ready(){this.dispatchEvent(new MessageEvent('message',{data:{...this.requests[0],type:'ready'}}));}
 async reply(){const request=this.requests.filter((r):r is ComputeRequest=>r.type==='evaluate').at(-1)!;const {type:_type,snapshot,...metadata}=request,out=await createSnapshotEvaluator()(snapshot,()=>false);const response=this.tamper&&out?.inspection?.ok?{...out,inspection:{ok:true,value:{...out.inspection.value,query:{...out.inspection.value.query,sourceId:'foreign'}}}}:out;this.dispatchEvent(new MessageEvent('message',{data:{...metadata,type:'result',...response}}));}
}
test('P4 feature command fences exact accepted/source/epoch/extent/transaction and creates one live or copy history command',async()=>{
 for(const action of ['live','copy','source','epoch','transaction','extent','silent-save-extent','cancel','dispose'] as const){
  const store=createDocumentStore({...createEmptyDocument(),items:[createMathItem('y=x^2-1','c')]}),worker=new WorkerFixture();let actualViewport={...viewport};
  const original=await evaluate({rows:[{id:'c',source:'y=x^2-1'}],plot:{automatic:true,curves:[],viewport}}),publication={...original,metadata:{requestId:'accepted',...store.getSnapshot().versions},sessionId:'main'};
  const target=()=>{const s=store.getSnapshot();return s.history.transactionActive?undefined:{key:JSON.stringify([s.versions,actualViewport]),publication,versions:s.versions,rows:mathItems(s.document).map(({id,source})=>({id,source})),selectedId:'c',viewport:actualViewport};};
  const command=createFeatureCommand(store,target,{createWorker:()=>worker}),pending=command.run('roots');worker.ready();const before=store.getSnapshot();
  if(action==='source')store.setItemSource('c','y=x^2-4');if(action==='epoch')store.replaceDocument(store.getSnapshot().document);if(action==='transaction')store.beginTransaction(['c']);if(action==='extent')actualViewport={...actualViewport,width:500};if(action==='cancel')command.cancel();if(action==='dispose')command.dispose();
  await worker.reply();await pending;if(action==='silent-save-extent')actualViewport={...actualViewport,width:500};
  const id=command.save(1,action==='live');
  if(action==='live'||action==='copy'){assert.ok(id);const saved=requireMathItem(store.getSnapshot().document,id);assert.equal(!!saved.featureBinding,action==='live');assert.equal(store.getSnapshot().history.undoDepth,before.history.undoDepth+1);store.undo();assert.equal(store.getSnapshot().document.items.length,1);}
  else assert.equal(id,undefined,action);
  command.dispose();assert.equal(worker.terminations,1,action);
 }
});
test('P4 live feature values can be reused only under the same authored sources, dimensions, angle and semantic limits',async()=>{
 const evaluator=createSnapshotEvaluator(),binding=copyFeatureBinding({kind:'root',sources:['c'],symbol:'P_1',interval:[0,10],ordinal:0,expectedCount:1}),rows=[{id:'c',source:'y=x-width/100'},row(bound(binding))];
 for(const width of [400,400,500,400]){const out=await evaluator({rows,plot:{automatic:true,curves:[],viewport:{...viewport,width}}},()=>false);assert.ok(out?.result.ok);const point=out.result.value.rows.find(r=>r.id==='p')!.result;assert.ok(point.ok&&point.value.kind==='point');assert.ok(Math.abs(point.value.coordinates[0]-width/100)<1e-8);}
 const limited=await evaluator({rows,budget:{maxOperations:2},plot:{automatic:true,curves:[],viewport}},()=>false);assert.ok(limited?.result.ok);assert.equal(limited.result.value.rows.find(r=>r.id==='p')!.result.ok,false);
 const trace=copyFeatureBinding({kind:'trace',sources:['c'],symbol:'P_1',x:90}),trig=[{id:'c',source:'y=sin(x)'},row(bound(trace))];
 for(const angle of ['radians','degrees','radians'] as const){const out=await evaluator({rows:trig,plot:{automatic:true,curves:[],viewport:{...viewport,coordinates:{...defaultCoordinates,angle}}}},()=>false);assert.ok(out?.result.ok);const point=out.result.value.rows.find(r=>r.id==='p')!.result;assert.ok(point.ok&&point.value.kind==='point');assert.ok(Math.abs(point.value.coordinates[1]-(angle==='degrees'?1:Math.sin(90)))<1e-12);}
});

test('P4 fit preparation resolves live point dependencies with the same raw sources and capabilities',async()=>{
 const binding=copyFeatureBinding({kind:'trace',sources:['c'],symbol:'P_1',x:2}),fit={id:'f',source:'y=x+distance(P_1,(0,0))'},rows=[{id:'c',source:'y=x^2-1'},row(bound(binding)),fit],snapshot={...CURVE_FIT_OPTIONS,curve:fit,rows,viewport:{xMin:-1,xMax:1,yMin:-5,yMax:5},extent:{width:400,height:400},interval:{xMin:-1,xMax:1}};
 assert.ok(isFitSnapshot(snapshot));const result=await createFitEvaluator()(snapshot,()=>false);assert.ok(result?.result.status==='estimated',JSON.stringify(result));assert.ok(Math.abs(result.result.sampleBounds[0]-(Math.sqrt(13)-1))<1e-12);assert.ok(Math.abs(result.result.sampleBounds[1]-(Math.sqrt(13)+1))<1e-12);
});

test('P4 live cycle analysis preserves counterfactual For scope and rejects still-active point arguments',async()=>{
 const binding=copyFeatureBinding({kind:'root',symbol:'P_1',sources:['c'],interval:[-5,5],ordinal:0,expectedCount:1}),healed=await evaluate({rows:[{id:'v',source:'V=distance(P_1,(0,0))'},{id:'c',source:'y=(V for P_1=[(1,0)])[1]+x'},row(bound(binding))]});const point=value(healed,'p');assert.ok(point.kind==='point'&&Math.abs(point.coordinates[0]+1)<1e-8);
 const active=await evaluate({rows:[{id:'f',source:'f(t)=1'},{id:'c',source:'y=(x for a=[1])[1]+f(P_1)'},row(bound(binding))]});assert.ok(active.result.ok);const failure=active.result.value.rows.find(row=>row.id==='p')!.result;assert.ok(!failure.ok&&failure.diagnostic.code==='cyclic-dependency',JSON.stringify(active));
});

test('P4 inspection scheduler rejects a valid-shaped result for a different captured query',async()=>{
 const worker=new WorkerFixture();worker.tamper=true;const scheduler=createComputationScheduler({createWorker:()=>worker,maxAutomaticRestarts:0});try{
  const ticket=scheduler.submit({rows:[{id:'c',source:'y=x'}],inspection:{sourceId:'c',mode:'roots',viewport}},{documentEpoch:0,mathRevision:0,inputRevision:0,viewportRevision:0});worker.ready();await worker.reply();const done=await ticket.completion;assert.ok(done.status==='error'&&done.failure.code==='malformed-response');
 }finally{scheduler.dispose();}
});
test('P4 live feature aggregate refuses exhausted jobs without producing provisional values',async()=>{
 const rows=Array.from({length:300},(_,i)=>{const binding=copyFeatureBinding({...recipe,symbol:'P_'+i});return row(bound(binding,'p'+i));}),meter=createSamplingMeter({maxTimeMs:1});meter.start-=1000;
 const result=await resolveFeatureRows(createCalculatorRuntime(),rows,meter,()=>false);assert.ok(result);assert.equal(result.failures.size,300);assert.ok(result.rows.every(r=>r.source.endsWith('=1/0')));
 assert.equal(isComputeSnapshot({rows:[{...rows[0],sliderBounds:{min:'0',max:'1',step:'.1'}}]}),false);
});
