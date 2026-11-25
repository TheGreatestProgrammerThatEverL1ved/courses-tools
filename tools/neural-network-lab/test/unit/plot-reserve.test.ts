import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { calculatorRows } from '../../src/calculator/tables/projection.ts';
import { createNetwork } from '../../src/network/model.ts';
import { bindingSource } from '../../src/network/bindings.ts';
import { validateStructure } from '../../src/persistence/validate.ts';
import { evaluateAnalysis } from '../../src/workers/analysis-evaluate.ts';
import { createSnapshotEvaluator } from '../../src/workers/evaluate.ts';
import { evaluateReserve } from '../../src/workers/reserve-evaluate.ts';
import { isReserveRequest, reserveGeometryMatches, reserveViewport, spatialReserveViewport } from '../../src/workers/reserve-protocol.ts';
import type { ReserveSnapshot } from '../../src/workers/reserve-protocol.ts';
import { reserveCovers, reserveFitsPreview } from '../../src/plot/reserve.ts';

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

test('speculation caps sample values and source including presentation; actual table dependencies stay excluded', () => {
  const input=snapshot('A=random(257)'),
    validSamples={site:'',recipe:'["random",257]',scalar:false,values:Array<number>(257).fill(.5)};
  const check=(rows:ReserveSnapshot['rows'])=>isReserveRequest({type:'reserve',requestId:'reserve/1',snapshot:{...input,rows}});
  assert.equal(check([{...input.rows[0],randomSamples:[validSamples]}]),false);
  const wide='1'.repeat(18_000);
  assert.equal(check([{...input.rows[0],presentation:{curveOpacity:wide,pointOpacity:wide}}]),false);
  assert.equal(check([{...input.rows[0],tableColumn:{tableId:'table',rowIds:['r1']}}]),false);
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
