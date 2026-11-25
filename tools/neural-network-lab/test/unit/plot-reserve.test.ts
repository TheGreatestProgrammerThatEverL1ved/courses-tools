import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { calculatorRows } from '../../src/calculator/tables/projection.ts';
import { pasteTable, parseTablePaste } from '../../src/calculator/tables/edit.ts';
import { copyTable, createTable } from '../../src/calculator/tables/model.ts';
import { createCalculatorRuntime } from '../../src/calculator/dependencies.ts';
import { createNetwork } from '../../src/network/model.ts';
import { bindingSource } from '../../src/network/bindings.ts';
import { validateStructure } from '../../src/persistence/validate.ts';
import { createMathItem } from '../../src/state/items.ts';
import { evaluateAnalysis } from '../../src/workers/analysis-evaluate.ts';
import { createSnapshotEvaluator } from '../../src/workers/evaluate.ts';
import { evaluateReserve } from '../../src/workers/reserve-evaluate.ts';
import { canReserveEvaluatedDocument, isReserveRequest, reserveGeometryMatches, reserveLimits, reserveMaxGeometryBytes, reserveViewport, spatialReserveViewport } from '../../src/workers/reserve-protocol.ts';
import type { ReserveSnapshot } from '../../src/workers/reserve-protocol.ts';
import { mergeReserveRows, reserveCovers, reserveEntry, reserveFitsPreview } from '../../src/plot/reserve.ts';
import { axisLineSegments, proveReserveAxisLine } from '../../src/plot/reserve-axis-line.ts';
import { defaultCoordinates } from '../../src/plot/coordinates/settings.ts';
import { copyFeatureBinding, featurePointSource, featureSource } from '../../src/math/analysis/feature-binding.ts';
import { projectReserveFeatures } from '../../src/plot/reserve-features.ts';

const viewport = { xMin:-10,xMax:10,yMin:-10,yMax:10,width:651,height:477 };
function snapshot(source: string): ReserveSnapshot {
  const rows = [{ id:'row',source }];
  return {rows,plot:{curves:rows,viewport}};
}
async function sample(input: ReserveSnapshot) {
  const row = (await evaluateReserve(input))?.curves[0];
  assert.ok(row?.result.ok && !('kind' in row.result.value));
  return row.result.value;
}

test('reserve covers bounded pan/zoom and keeps the physical width/height in formulas', async () => {
  const origin = reserveViewport(viewport)!;
  assert.deepEqual(origin,{xMin:-20,xMax:20,yMin:-20,yMax:20,width:1953,height:1431});
  for (const scale of [Math.sqrt(2),1/Math.sqrt(2)]) {
    assert.ok(reserveCovers(origin,{...viewport,xMin:-10*scale,xMax:10*scale,yMin:-10*scale,yMax:10*scale}));
  }
  assert.ok(!reserveCovers(origin,{...viewport,xMin:-3,xMax:3}));
  assert.ok(!reserveCovers(origin,{...viewport,yMax:21}));
  const curve=await sample(snapshot('y=width/1000+height/1000'));
  assert.equal(curve.segments[0][0][0],-20);
  assert.equal(curve.segments[0].at(-1)?.[0],20);
  assert.ok(curve.segments[0].every(([,y])=>Math.abs(y-1.128)<1e-14));
});

test('reserve uses the linked kernel, existing spatial proof and simple affine region', async () => {
  const model=createNetwork(1,[],1); // identity activation, weight 1, bias 0
  const binding={networkId:model.id,neuronId:model.layers[0].neurons[0].id,quantity:'a' as const};
  const linked=await sample({...snapshot(bindingSource(binding)),network:{model,bindings:[{rowId:'row',binding}]}});
  assert.deepEqual(linked.segments[0][0],[-20,-20]);
  assert.deepEqual(linked.segments[0].at(-1),[20,20]);
  assert.ok(linked.segments[0].every(([x,y])=>x===y));

  const vertical=await sample(snapshot('x=1'));
  assert.equal(vertical.topology,'path');
  const intervals=vertical.segments.map(path=>{
    assert.ok(path.every(([x])=>x===1)); return path.map(([,y])=>y).sort((a,b)=>a-b);
  }).sort((a,b)=>a[0]-b[0]);
  let cursor=-20;
  for (const [lo,hi] of intervals) { assert.equal(lo,cursor); cursor=hi; }
  assert.equal(cursor,20);

  const region=await sample(snapshot('x>1'));
  assert.equal(region.topology,'region');
  assert.deepEqual(region.boundaryKinds,['strict']);
  assert.ok(region.boundarySegments?.flat().every(([x])=>x===1));
  assert.ok(region.segments.flat().every(([x])=>x>=1&&x<=20));
});

