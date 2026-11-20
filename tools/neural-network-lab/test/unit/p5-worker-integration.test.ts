import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateAnalysis} from '../../src/workers/analysis-evaluate.ts';
import {analysisIdentity,isAnalysisInput,isAnalysisResponse} from '../../src/workers/analysis-protocol.ts';
import type {AnalysisInput,AnalysisRequest} from '../../src/workers/analysis-protocol.ts';
import {createSnapshotEvaluator} from '../../src/workers/evaluate.ts';
import {createFitEvaluator} from '../../src/workers/fit-evaluate.ts';
import {createFitScheduler} from '../../src/workers/fit-scheduler.ts';
import {isFitSnapshot} from '../../src/workers/fit-protocol.ts';
import type {FitRequest} from '../../src/workers/fit-protocol.ts';
import {createComputationScheduler} from '../../src/workers/scheduler.ts';
import {isComputeSnapshot} from '../../src/workers/protocol.ts';
import type {ComputeInput,ComputeRequest} from '../../src/workers/protocol.ts';
import {copyFeatureBinding,featureSource} from '../../src/math/analysis/feature-binding.ts';
import {createPlotSession} from '../../src/plot/session.ts';
import type {PlotDisplay} from '../../src/plot/session.ts';
import {CURVE_FIT_OPTIONS} from '../../src/plot/curve-fit-ui.ts';
import {createShuffleCommand} from '../../src/calculator/shuffle-command.ts';
import {calculatorRows} from '../../src/calculator/tables/projection.ts';
import {bindingSource} from '../../src/network/bindings.ts';
import type {NetworkBinding} from '../../src/network/bindings.ts';
import {createNetwork,setNetworkValue} from '../../src/network/model.ts';
import {createDocumentStore,createEmptyDocument,createMathItem,requireMathItem} from '../../src/state/index.ts';

const bounds={xMin:-2,xMax:2,yMin:-40,yMax:40},extent={width:560,height:420},viewport={...bounds,...extent};
const close=(actual:number,expected:number)=>assert.ok(Math.abs(actual-expected)<1e-8,`${actual} ≠ ${expected}`);
const turn=()=>new Promise<void>(resolve=>queueMicrotask(resolve));

class Transport<T extends {type:string}> extends EventTarget{
  sent:T[]=[];terminations=0;
  postMessage(message:T){this.sent.push(structuredClone(message));}
  emit(data:unknown){this.dispatchEvent(new MessageEvent('message',{data}));}
  ready(type='ready'){this.emit({...this.sent[0],type});}
  terminate(){this.terminations++;}
}
class ComputeTransport extends Transport<ComputeInput>{
  readonly evaluate=createSnapshotEvaluator();
  get request(){return this.sent.filter((message):message is ComputeRequest=>message.type==='evaluate').at(-1)!;}
  async reply(request=this.request){
    const {snapshot,type:_,...identity}=request;
    const result=await this.evaluate(snapshot,()=>false);
    assert.ok(result);this.emit({...identity,type:'result',...result});
  }
}
const project=async(rows:ReturnType<typeof calculatorRows>)=>{
  const analysis=await evaluateAnalysis({rows,viewport});
  assert.equal(analysis.diagnostic,undefined);
  const outcome=await createSnapshotEvaluator()({rows,analysis:analysis.entries,plot:{curves:[],automatic:true,viewport}},()=>false);
  assert.ok(outcome?.result.ok,JSON.stringify(outcome));
  return {analysis:analysis.entries,outcome};
};

