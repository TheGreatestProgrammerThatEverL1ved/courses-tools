import assert from 'node:assert/strict';
import test from 'node:test';
import {createCalculatorRuntime} from '../../src/calculator/dependencies.ts';
import type {CalculatorRow} from '../../src/calculator/dependencies.ts';
import {evaluateAnalysis} from '../../src/workers/analysis-evaluate.ts';
import {createSnapshotEvaluator} from '../../src/workers/evaluate.ts';
import {isAnalysisEntries,isComputeResponse,isComputeSnapshot} from '../../src/workers/protocol.ts';
import type {ComputeInput,ComputeRequest} from '../../src/workers/protocol.ts';
import {isAnalysisSnapshot} from '../../src/workers/analysis-protocol.ts';
import {createDocumentStore,createEmptyDocument,createMathItem,requireMathItem} from '../../src/state/index.ts';
import {createShuffleCommand} from '../../src/calculator/shuffle-command.ts';
import {copyRandomSamples} from '../../src/math/analysis/random-state.ts';
import {calculatorRows} from '../../src/calculator/tables/projection.ts';
import {createTable,copyTable} from '../../src/calculator/tables/model.ts';
import {prepareSingleExpressionPaste} from '../../src/calculator/editor/clipboard.ts';
import {rowUsesAnalysis} from '../../src/calculator/syntax/analysis-source.ts';

const viewport={xMin:-4,xMax:8,yMin:-2,yMax:7,width:650,height:450};
const wire={documentEpoch:0,mathRevision:0,inputRevision:0,viewportRevision:0,sessionId:'s',requestId:'r'};
const row=(id:string,source:string):CalculatorRow=>({id,source});
const near=(a:number,b:number,e=2e-9)=>assert.ok(Math.abs(a-b)<=e,`${a} ≠ ${b}`);
const project=async(rows:readonly CalculatorRow[],view=viewport)=>{
  const snapshot={rows,viewport:view};
  assert.ok(isAnalysisSnapshot(snapshot));
  const analysis=await evaluateAnalysis(snapshot);
  assert.equal(analysis.diagnostic,undefined);assert.ok(isAnalysisEntries(analysis.entries));
  const result=await createSnapshotEvaluator()({rows,analysis:analysis.entries,plot:{curves:[],automatic:true,viewport:view}},()=>false);
  assert.ok(result?.result.ok,JSON.stringify(result));
  assert.ok(isComputeResponse({...result,...wire,type:'result'}));
  return {result:result.result.value,geometry:result.geometry!,entries:analysis.entries};
};
test('P6 authored analysis values, fields, distribution curves and numerical plot geometry',async()=>{
  const rows=[
    row('data','L=[1,2,3]'),row('stats','S=stats(L)'),row('mean','m=S.mean'),row('var','v=var(L)'),
    row('hist','histogram([0,1,1],1)'),row('dot','dotplot([1,1,2])'),row('box','boxplot(L)'),
    row('test','T=ztest(L,1,1)'),row('field','p=T.p'),row('conf','c=T.conf(.90).upper'),
    row('null','b=T.null(2).p'),row('line','y=T.score*x'),row('pdf','y=normaldist().pdf(x)'),
    row('disc','y=discretedist([0,1],[1,3]).cdf(x)'),row('good','G=chisqgof([10,20])'),
    row('not-a-field','n=G.stderr'),row('range','d=binomialdist(2,.5).cdf(1,1)'),
  ];
  const p=await project(rows);
  const get=(id:string)=>{const v=p.result.rows.find(r=>r.id===id)!.result;assert.ok(v.ok,`${id}: ${JSON.stringify(v)}`);return v.value;};
  assert.deepEqual(get('mean'),{kind:'scalar',value:2});assert.deepEqual(get('var'),{kind:'scalar',value:1});
  const pf=get('field');assert.equal(pf.kind,'scalar');near(pf.value,.0832645166635504);
  const c=get('conf');assert.equal(c.kind,'scalar');near(c.value,2+1.6448536269514722/Math.sqrt(3));
  assert.deepEqual(get('null'),{kind:'scalar',value:1});assert.deepEqual(get('range'),{kind:'scalar',value:.5});
  assert.equal(p.result.rows.find(r=>r.id==='not-a-field')?.result.ok,false);
  for(const [id,tag] of [['hist','histogram'],['dot','dotplot'],['box','boxplot']] as const){
    assert.ok(p.entries.some(e=>e.outcome.ok&&typeof e.outcome.value!=='number'&&e.outcome.value.kind==='statistic-plot'&&e.outcome.value.name===tag));
    const g=p.geometry.curves.find(r=>r.id===id)?.result;assert.ok(g?.ok&&'segments'in g.value,JSON.stringify(g));
    assert.equal(g.value.statistic,tag);assert.ok(g.value.segments.length);
    if(tag==='histogram')assert.deepEqual(g.value.segments,[[[-.5,0],[.5,0],[.5,1],[-.5,1],[-.5,0]],[[.5,0],[1.5,0],[1.5,2],[.5,2],[.5,0]]]);
    if(tag==='dotplot')assert.deepEqual(g.value.segments,[[[1,1]],[[1,2]],[[2,1]]]);
  }
  for(const [id,expected] of [['line',(x:number)=>Math.sqrt(3)*x],['pdf',(x:number)=>Math.exp(-x*x/2)/Math.sqrt(2*Math.PI)]] as const){
    const g=p.geometry.curves.find(r=>r.id===id)?.result;
    assert.ok(g?.ok&&'segments'in g.value&&g.value.segments.flat().length>3,JSON.stringify(g));
    for(const [x,y] of g.value.segments.flat())near(y,expected(x));
  }
  const d=p.geometry.curves.find(r=>r.id==='disc')?.result;assert.ok(d?.ok&&'segments'in d.value);
  assert.deepEqual(d.value.segments,[[[-4,0],[0,0]],[[0,.25],[1,.25]],[[1,1],[8,1]]]);
  assert.deepEqual(d.value.markers?.map(m=>[m.coordinates,m.closed]),[[[0,0],false],[[0,.25],true],[[1,.25],false],[[1,1],true]]);
});