test('reserve refuses analysis snapshots, incomplete and out-of-bounds spatial results', async () => {
  const request=(payload:ReserveSnapshot)=>({type:'reserve',requestId:'reserve/1',snapshot:payload});
  const input=snapshot('x>1'), origin=reserveViewport(viewport)!;
  assert.equal(isReserveRequest(request(input)),true);
  assert.equal(isReserveRequest(request(snapshot("y=f'(x)"))),false);
  assert.equal(isReserveRequest(request({...input,analysis:[]} as ReserveSnapshot)),false);
  const geometry=(await evaluateReserve(input))!;
  const row=geometry.curves[0], curve=await sample(input);
  const matches=(replacement:unknown)=>reserveGeometryMatches({...geometry,curves:[{...row,result:{ok:true,value:replacement}}]},origin,input.rows);
  assert.equal(matches({...curve,status:'unresolved',gaps:[{xMin:-20,xMax:20,reason:'unresolved'}]}),false);
  assert.equal(matches({...curve,boundarySegments:[[[1,-25],[1,20]]]}),false);
  assert.equal(reserveGeometryMatches(geometry,origin,[{id:'row',source:'x>2'}]),false);
  assert.equal(reserveGeometryMatches(geometry,{...origin,height:477},input.rows),false);
});

test('reserve for the exported P11 lesson reads saved random values and the exact analysis memo', async () => {
  const file=validateStructure(JSON.parse(readFileSync(new URL('../fixtures/persistence/p11-portable-lesson.nnlab.json',import.meta.url),'utf8')));
  const {document}=file, rows=calculatorRows(document.items);
  const bindings=document.items.flatMap(item=>item.kind==='math'&&item.binding?[{rowId:item.id,binding:item.binding}]:[]);
  const physical={...document.viewport,width:651,height:477};
  const input={rows,network:{model:document.network!,bindings}};
  const analysis=await evaluateAnalysis({...input,viewport:physical,network:{...input.network,model:document.network!}});
  assert.equal(analysis.diagnostic,undefined);
  const exact=await createSnapshotEvaluator()({...input,analysis:analysis.entries,plot:{automatic:true,curves:[],viewport:physical}},()=>false);
  assert.ok(exact?.result.ok&&exact.geometry);
  const value=exact.result.value.rows.find(row=>row.id==='c2-random')?.result;
  const saved=rows.find(row=>row.id==='c2-random')?.randomSamples?.[0].values;
  assert.equal(saved?.length,4);
  assert.ok(value?.ok && value.value.kind==='list');
  assert.deepEqual(value.value.values,saved);
  assert.equal(exact.result.value.randomProposal,undefined);
  const histogram=exact.geometry.curves.find(row=>row.id==='c2-histogram')?.result;
  assert.ok(histogram?.ok&&'statistic' in histogram.value&&histogram.value.statistic==='histogram');

  const request={ type:'reserve',requestId:'reserve/1',snapshot:{...input,analysis:analysis.entries,
    plot:{curves:exact.geometry.curves.map(({id,source})=>({id,source})),viewport:physical}} };
  assert.ok(isReserveRequest(request));
  const geometry=await evaluateReserve(request.snapshot);
  const result=geometry?.curves;
  assert.deepEqual(result?.map(row=>row.id).sort(),[bindings[0].rowId,'c2-line'].sort());
  const line=result?.find(row=>row.id==='c2-line')?.result;
  assert.ok(line?.ok&&'segments' in line.value);
  const mean=(saved as readonly number[]).reduce((a,b)=>a+b)/4;
  assert.ok(line.value.segments.flat().every(([x,y])=>Math.abs(y-(x+mean))<1e-12));
  const linked=result?.find(row=>row.id===bindings[0].rowId)?.result;
  assert.ok(linked?.ok&&'segments' in linked.value);
  // The lesson's linked output is a difference of two sigmoids, not monotone.
  const vertices=linked.value.segments.flat(),sigmoid=(x:number)=>1/(1+Math.exp(-x));
  assert.ok(vertices.some(([,y])=>y>.9));
  assert.ok(vertices.every(([x,y])=>Math.abs(y-(sigmoid(5*x-5)-sigmoid(5*x-15)))<1e-14));
  assert.equal(isReserveRequest({...request,snapshot:{...request.snapshot,realizeRandom:'c2-random'}}),false);
  assert.equal(isReserveRequest({...request,snapshot:{...request.snapshot,analysis:undefined}}),false);
});

