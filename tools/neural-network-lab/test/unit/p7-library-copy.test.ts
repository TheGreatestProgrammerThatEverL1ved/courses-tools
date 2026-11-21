import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { copyTable, createTable, tableEntityIds } from '../../src/calculator/tables/model.ts';
import { calculatorRows } from '../../src/calculator/tables/projection.ts';
import { copyFeatureBinding,featureSource } from '../../src/math/analysis/feature-binding.ts';
import type { FeatureBinding } from '../../src/math/analysis/feature-binding.ts';
import { bindingExists, bindingSource } from '../../src/network/bindings.ts';
import type { NetworkBinding } from '../../src/network/bindings.ts';
import { createNetwork } from '../../src/network/model.ts';
import { copyPreparedWork } from '../../src/persistence/copy-work.ts';
import type { PreparedWork } from '../../src/persistence/schema.ts';
import { exportPortable, readPortable } from '../../src/persistence/serialize.ts';
import { sha256 } from '../../src/resources/bytes.ts';
import { copyDocument, createEmptyDocument, createNumericEntity } from '../../src/state/document.ts';
import { createMathItem, requireMathItem } from '../../src/state/items.ts';
import { defaultWorkspaceLayout } from '../../src/state/workspace.ts';
import { createSnapshotEvaluator } from '../../src/workers/evaluate.ts';
import { shuffleOrdersLength } from '../../src/math/shuffle-orders.ts';

const sample = {site: '', recipe: '["random",2]', scalar: false, values: [.875, .25]};
const dormant = 'retired-list';
const removedOutput = 'retired-neuron';
const namespace = (id: string, site: string) => JSON.stringify([id, site]);
const generated = (...parts: string[]) => 'G' + parts.map(part => part.length + ':' + part).join('');
const linked = (id: string, binding: NetworkBinding) => ({...createMathItem(bindingSource(binding), id), binding});
const decode = async () => ({width: 2, height: 2, close() {}});
const exportFile = (work: PreparedWork) => exportPortable(work, () => false, decode);
const read = (file: Blob) => readPortable(file, () => false, decode);

test('P7 short-ID copy respects the unchanged shuffle budget and keeps all 2300 actual results',async()=>{
  const count=2300,values=Array.from({length:count},(_,i)=>(i+1)/(count+1)),expected=[...values].reverse();
  const order=values.map((_,i)=>JSON.stringify(['r','',count-1-i]));
  const items=[
    {...createMathItem('R=random(2300)','r'),randomSamples:[{site:'',recipe:'["random",2300]',scalar:false,values}]},
    {...createMathItem('S=shuffle(R)','s'),shuffleOrders:[{site:'',order}]},
  ];
  assert.ok(order.reduce((units,key)=>units+key.length+35,0)>100_000,'UUID expansion is the independent counterexample');
  const source:PreparedWork={work:{documentId:'length-fixture',title:'Короткий ID'},resources:[],workspace:defaultWorkspaceLayout,
    selection:{selectedEntityId:null,selectedNetworkId:null,selectedItemId:'s',numericDraft:null},
    document:copyDocument({...createEmptyDocument(),items})};
  const exported=await exportFile(source);
  const copy=await read(await exportFile(copyPreparedWork(await read(exported),'Копія')));
  const [r,s]=copy.document.items;
  assert.ok(r.kind==='math'&&s.kind==='math');
  assert.notEqual(r.id,'r');assert.equal(r.id.length,1);
  assert.equal(shuffleOrdersLength(s.shuffleOrders),shuffleOrdersLength(items[1].shuffleOrders));
  const result=(await createSnapshotEvaluator()({rows:calculatorRows(copy.document.items)},()=>false))!.result;
  assert.ok(result.ok);
  const value=result.value.rows.find(row=>row.id===s.id)?.result;
  assert.ok(value?.ok&&value.value.kind==='list',JSON.stringify(value));
  assert.deepEqual(value.value.values,expected);
});