test('P5 adaptive integral survives authored analysis projection and dependent geometry',async()=>{
  const expected=.5+1/5000000;
  const rows=calculatorRows([
    createMathItem(String.raw`I=\int_0^1 (\sin(8\pi x)^2+x^4/1000000) dx`,'integral'),
    createMathItem('measurementValue(I)','scalar'),
    createMathItem('y=measurementValue(I)*x','line'),
  ]);
  const {analysis,outcome}=await project(rows);
  const entry=analysis.find(e=>e.outcome.ok&&typeof e.outcome.value==='object'&&e.outcome.value.kind==='measurement');
  assert.ok(entry?.outcome.ok&&typeof entry.outcome.value==='object'&&entry.outcome.value.kind==='measurement');
  close(entry.outcome.value.value,expected);
  assert.ok(outcome.result.ok);
  const scalar=outcome.result.value.rows.find(row=>row.id==='scalar')?.result;
  assert.ok(scalar?.ok&&scalar.value.kind==='scalar',JSON.stringify(scalar));
  close(scalar.value.value,expected);
  const curve=outcome.geometry?.curves.find(curve=>curve.id==='line')?.result;
  assert.ok(curve?.ok&&'segments' in curve.value);
  const points=curve.value.segments.flat();
  assert.ok(points.some(([x])=>Math.abs(x)>=1));
  for(const [x,y] of points)close(y,expected*x);
});

test('P5 analysis and Fit consume an actual positive-root recipe; prerequisite analysis does not read graph placeholders',async()=>{
  const featureBinding=copyFeatureBinding({kind:'root',symbol:'P_1',sources:['roots'],interval:[-3,3],ordinal:1,expectedCount:2});
  const point={...createMathItem(featureSource(featureBinding),'live'),featureBinding};
  const sum=createMathItem('s=sum_{n=1}^4 distance(P_1,(0,0))','sum'),line=createMathItem('y=s*x','line');
  // Both sources give the two roots ±1, but the second must collect a
  // prerequisite before locating the root, not just during the final pass.
  for(const source of ['y=x^2-1','y=x^2-(a-2)']){
    const items=[createMathItem('a=sum_{j=1}^2 j','prerequisite'),createMathItem(source,'roots'),point,sum,line];
    const rows=calculatorRows(items),{analysis,outcome}=await project(rows);
    assert.ok(outcome.result.ok);
    const row=outcome.result.value.rows.find(row=>row.id==='sum')!;
    assert.ok(row.result.ok&&row.result.value.kind==='scalar',JSON.stringify(row));
    close(row.result.value.value,4);
    assert.ok(!analysis.some(entry=>entry.outcome.ok&&entry.outcome.value===0),'synthetic (0,0) must not be collected');
    const live=outcome.result.value.rows.find(row=>row.id==='live')!;
    assert.deepEqual(live.dependencies,['roots']);assert.deepEqual(live.featureBinding,featureBinding);
    const curve=outcome.geometry?.curves.find(curve=>curve.id==='line')?.result;
    assert.ok(curve?.ok&&'segments' in curve.value&&curve.value.segments.length);
    for(const segment of curve.value.segments)for(const [x,y] of segment)close(y,4*x);
    const fit=await createFitEvaluator()({...CURVE_FIT_OPTIONS,curve:rows.find(row=>row.id==='line')!,rows,analysis,
      viewport:bounds,extent,interval:{xMin:bounds.xMin,xMax:bounds.xMax}},()=>false);
    assert.ok(fit?.result.status==='estimated',JSON.stringify(fit));
    close(fit.result.sampleBounds[0],-8);close(fit.result.sampleBounds[1],8);
  }
});