test('speculation caps saved values, source including presentation, and table manifest size', () => {
  const input=snapshot('A=random(257)'),
    validSamples={site:'',recipe:'["random",257]',scalar:false,values:Array<number>(257).fill(.5)};
  const check=(rows:ReserveSnapshot['rows'])=>isReserveRequest({type:'reserve',requestId:'reserve/1',snapshot:{...input,rows}});
  assert.equal(check([{...input.rows[0],randomSamples:[validSamples]}]),false);
  const wide='1'.repeat(18_000);
  assert.equal(check([{...input.rows[0],presentation:{curveOpacity:wide,pointOpacity:wide}}]),false);
  assert.equal(check([{...input.rows[0],tableColumn:{tableId:'table',rowIds:Array.from({length:65},(_,i)=>`r${i}`)}}]),false);
});

test('computed table mean uses full projection; reserve rejects oversized derived slots per column or in aggregate', async () => {
  const tableSource=(count:number,symbols=['x_1','y_1'])=>{
    const base=createTable(symbols,2);
    return copyTable({...base,columns:base.columns.map(c=>({...c,formula:count===3?'[2,3,4]':`[1...${count}]`}))});
  };
  const line=createMathItem('y=mean(y_1)','mean-line');
  const rows=calculatorRows([tableSource(3),line]);
  const analysis=await evaluateAnalysis({rows,viewport});
  assert.equal(analysis.diagnostic,undefined);
  const input={rows,analysis:analysis.entries,plot:{curves:[{id:line.id,source:line.source}],viewport}};
  assert.ok(isReserveRequest({type:'reserve',requestId:'reserve/1',snapshot:input}));
  const curve=await sample(input);
  assert.deepEqual(curve.segments[0][0],[-20,3]);
  assert.deepEqual(curve.segments[0].at(-1),[20,3]);

  for(const [count,symbols] of [[65,['x_1','y_1']],[45,['x_1','y_1','z_1']]] as const){
    const authored=createMathItem('y=1','independent');
    const rows=calculatorRows([tableSource(count,[...symbols]),authored]);
    const plot={viewport,curves:[{id:authored.id,source:authored.source}]};
    assert.ok(isReserveRequest({type:'reserve',requestId:'reserve/1',snapshot:{rows,plot}}));
    // Authored manifests have only two rows; independent exact evaluation
    // reveals the larger value and continues to sample the ordinary line.
    const exact=await createSnapshotEvaluator()({rows,plot},()=>false);
    assert.ok(exact?.result.ok&&exact.geometry?.curves[0].result.ok);
    assert.equal(canReserveEvaluatedDocument(exact.result.value),false);
    assert.equal(await evaluateReserve({rows,plot}),undefined);
  }
});

test('speculative shuffle reads the exact saved owner/site/keys and never realizes a mismatch', async () => {
  const rows=[{id:'list',source:'L=[2,3,4]'},{id:'shuffled',source:'S=shuffle(L)'},{id:'line',source:'y=S[1]'}];
  const input=createCalculatorRuntime().evaluate(rows);
  assert.ok(input.ok);
  const list=input.value.rows.find(row=>row.id==='list')?.result;
  assert.ok(list?.ok&&list.value.kind==='list');
  const keys=[...list.value.keys].reverse();
  const plot={viewport,curves:[rows[2]]};
  const saved=rows.map(row=>row.id==='shuffled'?{...row,shuffleOrders:[{site:'',order:keys}]}:row);
  const request=(rows:ReserveSnapshot['rows'])=>({type:'reserve',requestId:'reserve/1',snapshot:{rows,plot}});
  assert.ok(isReserveRequest(request(saved)));
  assert.deepEqual((await sample({rows:saved,plot})).segments[0][0],[-20,4]);
  const mismatches=[
    rows.map(row=>row.id==='list'?{...row,shuffleOrders:[{site:'',order:keys}]}:row), // wrong owner
    saved.map(row=>row.id==='shuffled'?{...row,shuffleOrders:[{site:'/1',order:keys}]}:row),
    saved.map(row=>row.id==='shuffled'?{...row,shuffleOrders:[{site:'',order:[keys[0],keys[1],'other-key']}]}:row),
  ];
  for(const wrong of mismatches){
    assert.ok(isReserveRequest(request(wrong)));
    const exact=await createSnapshotEvaluator()({rows:wrong},()=>false);
    assert.ok(exact?.result.ok);
    const shuffled=exact.result.value.rows.find(row=>row.id==='shuffled')!.result;
    assert.ok(!shuffled.ok&&shuffled.diagnostic.reason==='unrealized-shuffle');
    assert.equal(exact.result.value.shuffleProposal,undefined);
    assert.equal(await evaluateReserve({rows:wrong,plot}),undefined);
  }
  const oversized=rows.map(row=>row.id==='shuffled'?{...row,shuffleOrders:[{site:'',order:Array.from({length:257},(_,i)=>`k${i}`)}]}:row);
  assert.equal(isReserveRequest(request(oversized)),false);
  assert.equal(isReserveRequest({...request(saved),snapshot:{...request(saved).snapshot,realizeShuffle:'shuffled'}}),false);
});