test('P7 copied live generated family retains its finite branch and dependent curve',async()=>{
  const g=createMathItem('(a*u,u^2-1) for a=[1,2],-2<=u<=2','g');
  const viewport={xMin:-4,xMax:4,yMin:-4,yMax:5,width:500,height:460};
  const evaluate=createSnapshotEvaluator(),stop=()=>false;
  const probe=(await evaluate({rows:calculatorRows([g]),inspection:{sourceId:'g',mode:'roots',parameter:true,viewport}},stop))?.inspection;
  assert.ok(probe?.ok&&probe.value.status==='complete');
  const chosen=probe.value.points.find(p=>Math.abs(p.coordinates[0]+2)<1e-8)!;
  assert.ok(chosen?.branches?.[0]);
  const binding=copyFeatureBinding({kind:'trace',x:-1,parameter:true,symbol:'P_1',sources:['g'],branches:chosen.branches});
  const items=[g,{...createMathItem(featureSource(binding),'l'),featureBinding:binding},createMathItem('y=x+distance(P_1,(0,0))','d')];
  const source:PreparedWork={work:{documentId:'keyed-fixture',title:'Родина'},resources:[],workspace:defaultWorkspaceLayout,
    selection:{selectedEntityId:null,selectedNetworkId:null,selectedItemId:'l',numericDraft:null},
    document:copyDocument({...createEmptyDocument(),items})};
  const clone=await read(await exportFile(copyPreparedWork(await read(await exportFile(source)),'Нова родина')));
  const [newG,live,dependent]=clone.document.items;
  assert.ok(live.kind==='math'&&live.featureBinding&&live.featureBinding.branches?.[0]!==chosen.branches[0]);
  assert.deepEqual(live.featureBinding.sources,[newG.id]);
  const out=await evaluate({rows:calculatorRows(clone.document.items),plot:{automatic:true,curves:[],viewport}},stop);
  const p=out?.geometry?.curves.find(row=>row.id===live.id)?.result;
  assert.ok(p?.ok&&'kind' in p.value&&p.value.kind==='point',JSON.stringify(p));
  assert.deepEqual(p.value.coordinates,[-2,0]);
  const line=out?.geometry?.curves.find(row=>row.id===dependent.id)?.result;
  assert.ok(line?.ok&&'segments' in line.value&&line.value.segments.flat().length>5,JSON.stringify(line));
  for(const [x,y] of line.value.segments.flat())assert.ok(Math.abs(y-x-2)<1e-8,`${x}, ${y}`);
});

async function fixture(): Promise<PreparedWork> {
  const n = createNetwork(2, [2], 2);
  const [first, second] = n.layers.at(-1)!.neurons;
  const entity = createNumericEntity({kind: 'parameter', label: 'a', value: 7});
  const raw = createTable(['X_1', 'Y_1'], 1, 'folder');
  const sampleRowId = raw.columns[1].cells[0].id;
  const table = copyTable({...raw, columns: [raw.columns[0], {...raw.columns[1], formula: 'random(2)'}],
    randomSamples: [{rowId: raw.columns[1].id, samples: [sample]}],
    shuffleOrders: [{rowId: sampleRowId, orders: [{site: '', order: [
      'J1:R2:I:' + JSON.stringify([raw.id, raw.rowIds[0]]), JSON.stringify([raw.id, 'virtual', 3]),
    ]}]}],
  });
  const f: FeatureBinding = {kind: 'intersection', symbol: 'P', sources: [table.columns[1].plotId, dormant],
    interval: [-1, 1], expectedCount: 1, ordinal: 0, branches: [
      generated(namespace('generator', '/1'), 'R2:' + namespace(dormant, '/3') + '#5', JSON.stringify([table.id, table.rowIds[0]])),
      null,
    ]};
  const bytes = await readFile(new URL('../fixtures/persistence/owned-pixels.png', import.meta.url));
  return {
    work: {documentId: 'source-document', title: 'Оригінал'},
    workspace: defaultWorkspaceLayout,
    document: copyDocument({...createEmptyDocument(), network: n, entities: [entity], items: [
      {kind: 'folder', id: 'folder', parentId: null, text: dormant, collapsed: true},
      {kind: 'note', id: 'note', parentId: 'folder', text: n.id},
      table,
      linked('live', {networkId: n.id, quantity: 'a', neuronId: first.id}),
      linked('slice', {networkId: n.id, quantity: 'a', neuronId: second.id, parameterId: second.bias.id}),
      linked('lost-neuron', {networkId: n.id, quantity: 'z', neuronId: removedOutput}),
      linked('lost-network', {networkId: 'retired-network', quantity: 'a', neuronId: removedOutput, parameterId: 'retired-bias'}),
      linked('loss', {networkId: n.id, quantity: 'loss', parameterId: second.weights[0].id,
        targets: [{neuronId: first.id, value: 3}, {neuronId: removedOutput, value: 4}]}),
      {...createMathItem(featureSource(f), 'feature'), featureBinding: f},
      {...createMathItem('A=random(2)', 'sample', 'folder'), randomSamples: [sample]},
      {...createMathItem('S=shuffle(A)', 'shuffle'), shuffleOrders: [
        {site: '', order: [JSON.stringify(['sample', '', 1]), JSON.stringify(['sample', '', 0])]},
      ]},
    ]}),
    selection: {selectedEntityId: entity.id, selectedItemId: table.id, selectedNetworkId: second.weights[0].id,
      numericDraft: {entityId: entity.id, text: '1e-'}},
    resources: [{id: 'owned-png', mediaType: 'image/png', sha256: await sha256(bytes), byteLength: bytes.length,
      width: 2, height: 2, blob: new Blob([bytes], {type: 'image/png'})}],
  };
}