test('P5 session sends the same network snapshot and live provenance to analysis, plot and Fit',async t=>{
  const model0=createNetwork(2,[],1),model=setNetworkValue(model0,model0.inputs[1].id,2);
  const binding:NetworkBinding={networkId:model.id,neuronId:model.layers[0].neurons[0].id,quantity:'z'};
  const featureBinding=copyFeatureBinding({kind:'trace',symbol:'P_1',sources:['network'],x:1});
  const store=createDocumentStore({...createEmptyDocument(),network:model,viewport:bounds,items:[
    {...createMathItem(bindingSource(binding),'network'),binding},
    {...createMathItem(featureSource(featureBinding),'live'),featureBinding},
    createMathItem('s=sum_{n=1}^4 distance(P_1,(0,0))','sum'),createMathItem('y=s*x','line'),
  ]});
  store.selectItem('line');
  const main=new ComputeTransport(),fit=new Transport<FitRequest>(),analysis=new Transport<AnalysisInput>();
  const prior=Object.getOwnPropertyDescriptor(globalThis,'Worker');
  Object.defineProperty(globalThis,'Worker',{configurable:true,value:class {
    constructor(url:URL){assert.match(url.pathname,/\/analysis\.worker\.ts$/);return analysis;}
  }});
  t.after(()=>{if(prior)Object.defineProperty(globalThis,'Worker',prior);else Reflect.deleteProperty(globalThis,'Worker');});
  let frame:(()=>void)|undefined,display:PlotDisplay|undefined;
  const session=createPlotSession(store,createComputationScheduler({createWorker:()=>main,maxAutomaticRestarts:0}),v=>{display=v;},{
    request(callback){frame=callback;return 1;},cancel(){frame=undefined;},
  },{readExtent:()=>extent,createFitScheduler:()=>createFitScheduler({createWorker:()=>fit,maxAutomaticRestarts:0})});
  t.after(()=>session.dispose());
  const flush=()=>{const cb=frame;frame=undefined;assert.ok(cb);cb();};
  session.resize(extent.width,extent.height);flush();await turn();
  main.ready();await main.reply();await turn();
  assert.equal(display?.analysisPhase,'waiting');assert.equal(session.canFitCurve(),false);
  analysis.ready();
  const run=analysis.sent[1] as AnalysisRequest;
  assert.ok(isAnalysisInput(run));assert.equal(run.snapshot.network?.model?.inputs[1].value,2);
  assert.deepEqual(run.snapshot.rows.find(row=>row.id==='live')?.featureBinding,featureBinding);
  assert.equal(isAnalysisInput({...run,snapshot:{...run.snapshot,network:{...run.snapshot.network,bindings:[{rowId:'missing',binding}]}}}),false);
  const identity=analysisIdentity(run),result={...identity,type:'result',...await evaluateAnalysis(run.snapshot)};
  assert.ok(isAnalysisResponse(result));analysis.emit({...identity,type:'started'});analysis.emit(result);
  await turn();flush();
  assert.deepEqual(main.request.snapshot.network,run.snapshot.network);
  await main.reply();await turn();
  const scalar=display?.calculation?.ok&&display.calculation.value.rows.find(row=>row.id==='sum')?.result;
  assert.ok(scalar&&scalar.ok&&scalar.value.kind==='scalar',JSON.stringify(display?.calculation));
  const slope=4*Math.sqrt(10);close(scalar.value.value,slope);
  assert.equal(session.canFitCurve(),true);
  store.selectItem('network');assert.equal(session.canFitCurve(),false);
  store.selectItem('line');assert.equal(session.canFitCurve(),true);
  const pending=session.fitCurve(CURVE_FIT_OPTIONS);
  fit.ready('fit-ready');const request=fit.sent.find(message=>message.type==='fit-request')!;
  assert.deepEqual(request.snapshot.network,run.snapshot.network);
  assert.deepEqual(request.snapshot.analysis,result.entries);
  const linked=request.snapshot.rows.find(row=>row.id==='network')!;
  assert.equal(isFitSnapshot({...request.snapshot,curve:linked}),false);
  const evaluation=await createFitEvaluator()(request.snapshot,()=>false);
  assert.ok(evaluation?.result.status==='estimated',JSON.stringify(evaluation));
  close(evaluation.result.sampleBounds[0],-2*slope);close(evaluation.result.sampleBounds[1],2*slope);
  fit.emit({...request,type:'fit-result',...evaluation});assert.equal((await pending).status,'applied');
});