test('reserve consumes a complete pasted table and exact memo without moving table points onto the speculative lane', async () => {
  const parsed=parseTablePaste('-1\t2\n0\t3\n2\t4');
  assert.ok(parsed);
  const table=pasteTable(createTable(['x_1','y_1'],3),parsed,0,0);
  const line=createMathItem('y=mean(y_1)','mean-line'), rows=calculatorRows([table,line]);
  const analysis=await evaluateAnalysis({rows,viewport});
  assert.equal(analysis.diagnostic,undefined);
  const exact=await createSnapshotEvaluator()({rows,analysis:analysis.entries,plot:{curves:[],automatic:true,viewport}},()=>false);
  assert.ok(exact?.result.ok&&exact.geometry);
  const scatter=exact.geometry.curves.find(row=>row.id===table.columns[1].plotId)?.result;
  assert.ok(scatter?.ok&&'segments' in scatter.value);
  assert.deepEqual(scatter.value.segments,[[[-1,2]],[[0,3]],[[2,4]]]);
  assert.equal(exact.result.value.randomProposal,undefined);
  assert.equal(exact.result.value.shuffleProposal,undefined);
  const input={rows,analysis:analysis.entries,plot:{curves:[{id:line.id,source:line.source}],viewport}};
  const request=(snapshot:unknown)=>({type:'reserve',requestId:'reserve/1',snapshot});
  assert.ok(isReserveRequest(request(input)));
  const result=await evaluateReserve(input);
  assert.deepEqual(result?.curves.map(row=>row.id),[line.id]);
  const curve=result?.curves[0].result;
  assert.ok(curve?.ok&&'segments' in curve.value);
  assert.deepEqual(curve.value.segments[0][0],[-20,3]);
  assert.deepEqual(curve.value.segments[0].at(-1),[20,3]);
  const cell=rows.find(row=>row.tableCell)!;
  const malformedRows=[
    rows.filter(row=>row!==cell), // dangling cell reference
    rows.map(row=>row===cell?{...cell,tableCell:{...cell.tableCell!,rowId:'wrong'}}:row),
    [...rows,cell], // duplicate wire identity
  ];
  for(const bad of malformedRows)assert.equal(isReserveRequest(request({...input,rows:bad})),false);
  assert.equal(isReserveRequest(request({...input,realizeRandom:line.id})),false);
  assert.equal(isReserveRequest(request({...input,analysis:undefined})),false);
});

test('spatial density stays within the existing budget on a wide vertical path and on a circle exposed by pan', async () => {
  const input=snapshot('x=1'), wide={...viewport,width:1100};
  const origin=spatialReserveViewport(reserveViewport(wide)!);
  assert.equal(origin.width,3072);
  assert.ok(reserveCovers(origin,{...wide,yMin:-15,yMax:5}));
  assert.ok(!reserveCovers(origin,{...wide,xMin:-10/Math.sqrt(2),xMax:10/Math.sqrt(2)}));
  const vertical=await sample({...input,plot:{...input.plot,viewport:wide}});
  assert.ok(vertical.segments.flat().some(([x,y])=>x===1&&y===-20));
  const circle=await sample(snapshot('(x+9)^2+y^2=9'));
  assert.equal(circle.status,'sampled');
  assert.ok(circle.segments.flat().some(([x,y])=>Math.abs(x+12)<.01&&y===0));
});