test('P6 TeX command syntax enters the same analysis lane as bare and wrapped calls',async()=>{
  for(const source of ['m=\\mean([1,2,3])','m=mean([1,2,3])','m=\\operatorname{\\mathrm{mean}}\\left([1,2,3]\\right)']){
    const rows=[row('m',source)];
    assert.ok(rowUsesAnalysis(rows[0]),source);
    const p=await project(rows);
    assert.deepEqual(p.result.rows[0].result,{ok:true,value:{kind:'scalar',value:2}},source);
  }
});

test('P6 large valid weighted discrete projection keeps exact weights in Worker geometry',async()=>{
  const p=await project([
    row('D','D=discretedist([1...4095],repeat([1.234567890123456*10^{100}],[4095]))'),
    row('mass','y=D.pmf(x)'),
  ],{...viewport,xMin:0,xMax:3.5});
  const d=p.result.rows.find(r=>r.id==='D')?.result;
  assert.ok(d?.ok&&d.value.kind==='distribution',JSON.stringify(d).slice(0,500));
  assert.ok(JSON.stringify(d.value).length>200_000);
  const r=p.geometry.curves.find(g=>g.id==='mass')?.result;
  assert.ok(r?.ok&&'segments'in r.value,JSON.stringify(r));
  assert.deepEqual(r.value.segments,[[[1,1/4095]],[[2,1/4095]],[[3,1/4095]]]);
});

test('P6 paired reductions use row positions before removing blanks; bad authored cells are not missing data',async()=>{
  const original=createTable(['x_1','y_1'],5);
  const data=[['1','','4','8','10'],['2','900','5','','9']];
  const table=copyTable({...original,columns:original.columns.map((col,i)=>({...col,cells:col.cells.map((c,j)=>({...c,source:data[i][j]}))}))});
  const items=[table,createMathItem('cov(x_1,y_1)','cov'),createMathItem('T=ttestpaired(x_1,y_1)','paired'),createMathItem('m=T.estimate','m')];
  let p=await project(calculatorRows(items));
  const val=(id:string)=>{const r=p.result.rows.find(x=>x.id===id)?.result;assert.ok(r?.ok&&r.value.kind==='scalar',JSON.stringify(r));return r.value.value;};
  near(val('cov'),16);near(val('m'),-1/3);
  const bad=copyTable({...table,columns:table.columns.map((col,i)=>i===1?{...col,cells:col.cells.map((c,j)=>j===1?{...c,source:'1/0'}:c)}:col)});
  p=await project(calculatorRows([bad,...items.slice(1)]));
  for(const id of ['cov','paired','m'])assert.equal(p.result.rows.find(r=>r.id===id)?.result.ok,false);
});

