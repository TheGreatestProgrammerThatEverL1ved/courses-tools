import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { fixture } from './portable-fixture.mjs';
import { png } from './png-fixture.mjs';
import { validateFile, limits, digest } from './persistence.mjs';
const asFile=obj=>new File([JSON.stringify(obj)],'demo.nnlab.json');
const original=await fixture(png());
await mkdir(new URL('./artifacts/',import.meta.url),{recursive:true});
test('R5: round-trip відомих полів, ресурсу та фактичних випадкових значень; playback paused',async()=>{
  const before=structuredClone(original),result=await validateFile(asFile(original));
  assert.deepEqual(original,before); // кандидат не мутує старий документ
  const expected=structuredClone(original);expected.document.sliders[0].animation.playing=false;
  for(const k of ['ticker','animationSettings','toneSettings'])expected.document.interaction[k].playing=false;
  assert.deepEqual(result.candidate,expected);assert.deepEqual(Buffer.from(result.decoded[0].buffer),png());
  const again=await validateFile(asFile(result.candidate));assert.deepEqual(again.candidate,expected);
  await writeFile(new URL('./artifacts/demo.nnlab.json',import.meta.url),JSON.stringify(original));
});
test('R5: версії, capability, модель, посилання, числові межі й ресурс відхиляються до commit',async()=>{
  const cases=[['capability:future.v9',x=>x.requiredCapabilities.push('future.v9')],['schemaVersion',x=>x.schemaVersion=2],['mathSemanticsVersion',x=>x.mathSemanticsVersion=2],
    ['network:matrix-shape',x=>x.document.network.edges.pop()],['network:duplicate-edge',x=>{x.document.network.edges[1].fromNeuronId='x';x.document.network.edges[1].toNeuronId='h1';}],
    ['binding:reference',x=>x.document.bindings[0].targetId='missing'],['resource:reference',x=>x.document.items[3].resourceId='missing'],['resource:sha256',x=>x.resources[0].sha256='0'.repeat(64)],
    ['resource:type',x=>x.resources[0].mediaType='image/svg+xml'],['resource:base64',x=>x.resources[0].data='=bad'],['id:items',x=>x.document.items[1].id='folder'],
    ['slider:bounds',x=>x.document.sliders[0].step=0],['plot:bounds',x=>x.document.plot.viewport=[1,1,0,0]],['network:parameters',x=>x.document.network.parameters[0].value=null]];
  for(const [message,change]of cases){const candidate=structuredClone(original);change(candidate);await assert.rejects(validateFile(asFile(candidate)),e=>e.message===message,message);}
  await assert.rejects(validateFile(new File(['{'],'bad.nnlab.json')),SyntaxError);
  await assert.rejects(validateFile(new File([JSON.stringify(original).replace('"value":5','"value":1e999')],'overflow.nnlab.json')),/nonfinite/);
  let read=false;await assert.rejects(validateFile({size:limits.file+1,text:()=>{read=true;}}),/file:size/);assert.equal(read,false);
  const oversized=structuredClone(original),bytes=png(4096,4096);
  oversized.resources[0]={...oversized.resources[0],data:bytes.toString('base64'),byteLength:bytes.length,sha256:await digest(bytes)};
  await assert.rejects(validateFile(asFile(oversized)),/resource:pixels/);
});
test('R5: вимір навчального прикладу та PNG-ресурсів поблизу запропонованого ліміту',async()=>{
  const large=structuredClone(original);large.resources=[];
  for(let i=0;i<3;i++){const r=(await fixture(png(1280,1280,100+i))).resources[0];r.id=`r${i+1}`;large.resources.push(r);}
  large.document.items.push(...[2,3].map(i=>({id:`img${i}`,kind:'image',resourceId:`r${i}`})));large.document.itemOrder.push('img2','img3');
  const smallResult=await validateFile(asFile(original)),largeFile=asFile(large),largeResult=await validateFile(largeFile);
  assert.ok(largeResult.metrics.resourceBytes>18*2**20&&largeResult.metrics.resourceBytes<limits.totalResources);
  await writeFile(new URL('./artifacts/large.nnlab.json',import.meta.url),await largeFile.text());
  const report={limits,small:smallResult.metrics,large:largeResult.metrics,note:'Node memoryUsage на контрольних точках, не безперервний peak і не браузерна/GPU пам’ять'};
  await writeFile(new URL('./artifacts/persistence-node.json',import.meta.url),JSON.stringify(report,null,2));
  console.log('R5 memory evidence',JSON.stringify(report));
  large.resources.push({...large.resources[0],id:'r4'});
  await assert.rejects(validateFile(asFile(large)),/file:size/);
  // Сумарний ліміт перевіряється незалежно від 32 MiB файла: 4×5.1 MiB resources.
  const total=structuredClone(original),payload=png(1160,1160,42);total.resources=[];
  for(let i=0;i<4;i++)total.resources.push({...original.resources[0],id:`r${i+1}`,data:payload.toString('base64'),byteLength:payload.length,sha256:await digest(payload)});
  await assert.rejects(validateFile(asFile(total)),/resource:total/);
});