test('reserve does not present an explicit depth gap larger than one target pixel as coverage', () => {
  const origin={key:'test',source:'y=1/x',requestId:'reserve/1',sessionId:'test',viewport:reserveViewport(viewport)!};
  const preview={origin,kind:'curve' as const,partial:true,segments:[],diagnostics:[],
    gaps:[{xMin:-1,xMax:1,reason:'depth' as const}]};
  assert.equal(reserveFitsPreview(preview,viewport),false);
  assert.equal(reserveFitsPreview(preview,{...viewport,xMin:-15,xMax:-1}),true);
});

test('reserve subset merge keeps old coverage but cannot retain over the combined byte or vertex caps', () => {
  const origin={key:'test',source:'y=1',requestId:'reserve/1',sessionId:'test',viewport:reserveViewport(viewport)!};
  const preview={origin,kind:'curve' as const,partial:false,segments:[],diagnostics:[],gaps:[]};
  for (const bytes of [true,false]) {
    const info='f'.repeat(reserveMaxGeometryBytes/3);
    const shape=bytes?{...preview,diagnostics:[{code:'domain-error' as const,message:info}]}:preview;
    const count=bytes?2:reserveLimits.maxVertices/2+1;
    const a=reserveEntry('A',shape,count), b=reserveEntry('B',shape,count);
    const old=new Map([['A',a]]), fresh=new Map([['B',b]]);
    assert.deepEqual([...mergeReserveRows(old,fresh,viewport)],[['A',a]]);
    // When A is no longer usable at the target, covering B has priority.
    const shifted={...preview,origin:{...origin,viewport:{...origin.viewport,xMin:-40,xMax:0}}};
    assert.deepEqual([...mergeReserveRows(new Map([['A',{...a,preview:shifted}]]),fresh,viewport)],[['B',b]]);
  }
});

test('canonical reserve at 1902×515 gives the analytical endpoints and does not exempt ordinary spatial density', async () => {
  const wide={...viewport,width:1902,height:515},input=snapshot('x=1');
  const geometry=await evaluateReserve({...input,plot:{...input.plot,viewport:wide}});
  assert.ok(geometry);
  assert.deepEqual(geometry.axisLines,[{id:'row',axis:'x',value:1}]);
  const result=geometry.curves[0].result;
  assert.ok(result.ok&&'segments' in result.value);
  assert.deepEqual(result.value.segments,[[[1,-20],[1,20]]]);
  assert.equal(result.value.stats.vertices,2);
  const origin={key:'test',source:'x=1',requestId:'reserve/1',sessionId:'test',viewport:spatialReserveViewport(geometry.viewport)};
  const base={...result.value,origin,kind:'curve' as const,partial:false};
  assert.equal(reserveFitsPreview(base,wide),false);
  const certified={...base,origin:{...origin,certifiedAxisLine:{axis:'x' as const,value:1}}};
  assert.ok(reserveFitsPreview(certified,{...wide,yMin:-15,yMax:5}));
  for(const s of [Math.sqrt(2),1/Math.sqrt(2)])
    assert.ok(reserveFitsPreview(certified,{...wide,xMin:-10*s,xMax:10*s,yMin:-10*s,yMax:10*s}));
  assert.equal(reserveFitsPreview(certified,{...wide,yMin:-21,yMax:-1}),false);

  const matches=(candidate:unknown)=>reserveGeometryMatches(candidate,geometry.viewport,input.plot.curves);
  const marker=geometry.axisLines![0], axisLines=[marker];
  for(const bad of [[{...marker,id:'foreign'}],[{...marker,axis:'y'}],[{...marker,value:NaN}],[{...marker,value:2}],[marker,marker],[]])
    assert.equal(matches({...geometry,axisLines:bad}),false);
  const replace=(change:object)=>({...geometry,axisLines,curves:[{...geometry.curves[0],result:{ok:true,value:{...result.value,...change}}}]});
  assert.equal(matches(replace({segments:[[[1,-19],[1,20]]]})),false);
  assert.equal(matches(replace({gaps:[{xMin:-20,xMax:20,reason:'domain'}]})),false);
  const noncanonical={...geometry,curves:[{...geometry.curves[0],source:'x^2=1'}]};
  assert.equal(reserveGeometryMatches(noncanonical,geometry.viewport,[{id:'row',source:'x^2=1'}]),false);
});