test('P6 source/clipboard lowers postfix into bounded inert AST without confusing decimals or subscripts',()=>{
  const parser=createCalculatorRuntime();
  const sources=['T=ztest([1,2,3],.5)','a=T.conf(.90).lower','d_{ab}.cdf(1,2)','normaldist().pdf(x)','S=stats([1,2,3])','b=S.q1','[1,2,3].random(3,74)','chisqtest([[2,8],[4,6]])','random()'];
  for(const source of sources){const paste=prepareSingleExpressionPaste(source);assert.ok(paste.ok,source);}
  const bad=parser.evaluate([row('data','S=stats([1,2,3])'),row('arithmetic','S+1'),row('type','mean([(1,2)])'),row('endpoint','n=normaldist().inversecdf(0)')]);
  assert.ok(bad.ok);
  assert.equal(bad.value.rows.find(r=>r.id==='arithmetic')?.result.ok,false);
});

test('P6 random values are materialized only by explicit proposal across all eight families',async()=>{
  const expressions=[
    ['random(16,17)',(n:number)=>n>=0&&n<1],['[10,20,30].random(16,17)',(n:number)=>[10,20,30].includes(n)],
    ['normaldist(3,2).random(16,17)',Number.isFinite],['uniformdist(4,9).random(16,17)',(n:number)=>n>=4&&n<=9],
    ['tdist(4,3,2).random(16,17)',Number.isFinite],['chisqdist(3).random(16,17)',(n:number)=>n>=0],
    ['binomialdist(7,.25).random(16,17)',(n:number)=>Number.isInteger(n)&&n>=0&&n<=7],
    ['poissondist(4).random(16,17)',(n:number)=>Number.isInteger(n)&&n>=0],
    ['geodist(.33).random(16,17)',(n:number)=>Number.isInteger(n)&&n>=0],
    ['discretedist([-2,0.5],[1,3]).random(16,17)',(n:number)=>n===-2||n===.5],
  ] as const;
  for(const [source,inSupport] of expressions){
    const r=row('R',source),rows=[r,row('other','random()')],evaluate=createSnapshotEvaluator();
    const initial=await evaluate({rows},()=>false);assert.ok(initial?.result.ok);
    assert.equal(initial.result.value.randomProposal,undefined);
    assert.ok(initial.result.value.rows.every(r=>!r.result.ok&&r.result.diagnostic.reason==='unrealized-random'));
    const action={rows,realizeRandom:'R'};
    assert.ok(isComputeSnapshot(action));assert.equal(isComputeSnapshot({...action,realizeShuffle:'R'}),false);
    const proposal=await evaluate(action,()=>false);assert.ok(proposal?.result.ok,source);
    assert.ok(isComputeResponse({...proposal,...wire,type:'result'}),source);
    const draws=proposal.result.value.randomProposal;
    assert.equal(draws?.length,1,JSON.stringify(proposal));assert.equal(draws[0].rowId,'R');
    const [materialized]=draws[0].samples;
    assert.equal(materialized.values.length,16);assert.ok(materialized.values.every(n=>typeof n==='number'&&inSupport(n)),source);
    const replay=await createSnapshotEvaluator()({rows:[{...r,randomSamples:draws[0].samples},rows[1]]},()=>false);
    assert.ok(replay?.result.ok);assert.equal(replay.result.value.randomProposal,undefined);
    assert.deepEqual(replay.result.value.rows[0].result,proposal.result.value.rows[0].result);
    const drawAgain=await createSnapshotEvaluator()(action,()=>false);assert.ok(drawAgain?.result.ok);
    assert.deepEqual(drawAgain.result.value.randomProposal,draws,source);
  }
});

test('P6 persisted scalar sample participates in a curve enclosure without a draw',async()=>{
  const realized={...row('R','R=random()'),randomSamples:[{site:'',recipe:'["random"]',scalar:true,values:[.625]}]};
  const p=await project([realized,row('line','y=R*x')]);
  assert.equal(p.result.randomProposal,undefined);
  const r=p.geometry.curves.find(g=>g.id==='line')?.result;
  assert.ok(r?.ok&&'segments'in r.value&&r.value.segments.flat().length>3,JSON.stringify(r));
  for(const [x,y] of r.value.segments.flat())near(y,.625*x);
});