test('P7 copy exports an independent graph, including table projections, nested/dormant keys, missing bindings and samples', async () => {
  const sourceFile = await exportFile(await fixture());
  const source = await read(sourceFile);
  const beforeCopy = await (await exportFile(source)).text();
  const clone = copyPreparedWork(source, 'Незалежна робота');
  const copiedFile = await exportFile(clone);
  const copied = await read(copiedFile);
  const n = copied.document.network!;
  const byOld = Object.fromEntries(source.document.items.map((item, i) => [item.id, copied.document.items[i]]));
  const row = (old: string) => requireMathItem(copied.document, byOld[old].id);
  const table = copied.document.items.find(item => item.kind === 'table')!;
  const oldTable = source.document.items.find(item => item.kind === 'table')!;
  const oldOutput = source.document.network!.layers.at(-1)!.neurons;
  const [first, second] = n.layers.at(-1)!.neurons;
  assert.equal(copied.work.title, 'Незалежна робота');
  assert.notEqual(copied.work.documentId, source.work.documentId);
  const all = (work: PreparedWork) => {
    const network = work.document.network!;
    return [work.work.documentId, ...work.resources.map(a => a.id), ...work.document.entities.map(e => e.id),
      ...work.document.items.flatMap(i => i.kind === 'table' ? tableEntityIds(i) : [i.id]), network.id, ...network.inputs.map(i => i.id),
      ...network.layers.flatMap(l => [l.id, ...l.neurons.flatMap(v => [v.id, v.bias.id, ...v.weights.map(w => w.id)])])];
  };
  assert.equal(new Set(all(copied)).size, all(copied).length);
  assert.equal(all(copied).length, all(source).length);
  const oldIds = new Set(all(source));
  assert.ok(all(copied).every(id => !oldIds.has(id)));
  assert.equal(n.sweepInputId, n.inputs[0].id);
  assert.deepEqual(n.layers[0].neurons[0].weights.map(w => w.from), n.inputs.map(i => i.id));
  assert.deepEqual(second.weights.map(w => w.from), n.layers[0].neurons.map(v => v.id));
  assert.deepEqual(second.weights.map(w => w.value), oldOutput[1].weights.map(w => w.value));
  assert.equal(table.parentId, byOld.folder.id);
  assert.equal(byOld.note.parentId, byOld.folder.id);
  assert.equal(byOld.note.kind === 'note' && byOld.note.text, source.document.network!.id, 'literal note is not an internal ref');
  assert.equal(row('sample').parentId, byOld.folder.id);
  assert.deepEqual(table.randomSamples, [{rowId: table.columns[1].id, samples: [sample]}]);
  assert.notEqual(clone.document.items.find(i => i.kind === 'table')?.randomSamples?.[0].samples[0].values,
    oldTable.randomSamples?.[0].samples[0].values);
  assert.deepEqual(table.shuffleOrders, [{rowId: table.columns[1].cells[0].id, orders: [{site: '', order: [
    'J1:R2:I:' + JSON.stringify([table.id, table.rowIds[0]]), JSON.stringify([table.id, 'virtual', 3]),
  ]}]}]);
  assert.deepEqual(row('sample').randomSamples, [sample]);
  assert.deepEqual(row('shuffle').shuffleOrders, [{site: '', order: [1, 0].map(i => JSON.stringify([row('sample').id, '', i]))}]);
  const feature = row('feature').featureBinding!;
  const newDormant = feature.sources[1];
  assert.deepEqual(feature.sources, [table.columns[1].plotId, newDormant]);
  assert.notEqual(newDormant, dormant);
  assert.ok(!all(copied).includes(newDormant), 'missing feature source stays missing');
  const key = feature.branches![0]!;
  const [, len] = /^G(\d+):/.exec(key)!;
  const start = len.length + 2;
  const [newOwner, site] = JSON.parse(key.slice(start, start + Number(len)));
  assert.notEqual(newOwner, 'generator');
  assert.equal(site, '/1');
  assert.deepEqual(feature.branches, [generated(namespace(newOwner, '/1'), 'R2:' + namespace(newDormant, '/3') + '#5',
    JSON.stringify([table.id, table.rowIds[0]])), null]);
  assert.deepEqual(row('live').binding, {networkId: n.id, quantity: 'a', neuronId: first.id});
  assert.deepEqual(row('slice').binding, {networkId: n.id, quantity: 'a', neuronId: second.id, parameterId: second.bias.id});
  const missing = row('lost-neuron').binding!;
  const missingNetwork = row('lost-network').binding!;
  assert.equal(missing.networkId, n.id);
  assert.notEqual(missing.neuronId, removedOutput);
  assert.equal(missingNetwork.neuronId, missing.neuronId);
  assert.notEqual(missingNetwork.networkId, 'retired-network');
  assert.notEqual(missingNetwork.parameterId, 'retired-bias');
  assert.deepEqual(row('loss').binding, {networkId: n.id, quantity: 'loss', parameterId: second.weights[0].id,
    targets: [{neuronId: first.id, value: 3}, {neuronId: missing.neuronId, value: 4}]});
  for (const name of ['live', 'slice', 'lost-neuron', 'lost-network', 'loss']) {
    assert.equal(row(name).source, bindingSource(row(name).binding!));
    assert.equal(bindingExists(n, row(name).binding!), name === 'live' || name === 'slice');
  }
  assert.deepEqual(copied.selection, {selectedEntityId: copied.document.entities[0].id, selectedItemId: table.id,
    selectedNetworkId: second.weights[0].id, numericDraft: {entityId: copied.document.entities[0].id, text: '1e-'}});
  assert.equal(copied.resources[0].sha256, source.resources[0].sha256);
  assert.deepEqual(await copied.resources[0].blob.arrayBuffer(), await source.resources[0].blob.arrayBuffer());

  const evaluated = await createSnapshotEvaluator()({rows: calculatorRows([row('sample'), row('shuffle')])}, () => false);
  const values = evaluated?.result.ok && evaluated.result.value.rows.find(r => r.id === row('shuffle').id)?.result;
  assert.ok(values && values.ok && values.value.kind === 'list');
  assert.deepEqual(values.value.values, [.25, .875], 'stored random values and shuffle order stay live without a new draw');
  assert.equal(await (await exportFile(source)).text(), beforeCopy, 'copy does not mutate the prepared source');
});