test('axis certificate is only for a prepared canonical literal on a finite linear rectangle', () => {
  const runtime=createCalculatorRuntime('radians',{width:1902,height:515});
  const proof=(source:string)=>{
    const row={id:'axis',source},p=runtime.preparePlot(row,[row]);
    return p.ok&&(p.value.kind==='implicit-curve'||p.value.kind==='inequality')?proveReserveAxisLine(p.value):undefined;
  };
  assert.deepEqual(proof('x=-1.25'),{axis:'x',value:-1.25});
  for(const source of ['x^2=1','x=x','x=1/(y-1)','x=1+0','x=width/1000','x>1','x=1\\left\\{y>0\\right\\}'])
    assert.equal(proof(source),undefined,source);
  const line={axis:'x' as const,value:1};
  assert.deepEqual(axisLineSegments(line,{...viewport,xMin:1,xMax:2}),[[[1,-10],[1,10]]]);
  assert.deepEqual(axisLineSegments(line,{...viewport,xMin:2,xMax:3}),[]);
  assert.deepEqual(axisLineSegments({axis:'y',value:1},{...viewport,xMin:-1e150,xMax:1e150}),[[[-1e150,1],[1e150,1]]]);
  assert.equal(axisLineSegments({axis:'x',value:Number.MAX_VALUE},{...viewport,xMin:-Number.MAX_VALUE,xMax:-1e308}),undefined);
  assert.equal(axisLineSegments(line,{...viewport,coordinates:{...defaultCoordinates,grid:'polar'}}),undefined);
  assert.equal(axisLineSegments(line,{...viewport,xMin:0.1,coordinates:{...defaultCoordinates,x:{...defaultCoordinates.x,scale:'log'}}}),undefined);
});

test('live reserve projects accepted exact root into the original sum memo without running a recipe', async () => {
  const featureBinding=copyFeatureBinding({kind:'root',symbol:'P_1',sources:['roots'],interval:[-3,3],ordinal:1,expectedCount:2});
  const point={...createMathItem(featureSource(featureBinding),'live'),featureBinding};
  const line=createMathItem('y=s*x','line'), physical={...viewport,yMin:-50,yMax:50};
  const rows=calculatorRows([createMathItem('a=sum_{j=1}^2 j','prerequisite'),createMathItem('y=x^2-(a-2)','roots'),
    point,createMathItem('s=sum_{n=1}^4 distance(P_1,(0,0))','sum'),line]);
  const before=JSON.stringify(rows);
  const analysis=await evaluateAnalysis({rows,viewport:physical});
  assert.equal(analysis.diagnostic,undefined);
  assert.ok(!analysis.entries.some(entry=>entry.outcome.ok&&entry.outcome.value===0));
  const exact=await createSnapshotEvaluator()({rows,analysis:analysis.entries,plot:{curves:[],viewport:physical,automatic:true}},()=>false);
  assert.ok(exact?.result.ok&&exact.geometry);
  const row=exact.result.value.rows.find(row=>row.id==='live')!;
  assert.ok(row.result.ok&&row.result.value.kind==='point');
  const coordinates=row.result.value.coordinates;
  assert.ok(Math.abs(coordinates[0]-1)<1e-10&&coordinates[1]===0);
  const projection=projectReserveFeatures(rows,exact.result.value,exact.geometry);
  assert.ok(projection&&projection.signature);
  assert.deepEqual(projection.rows.find(row=>row.id==='live'),{id:'live',source:featurePointSource('P_1',coordinates)});
  const plot={curves:[{id:line.id,source:line.source}],viewport:physical};
  assert.equal(await evaluateReserve({rows,plot,analysis:analysis.entries}),undefined);
  const input={rows:projection.rows,plot,analysis:analysis.entries};
  assert.ok(isReserveRequest({type:'reserve',requestId:'reserve/1',snapshot:input}));
  const curve=await sample(input);
  const vertices=curve.segments.flat();
  assert.ok(vertices.some(([x])=>x<=-13));
  assert.ok(vertices.every(([x,y])=>Math.abs(y-4*x)<1e-9));
  assert.equal(JSON.stringify(rows),before);

  for(const mismatch of [
    {...row,source:'P_1=(1,0)'},
    {...row,featureBinding:copyFeatureBinding({...featureBinding,ordinal:0})},
    {...row,dependencies:[]},
    {...row,result:{ok:true as const,value:{kind:'scalar' as const,value:1}}},
    {...row,result:{ok:true as const,value:{kind:'point' as const,coordinates:[2,0] as const}}},
    {...row,result:{ok:false as const,diagnostic:{code:'domain-error' as const,message:'missing feature'}}},
  ])assert.equal(projectReserveFeatures(rows,{...exact.result.value,rows:exact.result.value.rows.map(r=>r.id==='live'?mismatch:r)},exact.geometry),undefined);
});