test('P6 realized scalar is an exact numeric operand for negative-base powers',async()=>{
  const rows=[row('R','R=[3].random()'),row('q','q=(-2)^R'),row('line','y=x^R')];
  const draw=await createSnapshotEvaluator()({rows,realizeRandom:'R'},()=>false);
  assert.ok(draw?.result.ok&&draw.result.value.randomProposal?.length);
  const projection=await project([{...rows[0],randomSamples:draw.result.value.randomProposal[0].samples},...rows.slice(1)]);
  assert.deepEqual(projection.result.rows.find(r=>r.id==='q')?.result,{ok:true,value:{kind:'scalar',value:-8}});
  const result=projection.geometry.curves.find(g=>g.id==='line')?.result;
  assert.ok(result?.ok&&'segments'in result.value);
  const points=result.value.segments.flat();assert.ok(points.some(([x])=>x<-.5));
  for(const [x,y] of points)near(y,x**3);
});

test('P6 invalid current distribution parameters diagnose without losing the prior realization',async()=>{
  const store=createDocumentStore({...createEmptyDocument(),items:[
    createMathItem('a=1','a'),createMathItem('D=uniformdist(a,3)','D'),createMathItem('R=D.random(4,42)','R'),
  ]});
  const rows=()=>calculatorRows(store.getSnapshot().document.items);
  const draw=await createSnapshotEvaluator()({rows:rows(),realizeRandom:'R'},()=>false);
  assert.ok(draw?.result.ok&&draw.result.value.randomProposal?.length);
  const samples=draw.result.value.randomProposal[0].samples;
  assert.ok(store.dispatch({type:'set-random-samples',id:'R',samples}));
  store.setItemSource('a','a=4');
  const invalid=await project(rows());assert.equal(invalid.result.rows.find(r=>r.id==='R')?.result.ok,false);
  assert.deepEqual(requireMathItem(store.getSnapshot().document,'R').randomSamples,samples);
  store.setItemSource('a','a=2');
  const recovered=await project(rows()),r=recovered.result.rows.find(r=>r.id==='R')?.result;
  assert.ok(r?.ok&&r.value.kind==='list');assert.deepEqual(r.value.values,samples[0].values);
  assert.equal(recovered.result.randomProposal,undefined);
});

test('P6 explicit resampling prunes recipes retired by a structural edit, not valid dormant sites',async()=>{
  const evaluate=createSnapshotEvaluator();
  const original=await evaluate({rows:[row('R','R=random(2300,1)')],realizeRandom:'R'},()=>false);
  assert.ok(original?.result.ok&&original.result.value.randomProposal?.length);
  const randomSamples=original.result.value.randomProposal[0].samples;
  const edited={...row('R','R=join(random(2300,2),[])'),randomSamples};
  const next=await evaluate({rows:[edited],realizeRandom:'R'},()=>false);
  assert.ok(next?.result.ok&&next.result.value.randomProposal?.length,JSON.stringify(next?.result).slice(0,500));
  assert.deepEqual(next.result.value.randomProposal[0].samples.map(s=>[s.site,s.values.length]),[['/1',2300]]);
});

test('P6 resampling checks final combined size, not one new and one superseded site',async()=>{
  const evaluate=createSnapshotEvaluator(),r=row('R','R=join(random(n,1),random(4000-n,2))');
  const original=await evaluate({rows:[row('n','n=1000'),r],realizeRandom:'R'},()=>false);
  assert.ok(original?.result.ok&&original.result.value.randomProposal?.length,JSON.stringify(original?.result).slice(0,500));
  const randomSamples=original.result.value.randomProposal[0].samples;
  assert.deepEqual(randomSamples.map(s=>s.values.length),[1000,3000]);
  const replacement=await evaluate({rows:[row('n','n=3000'),{...r,randomSamples}],realizeRandom:'R'},()=>false);
  assert.ok(replacement?.result.ok&&replacement.result.value.randomProposal?.length,JSON.stringify(replacement?.result).slice(0,500));
  assert.deepEqual(replacement.result.value.randomProposal[0].samples.map(s=>s.values.length),[3000,1000]);
});