test('P5 shuffle only uses accepted current analysis/mode/extent and commits one authored permutation',async t=>{
  const store=createDocumentStore({...createEmptyDocument(),complexMode:true,viewport:bounds,items:[
    createMathItem('s=sum_{n=1}^4 n','sum'),createMathItem('L=shuffle([s,s+1])','list'),
  ]});
  const main=new ComputeTransport(),shuffle=new ComputeTransport(),analysisWorkers:Transport<AnalysisInput>[]=[];
  const prior=Object.getOwnPropertyDescriptor(globalThis,'Worker');
  Object.defineProperty(globalThis,'Worker',{configurable:true,value:class {
    constructor(){const w=new Transport<AnalysisInput>();analysisWorkers.push(w);return w;}
  }});
  t.after(()=>{if(prior)Object.defineProperty(globalThis,'Worker',prior);else Reflect.deleteProperty(globalThis,'Worker');});
  let frame:(()=>void)|undefined,liveExtent=extent;
  const session=createPlotSession(store,createComputationScheduler({createWorker:()=>main,maxAutomaticRestarts:0}),()=>{},{
    request(callback){frame=callback;return 1;},cancel(){frame=undefined;},
  });
  const notes:string[]=[],readContext=()=>session.shuffleContext(liveExtent);
  let uses=0;
  const command=createShuffleCommand(store,(_,text)=>notes.push(text),{
    createWorker:()=>++uses===1?shuffle:stale,
  },undefined,readContext),stale=new ComputeTransport();
  t.after(()=>{command.dispose();session.dispose();});
  const flush=()=>{const cb=frame;frame=undefined;assert.ok(cb);cb();};
  session.resize(extent.width,extent.height);flush();await turn();main.ready();await main.reply();await turn();
  await command.run('list');assert.equal(uses,0);assert.match(notes.at(-1)!,/актуальних/);
  const w=analysisWorkers[0];w.ready();const request=w.sent[1] as AnalysisRequest,identity=analysisIdentity(request);
  w.emit({...identity,type:'started'});w.emit({...identity,type:'result',...await evaluateAnalysis(request.snapshot)});
  await turn();flush();await main.reply();await turn();
  const context=readContext();assert.ok(context);
  const before=store.getSnapshot(),pending=command.run('list');shuffle.ready();
  assert.equal(shuffle.request.snapshot.complexMode,true);
  assert.deepEqual(shuffle.request.snapshot.analysis,context.analysis);
  assert.deepEqual(shuffle.request.snapshot.environment,context.viewport);
  for(const [name,value] of Object.entries(before.versions))assert.equal(shuffle.request[name as keyof typeof before.versions],value);
  await shuffle.reply();await pending;
  const after=store.getSnapshot(),item=requireMathItem(after.document,'list');
  assert.equal(after.history.undoDepth,before.history.undoDepth+1);
  assert.equal(item.source,'L=shuffle([s,s+1])');assert.equal(item.shuffleOrders?.length,1);assert.equal(item.shuffleOrders[0].order.length,2);
  const values=await createSnapshotEvaluator()({rows:calculatorRows(after.document.items),analysis:context.analysis,complexMode:true},()=>false);
  assert.ok(values?.result.ok);
  const list=values.result.value.rows.find(row=>row.id==='list')?.result;
  assert.ok(list?.ok&&list.value.kind==='list');
  assert.deepEqual([...list.value.values].sort(),[10,11]);
  assert.ok(store.undo());assert.deepEqual(store.getSnapshot().document,before.document);
  assert.ok(store.redo());assert.deepEqual(store.getSnapshot().document,after.document);

  flush();await turn();await main.reply();await turn();
  const next=analysisWorkers[1];next.ready();const job=next.sent[1] as AnalysisRequest,id=analysisIdentity(job);
  next.emit({...id,type:'started'});next.emit({...id,type:'result',...await evaluateAnalysis(job.snapshot)});
  await turn();flush();await main.reply();await turn();
  const current=store.getSnapshot(),invalidated=command.run('list');stale.ready();
  liveExtent={...extent,width:extent.width+1}; // DOM changed before ResizeObserver.
  await stale.reply();await invalidated;
  assert.equal(store.getSnapshot(),current);assert.match(notes.at(-1)!,/скасовано/);
});