test('P7 structural extension maps image leases, animation targets, action assignments and ticker IDs', async () => {
  const source = await fixture();
  const document = {...source.document, images: [
    {id: 'image1', resourceId: 'owned-png', x: 1, y: 2, width: 3, height: 4, rotation: 5, opacity: .6},
    {id: 'image2', resourceId: 'owned-png', x: 2, y: 3, width: 4, height: 5, rotation: 6, opacity: .7},
  ], interaction: {
    animations: [{itemId: 'sample', mode: 'bounce' as const, stepsPerSecond: 7}],
    actions: [{id: 'action1', label: 'Наступний крок', assignments: [
      {targetId: 'sample', operation: 'set' as const, operand: {itemId: dormant}},
      {targetId: dormant, operation: 'add' as const, operand: {itemId: 'sample'}},
      {targetId: null, operation: 'multiply' as const, operand: {value: 4}},
    ]}],
    ticker: {actionId: 'action1', intervalMs: 200},
    tone: {waveform: 'sine' as const, frequency: 440, volume: .2, duration: .4},
  }};
  const clone = copyPreparedWork({...source, document}, 'Копія');
  const copied = clone.document as typeof document;
  const sampleId = copied.items[document.items.findIndex(i => i.id === 'sample')].id;
  const missingId = requireMathItem(copied, copied.items[document.items.findIndex(i => i.id === 'feature')].id).featureBinding?.sources[1];
  const actionId = copied.interaction.actions[0].id;
  assert.notEqual(actionId, 'action1');
  assert.equal(copied.images.length, 2);
  copied.images.forEach((image, i) => {
    assert.notEqual(image.id, document.images[i].id);
    assert.deepEqual(image, {...document.images[i], id: image.id, resourceId: clone.resources[0].id});
  });
  assert.notEqual(copied.images[0].id, copied.images[1].id);
  assert.deepEqual(copied.interaction, {
    animations: [{itemId: sampleId, mode: 'bounce', stepsPerSecond: 7}],
    actions: [{id: actionId, label: 'Наступний крок', assignments: [
      {targetId: sampleId, operation: 'set', operand: {itemId: missingId}},
      {targetId: missingId, operation: 'add', operand: {itemId: sampleId}},
      {targetId: null, operation: 'multiply', operand: {value: 4}},
    ]}],
    ticker: {actionId, intervalMs: 200}, tone: document.interaction.tone,
  });
  assert.notEqual(copied.interaction.tone, document.interaction.tone);
});