test('P6 changed symbolic receiver type can be explicitly replaced and Undo restores prior sample',async()=>{
  const store=createDocumentStore({...createEmptyDocument(),items:[
    createMathItem('L=[(1,2)]','L'),createMathItem('R=L.random()','R'),
  ]});
  const sample=()=>requireMathItem(store.getSnapshot().document,'R').randomSamples;
  async function draw(){
    const worker=new WorkerFixture(),command=createShuffleCommand(store,()=>{},{createWorker:()=>worker},undefined,undefined,'random');
    const done=command.run('R');worker.ready();await worker.finish();await done;command.dispose();
  }
  await draw();const old=sample();assert.deepEqual(old?.[0].values,[{kind:'point',coordinates:[1,2]}]);
  store.setItemSource('L','L=normaldist()');
  const replay=await project(calculatorRows(store.getSnapshot().document.items));
  assert.deepEqual(replay.result.rows.find(r=>r.id==='R')?.result,{ok:true,value:old?.[0].values[0]});
  const history=store.getSnapshot().history.undoDepth;
  await draw();assert.equal(typeof sample()?.[0].values[0],'number');assert.equal(store.getSnapshot().history.undoDepth,history+1);
  store.undo();assert.deepEqual(sample(),old);assert.equal(requireMathItem(store.getSnapshot().document,'L').source,'L=normaldist()');
});

class WorkerFixture extends EventTarget{
  inputs:ComputeInput[]=[];terminated=0;
  postMessage(v:ComputeInput){this.inputs.push(structuredClone(v));}
  terminate(){this.terminated++;}
  emit(data:unknown){this.dispatchEvent(new MessageEvent('message',{data}));}
  ready(){this.emit({...this.inputs[0],type:'ready'});}
  async finish(foreign=false){
    const {snapshot,type:_,...id}=this.inputs.find((r):r is ComputeRequest=>r.type==='evaluate')!;
    const reply=await createSnapshotEvaluator()(snapshot,()=>false);assert.ok(reply?.result.ok&&reply.result.value.randomProposal?.length);
    const result=foreign?{ok:true,value:{...reply.result.value,randomProposal:reply.result.value.randomProposal.map(p=>({...p,rowId:'elsewhere'}))}}:reply.result;
    this.emit({...id,type:'result',result});this.emit({...id,type:'result',result});
  }
}
test('P6 explicit stochastic proposal commits one history entry, never after edit/import/Undo/cancel or a foreign response',async()=>{
  for(const action of ['keep','edit','import','undo','undo-settings','cancel','foreign','resize'] as const){
    const store=createDocumentStore({...createEmptyDocument(),items:[createMathItem('R=random(6,19)','R')]});
    if(action==='undo-settings')store.dispatch({type:'network-initialization',settings:{...store.getSnapshot().document.initialization,weights:{distribution:'normal',scale:2,offset:3}}});
    else store.dispatch({type:'set-curve-label',id:'R',label:{text:'redo fence',visible:true}});
    const initial=store.getSnapshot(),worker=new WorkerFixture(),messages:string[]=[];
    let v=viewport;
    const command=createShuffleCommand(store,(_,msg)=>messages.push(msg),{createWorker:()=>worker},()=>v,undefined,'random');
    const done=command.run('R',v);worker.ready();
    if(action==='edit')store.setItemSource('R','R=random(7,19)');
    if(action==='import')store.replaceDocument(initial.document);
    if(action==='undo'||action==='undo-settings')store.undo();
    if(action==='undo-settings')assert.equal(store.getSnapshot().versions,initial.versions);
    if(action==='cancel')command.cancel();
    if(action==='resize')v={...v,width:v.width+10};
    await worker.finish(action==='foreign');await done;
    const final=store.getSnapshot(),samples=requireMathItem(final.document,'R').randomSamples;
    if(action==='keep'){
      assert.equal(samples?.[0].values.length,6);assert.equal(final.history.undoDepth,initial.history.undoDepth+1);
      store.undo();assert.equal(requireMathItem(store.getSnapshot().document,'R').randomSamples,undefined);
      store.redo();assert.deepEqual(requireMathItem(store.getSnapshot().document,'R').randomSamples,samples);
    }else assert.equal(samples,undefined,`${action}: ${messages.at(-1)}`);
    if(action==='undo-settings')assert.equal(final.history.redoDepth,1);
    assert.equal(worker.terminated,1);
    command.dispose();
  }
  assert.throws(()=>copyRandomSamples([{site:'',recipe:'["random"]',scalar:true,values:[Infinity]}]));
});