test('P5 explicit shuffle realizes an aggregate site without granting an ordinary frame realization',async()=>{
  const source='s=\\sum_{n=1}^{4}(shuffle([1,2])[1])';
  const rows=[{id:'sum',source}],diagnostic=await evaluateAnalysis({rows,viewport});
  assert.equal(diagnostic.diagnostic,undefined);
  assert.ok(diagnostic.entries.some(e=>!e.outcome.ok&&e.outcome.diagnostic.reason==='unrealized-shuffle'));
  assert.equal(isComputeSnapshot({rows,plot:{curves:[],automatic:true,viewport},realizeShuffle:'sum'}),false);
  const evaluate=createSnapshotEvaluator();
  const before=await evaluate({rows,analysis:diagnostic.entries},()=>false);
  assert.ok(before?.result.ok);
  assert.equal(before.result.value.shuffleProposal,undefined);
  const action=await evaluate({rows,analysis:diagnostic.entries,environment:viewport,realizeShuffle:'sum'},()=>false);
  assert.ok(action?.result.ok,JSON.stringify(action));
  const [proposal]=action.result.value.shuffleProposal??[];
  assert.equal(proposal?.rowId,'sum');
  assert.equal(proposal.orders.length,1);
  const outcome=action.result.value.rows[0].result;
  assert.ok(outcome.ok&&outcome.value.kind==='scalar'&&[4,8].includes(outcome.value.value));
  const committed=[{...rows[0],shuffleOrders:proposal.orders}];
  const ready=await evaluateAnalysis({rows:committed,viewport});
  const after=await evaluate({rows:committed,analysis:ready.entries},()=>false);
  assert.ok(after?.result.ok);
  assert.equal(after.result.value.shuffleProposal,undefined);
  assert.deepEqual(after.result.value.rows[0].result,outcome);
  const again=await evaluate({rows:committed,analysis:ready.entries,environment:viewport,realizeShuffle:'sum'},()=>false);
  assert.ok(again?.result.ok);
  assert.equal(again.result.value.shuffleProposal?.[0]?.rowId,'sum','old success must not skip authorized realization');
});

test('P5 real projection of a complex value has the same domain in plot, Fit and trace',async()=>{
  const curve={id:'line',source:'y=x+Re(sqrt(-1))'},rows=[curve],complexMode=true as const;
  const draw=await createSnapshotEvaluator()({rows,complexMode,plot:{curves:[],automatic:true,viewport}},()=>false);
  const shape=draw?.geometry?.curves[0].result;
  assert.ok(shape?.ok&&'segments'in shape.value&&shape.value.segments.length);
  assert.deepEqual(shape.value.gaps,[]);
  for(const [x,y] of shape.value.segments.flat())close(y,x);
  const fit=await createFitEvaluator()({...CURVE_FIT_OPTIONS,curve,rows,complexMode,
    viewport:bounds,extent,interval:{xMin:bounds.xMin,xMax:bounds.xMax}},()=>false);
  assert.ok(fit?.result.status==='estimated',JSON.stringify(fit));
  close(fit.result.sampleBounds[0],-2);close(fit.result.sampleBounds[1],2);
  const frame=await createSnapshotEvaluator()({rows,complexMode,inspection:{mode:'trace',sourceId:curve.id,x:1,viewport}},()=>false);
  assert.ok(frame?.inspection?.ok,JSON.stringify(frame));
  assert.deepEqual(frame.inspection.value.points[0].coordinates,[1,1]);
  const real=await createSnapshotEvaluator()({rows,inspection:{mode:'trace',sourceId:curve.id,x:1,viewport}},()=>false);
  assert.ok(!real?.inspection?.ok||real.inspection.value.points.length===0);
});
