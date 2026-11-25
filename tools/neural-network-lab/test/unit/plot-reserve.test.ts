import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createNetwork } from '../../src/network/model.ts';
import { bindingSource } from '../../src/network/bindings.ts';
import { evaluateReserve } from '../../src/workers/reserve-evaluate.ts';
import { isReserveRequest, reserveGeometryMatches, reserveViewport } from '../../src/workers/reserve-protocol.ts';
import type { ReserveSnapshot } from '../../src/workers/reserve-protocol.ts';
import { reserveCovers } from '../../src/plot/reserve.ts';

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
