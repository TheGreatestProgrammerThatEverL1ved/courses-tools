import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { createDocumentStore,createMathItem,createTextItem } from '../../src/state/index.ts';
import { teachingNetwork } from '../../src/network/presets.ts';
import { bindingSource } from '../../src/network/bindings.ts';
import { exportPortable, readPortable, portableState } from '../../src/persistence/serialize.ts';
import { validateStructure } from '../../src/persistence/validate.ts';
import { runMigrations } from '../../src/persistence/migrate.ts';
import { createResourceLeases } from '../../src/resources/store.ts';
import { decodeResource,sha256,toBase64 } from '../../src/resources/bytes.ts';
import { createFileController } from '../../src/persistence/controller.ts';
import type { PreparedWork } from '../../src/persistence/schema.ts';
import type { PersistenceClient } from '../../src/persistence/client.ts';
const golden=JSON.parse(await readFile(new URL('../fixtures/persistence/v1-golden.nnlab.json',import.meta.url),'utf8'));
const png=new Uint8Array(await readFile(new URL('../fixtures/persistence/owned-pixels.png',import.meta.url)));
const capture=(store:ReturnType<typeof createDocumentStore>):PreparedWork=>{const s=store.getSnapshot();return {document:s.document,selection:s.session,workspace:s.workspace,work:s.work,resources:s.resources};};
const fakeDecode=async()=>({width:2,height:2,close(){}});

