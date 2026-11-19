import { chooseTheme } from './disclosures.mjs';
import { reveal, rowMenu, preset } from './disclosures.mjs';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {once} from 'node:events';
import {networkInterfaces} from 'node:os';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve,join} from 'node:path';
import {chromium} from 'playwright';
import {createToolServer} from '../../../../server.mjs';
import {observeWorkers} from './worker-observer.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const ids=value=>{const result=[];function visit(v){if(!v||typeof v!=='object')return;if(typeof v.id==='string')result.push(v.id);Object.values(v).forEach(visit);}visit(value);return result;};
const picker=page=>page.getByLabel('Файл .nnlab.json',{exact:true});
async function exported(page){await reveal(page.getByRole('button',{name:'Експортувати демонстрацію',exact:true,includeHidden:true}));const next=page.waitForEvent('download');await page.getByRole('button',{name:'Експортувати демонстрацію',exact:true,includeHidden:true}).click();const file=await next;const bytes=await readFile(await file.path());return {bytes,data:JSON.parse(bytes)};}
async function field(page,index,source){await page.locator('math-field').nth(index).evaluate((f,source)=>{f.setValue(source);f.dispatchEvent(new InputEvent('input',{bubbles:true}));},source);}

test('P3 HTTP/LAN origin: CSPRNG IDs, media-free files and explicit PNG capability',{timeout:90000},async t=>{
 const address=Object.values(networkInterfaces()).flat().find(i=>i?.family==='IPv4'&&!i.internal)?.address;
 assert.ok(address,'real non-loopback IPv4 is required for the LAN regression');
 const server=await createToolServer({tool:'neural-network-lab'});let browser;
 const evidence={node:process.version,chrome:'',address,origins:[],crashes:[]};
 t.after(async()=>{try{await browser?.close();}finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));const dir=resolve(process.env.NNLAB_ARTIFACTS||'/tmp/nnlab-p3-lan');await mkdir(dir,{recursive:true});await writeFile(join(dir,'origins-browser.json'),JSON.stringify(evidence,null,2));}});
 server.listen(0,'0.0.0.0');await once(server,'listening');
 const lan=`http://${address}:${server.address().port}`,local=`http://127.0.0.1:${server.address().port}`;
 browser=await chromium.launch({executablePath:process.env.NNLAB_CHROMIUM||'/opt/google/chrome/chrome',headless:true,timeout:15000});evidence.chrome=browser.version();
 async function open(child,origin){const page=await browser.newPage({viewport:{width:1366,height:900}});page.setDefaultTimeout(15000);const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('crash',()=>evidence.crashes.push({url:page.url(),at:new Date().toISOString()}));child.after(async()=>{try{assert.deepEqual(errors,[]);}finally{await page.close();}});await observeWorkers(page);await page.goto(origin);await page.locator('math-field').waitFor();const capabilities=await page.evaluate(()=>({origin:location.origin,secure:isSecureContext,randomUUID:typeof crypto.randomUUID,getRandomValues:typeof crypto.getRandomValues,subtle:typeof crypto.subtle}));evidence.origins.push(capabilities);return page;}
 await t.test('actual non-local HTTP startup → add/duplicate → network resize → export/clean import/edit with stable IDs',async child=>{
  const page=await open(child,lan);assert.deepEqual(evidence.origins.at(-1),{origin:lan,secure:false,randomUUID:'undefined',getRandomValues:'function',subtle:'undefined'});
  await field(page,0,'x+1');await page.getByRole('button',{name:'Додати вираз',exact:true}).click();await page.waitForFunction(()=>document.querySelectorAll('math-field').length===2);await field(page,1,'k=2');
  await rowMenu(page.locator('.calculator-item').first());await page.locator('.calculator-item').first().getByRole('button',{name:'Дублювати item',exact:true}).click();await page.waitForFunction(()=>document.querySelectorAll('math-field').length===3);
  await page.getByRole('button',{name:'Додати папку',exact:true}).click();await page.getByRole('button',{name:'Додати нотатку',exact:true}).click();
  await preset(page,'Створити 1–2–1');const initial=(await exported(page)).data;
  assert.match(initial.metadata.documentId,uuid);assert.equal(initial.document.items.length,6);assert.equal(new Set(ids(initial.document)).size,ids(initial.document).length);
  for(const id of ids(initial.document))if(id!=='editor-expression')assert.match(id,uuid);
  for(const [name,value] of [['Кількість входів','2'],['Приховані шари','2'],['Кількість виходів','2']])await page.getByLabel(name,{exact:true}).fill(value);
  await page.getByRole('button',{name:'Застосувати архітектуру',exact:true}).click();
  await reveal(page.getByLabel('Активація шару 1',{exact:true}));
  for(const index of [1,2])await page.getByLabel(`Активація шару ${index}`,{exact:true}).selectOption('identity');
  for(const [index,value] of [[1,'2'],[2,'3']]){const input=page.getByLabel(`Точне значення x${index}`,{exact:true}).first();await reveal(input);await input.fill(value);await input.press('Enter');}
  await page.waitForFunction(()=>{const outputs=[...document.querySelectorAll('[data-network-outputs] output')];return outputs.length===2&&outputs.every(o=>o.textContent.endsWith(' = 10'));});
  await reveal(page.getByLabel('Назва роботи',{exact:true}));await page.getByLabel('Назва роботи',{exact:true}).fill('LAN C1');await page.getByLabel('Назва роботи',{exact:true}).press('Enter');const saved=await exported(page),n=saved.data.document.network;
  assert.equal(n.id,initial.document.network.id);assert.equal(n.inputs[0].id,initial.document.network.inputs[0].id);assert.equal(n.layers.at(-1).neurons[0].id,initial.document.network.layers.at(-1).neurons[0].id);assert.equal(n.inputs.length,2);assert.equal(n.layers.at(-1).neurons.length,2);
  const fresh=await open(child,lan);await picker(fresh).setInputFiles({name:'LAN.nnlab.json',mimeType:'application/json',buffer:saved.bytes});await fresh.getByRole('status').filter({hasText:'Демонстрацію відкрито.'}).waitFor();const restored=await exported(fresh);
  assert.deepEqual(restored.data.document,saved.data.document);assert.deepEqual(restored.data.metadata,saved.data.metadata);assert.deepEqual(restored.data.workspace,saved.data.workspace);assert.deepEqual(ids(restored.data.document),ids(saved.data.document));
  const input=fresh.getByLabel('Точне значення x1',{exact:true}).first();await reveal(input);await input.fill('4');await input.press('Enter');await fresh.waitForFunction(()=>{const outputs=[...document.querySelectorAll('[data-network-outputs] output')];return outputs.length===2&&outputs.every(o=>o.textContent.endsWith(' = 14'));});
  const edited=(await exported(fresh)).data;assert.equal(edited.document.network.inputs[0].value,4);assert.deepEqual(ids(edited.document),ids(saved.data.document));assert.equal(edited.metadata.documentId,saved.data.metadata.documentId);
 });
 await t.test('insecure PNG import reports missing SHA-256 capability without replacement; same PNG roundtrips on secure localhost',async child=>{
  const page=await open(child,lan);await field(page,0,'x');const before=await exported(page);
  const png=await readFile(new URL('../fixtures/persistence/owned-pixels.png',import.meta.url)),record={id:'owned-png',mediaType:'image/png',byteLength:png.length,sha256:createHash('sha256').update(png).digest('hex'),encoding:'base64',data:png.toString('base64')};
  const candidate=JSON.parse(await readFile(new URL('../fixtures/persistence/v1-golden.nnlab.json',import.meta.url),'utf8'));candidate.requiredCapabilities.push('resources.png.v1');candidate.resources=[record];candidate.resourceIds=[record.id];const buffer=Buffer.from(JSON.stringify(candidate));
  await picker(page).setInputFiles({name:'PNG.nnlab.json',mimeType:'application/json',buffer});await page.getByRole('alert').filter({hasText:/PNG-ресурси потребують SHA-256.*HTTPS або localhost/}).waitFor();assert.deepEqual((await exported(page)).data,before.data);
  const secure=await open(child,local);assert.equal(evidence.origins.at(-1).secure,true);await picker(secure).setInputFiles({name:'PNG.nnlab.json',mimeType:'application/json',buffer});await secure.getByRole('status').filter({hasText:'Демонстрацію відкрито.'}).waitFor();const restored=(await exported(secure)).data;
  const expected=structuredClone(candidate.document);if(!candidate.requiredCapabilities.includes('calculator.extended-real.v1'))for(const item of expected.items)if(item.kind==='math')item.legacySyntax=true;assert.deepEqual(restored.document,expected);assert.equal(restored.resources[0].sha256,record.sha256);assert.deepEqual(Buffer.from(restored.resources[0].data,'base64'),png);
  assert.ok(await secure.evaluate(()=>window.__workerTraffic.some(w=>w.requests.some(r=>r.type==='import')&&w.responses.some(r=>r.type==='prepared')&&w.terminated)));
 });
});