test('v1 independent fixture imports to editable curve and canonical settings; export excludes frames/cache/theme',async()=>{
 const prepared=await readPortable(new Blob([JSON.stringify(golden)]));assert.equal(prepared.document.items[0].kind,'math');assert.equal(prepared.document.initialization.weights.distribution,'normal');assert.equal(prepared.selection.selectedItemId,'golden-math');
 const store=createDocumentStore();store.replaceWork(prepared);store.setItemSource('golden-math','3x-4');
 const blob=await exportPortable(capture(store)),raw=JSON.parse(await blob.text());assert.equal(raw.document.items[0].source,'3x-4');assert.equal(raw.metadata.documentId,'golden-work');for(const key of ['versions','jobs','frames','theme','history','expressionSource'])assert.equal(key in raw.document,false);
 assert.deepEqual((await readPortable(blob)).document,store.getSnapshot().document);
});
test('network IDs, linked live/missing, local invalid source, styles/folders/selection/workspace round-trip without rerandomization',async()=>{
 const store=createDocumentStore(),n=teachingNetwork(),binding={networkId:n.id,neuronId:n.layers[1].neurons[0].id,quantity:'a' as const},linked={...createMathItem(bindingSource(binding)),binding},missing={...binding,neuronId:'removed-id'},folder=createTextItem('folder','Урок');
 store.dispatch({type:'batch',commands:[{type:'set-network',network:n},{type:'network-initialization',settings:{weights:{distribution:'normal',scale:2.5,offset:-3},biases:{distribution:'uniform',scale:0,offset:4}}},{type:'add-items',items:[folder,{...createMathItem('1+'),parentId:folder.id},linked,{...createMathItem(bindingSource(missing)),binding:missing}]}]});
 store.selectNetwork(n.layers[0].neurons[0].weights[0].id);store.setWorkspaceLayout({columns:[.3,.4,.3],networkRatio:.4});
 const before=capture(store),blob=await exportPortable(before),data=JSON.parse(await blob.text());assert.deepEqual(data.bindingStates.map((b:any)=>b.status),['live','missing-source']);
 const imported=await readPortable(blob);assert.deepEqual(imported.document,before.document);assert.deepEqual(imported.selection,before.selection);assert.deepEqual(imported.workspace,before.workspace);assert.equal(imported.document.network!.layers[0].neurons[0].bias.value,-5);
 const unmarked=structuredClone(data);unmarked.bindingStates.pop();assert.throws(()=>validateStructure(unmarked),/Binding/);
});
test('negative schema fixtures: unknown versions/capabilities/fields, nonfinite, duplicate IDs, damaged links/weights and slider',()=>{
 const mutations=[(f:any)=>f.schemaVersion=2,(f:any)=>f.mathSemanticsVersion=99,(f:any)=>f.requiredCapabilities.push('execute.js'),(f:any)=>f.document.theme='dark',(f:any)=>f.document.items[0].curveStyle.width=NaN,(f:any)=>f.document.items.push(f.document.items[0]),(f:any)=>f.selection.selectedItemId='gone',(f:any)=>f.document.items[0].parentId='gone',(f:any)=>f.document.items[0].slider={min:5,max:1,step:1}];
 for(const mutate of mutations){const f=structuredClone(golden);mutate(f);assert.throws(()=>validateStructure(f));}
 const store=createDocumentStore();store.dispatch({type:'set-network',network:teachingNetwork()});const data=JSON.parse(JSON.stringify(portableState(capture(store),[])));
 for(const mutate of [(f:any)=>f.document.network.layers[0].neurons[0].weights.pop(),(f:any)=>f.document.network.layers[0].neurons[0].weights.push(f.document.network.layers[0].neurons[0].weights[0]),(f:any)=>f.document.network.inputs[0].bias=3]){const f=structuredClone(data);mutate(f);assert.throws(()=>validateStructure(f));}
});
test('resources validate own PNG bytes/hash/MIME/pixels/decode, close on success/cancel, URLs retire exactly once',async()=>{
 const record={id:'owned-pixels',mediaType:'image/png' as const,byteLength:png.length,sha256:await sha256(png),encoding:'base64' as const,data:toBase64(png)};
 let closed=0;const decode=async()=>({width:2,height:2,close(){closed++;}});
 const asset=await decodeResource(record,()=>false,decode);assert.equal(closed,1);assert.equal(asset.blob.size,png.length);
 await assert.rejects(()=>decodeResource({...record,sha256:'0'.repeat(64)},()=>false,decode),/SHA-256/);
 await assert.rejects(()=>decodeResource({...record,mediaType:'text/html' as any},()=>false,decode));
 await assert.rejects(()=>decodeResource(record,()=>false,async()=>{throw Error('decode-failure');}),/decode-failure/);
 let cancel=false;await assert.rejects(()=>decodeResource(record,()=>cancel,async()=>{cancel=true;return {width:2,height:2,close(){closed++;}};}),{name:'AbortError'});assert.equal(closed,2);
 const malformed=new Uint8Array(png);new DataView(malformed.buffer).setUint32(16,100000000);await assert.rejects(async()=>decodeResource({...record,data:toBase64(malformed),sha256:await sha256(malformed)},()=>false,decode),/pixel/);
 const urls:string[]=[],revoked:string[]=[];const leases=createResourceLeases({createObjectURL:()=>{const url='blob:'+urls.length;urls.push(url);return url;},revokeObjectURL:url=>revoked.push(url)});
 leases.acquire(asset,{close(){closed++;}});assert.equal(leases.acquire(asset),urls[0]);leases.retain([]);leases.dispose();assert.deepEqual(revoked,urls);assert.equal(closed,3);
 const prepared=await readPortable(new Blob([JSON.stringify(golden)]));const blob=await exportPortable({...prepared,resources:[asset]},()=>false,fakeDecode);const imported=await readPortable(blob,()=>false,fakeDecode);assert.deepEqual(new Uint8Array(await imported.resources[0].blob.arrayBuffer()),png);
 const raw=JSON.parse(await blob.text());raw.resources=[];await assert.rejects(()=>readPortable(new Blob([JSON.stringify(raw)]),()=>false,fakeDecode));
});
test('synthetic sequential migrations operate on copies, reject missing/future chains, final validation is explicit',()=>{
 const synthetic={schemaVersion:1,value:2};const result=runMigrations(synthetic,3,[{from:1,to:2,apply:copy=>({...copy,schemaVersion:2,value:3})},{from:2,to:3,apply:copy=>({...copy,schemaVersion:3,value:4})}]);assert.deepEqual(synthetic,{schemaVersion:1,value:2});assert.deepEqual(result,{schemaVersion:3,value:4});assert.throws(()=>runMigrations(synthetic,3,[]));assert.throws(()=>runMigrations({schemaVersion:9},1,[]));
});
function deferred<T>(){let resolve!:(v:T)=>void;let reject!:(e:Error)=>void;const promise=new Promise<T>((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};}
test('import controller isolates validation/cancel/out-of-order and export never grants replacement consent; atomic snapshot/epoch/gesture reset',async()=>{
 const store=createDocumentStore(),prepared=await readPortable(new Blob([JSON.stringify(golden)])),requests:ReturnType<typeof deferred<PreparedWork>>[]=[],downloads:Blob[]=[];
 const client:PersistenceClient={prepare(){const next=deferred<PreparedWork>();requests.push(next);return next.promise;},export:work=>exportPortable(work),cancel(){},dispose(){}};
 const controller=createFileController(store,client,file=>{downloads.push(file);});
 const before=store.getSnapshot();await controller.open(undefined);assert.equal(store.getSnapshot(),before);
 const first=controller.open(new Blob(['a']));store.setItemSource('editor-expression','7');requests[0].resolve(prepared);await first;assert.equal(controller.getSnapshot().phase,'confirming');assert.equal(store.getSnapshot().document.expressionSource,'7');
 await controller.exportCurrent();assert.equal(downloads.length,1);assert.equal(controller.getSnapshot().phase,'confirming');assert.equal(store.getSnapshot().document.expressionSource,'7');controller.cancel();assert.equal(store.getSnapshot().document.expressionSource,'7');
 const second=controller.open(new Blob(['b'])),third=controller.open(new Blob(['c']));requests[1].resolve(prepared);await second;assert.equal(controller.getSnapshot().phase,'validating');requests[2].resolve(prepared);await third;
 // Current work was exported, so this clean import commits automatically.
 assert.equal(store.getSnapshot().document.items[0].id,'golden-math');assert.equal(store.getSnapshot().work.title,golden.metadata.title);assert.equal(store.getSnapshot().workspace.networkRatio,.5);assert.deepEqual(store.getSnapshot().history,{undoDepth:0,redoDepth:0,transactionActive:false});assert.equal(store.getSnapshot().versions.documentEpoch,1);
 store.setItemSource('golden-math','x+1');store.beginTransaction();const token=store.getTransactionToken();
 const observations:any[]=[];const off=store.subscribe(s=>observations.push([s.document.items[0].id,s.session.selectedItemId,s.workspace.networkRatio,s.work.title,s.resources.length]));
 const pending=controller.open(new Blob(['d']));requests[3].resolve(prepared);await pending;assert.equal(controller.getSnapshot().phase,'confirming');controller.replace();assert.notEqual(store.getTransactionToken(),token);assert.equal(store.getSnapshot().versions.documentEpoch,2);assert.deepEqual(observations,[['golden-math','golden-math',.5,golden.metadata.title,0]],'one coherent publication for all imported fields');off();controller.dispose();
});

test('dirty savepoint survives UI/controller remount; failed validation cannot mark current work saved',async()=>{
 const store=createDocumentStore(),prepared=await readPortable(new Blob([JSON.stringify(golden)]));
 const fake=():PersistenceClient=>({prepare:async()=>prepared,export:work=>exportPortable(work),cancel(){},dispose(){}});
 const first=createFileController(store,fake(),()=>{});store.setItemSource('editor-expression','9');assert.equal(first.getSnapshot().dirty,true);first.dispose();
 const second=createFileController(store,fake(),()=>{});assert.equal(second.getSnapshot().dirty,true);await second.open(new Blob(['candidate']));assert.equal(second.getSnapshot().phase,'confirming');assert.equal(store.getSnapshot().document.expressionSource,'9');second.cancel();second.dispose();
});
