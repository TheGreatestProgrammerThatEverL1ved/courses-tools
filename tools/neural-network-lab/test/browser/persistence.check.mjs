import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { createPlotHarness,publication } from './plot-helpers.mjs';
const snap=page=>page.evaluate(()=>window.__plot.store.getSnapshot());
async function current(page){await page.waitForFunction(()=>{const s=window.__plot.store.getSnapshot(),results=window.__workerTraffic.flatMap(w=>w.responses).filter(r=>r.type==='result').at(-1);return results&&Object.keys(s.versions).every(k=>results[k]===s.versions[k])&&['ready','partial','error','domain'].includes(document.querySelector('.plot-panel')?.dataset.phase);});}
const picker=page=>page.getByLabel('Файл .nnlab.json',{exact:true});
const title=page=>page.getByLabel('Назва роботи',{exact:true});
async function importFile(page,buffer,name='сцена.nnlab.json'){await picker(page).setInputFiles({name,mimeType:'application/json',buffer});}
async function download(page,button){const event=page.waitForEvent('download');await button.click();const file=await event;return {file,bytes:await readFile(await file.path())};}
function chromeResidentBytes(){
 const rows=execFileSync('ps',['-eo','pid,ppid,rss,args'],{encoding:'utf8'}).trim().split('\n').slice(1).map(line=>{const [pid,ppid,rss,...args]=line.trim().split(/\s+/);return {pid:Number(pid),ppid:Number(ppid),rss:Number(rss)*1024,args:args.join(' ')};});
 const descendants=new Set([process.pid]);for(let changed=true;changed;){changed=false;for(const row of rows)if(descendants.has(row.ppid)&&!descendants.has(row.pid)){descendants.add(row.pid);changed=true;}}
 return rows.filter(r=>descendants.has(r.pid)&&/chrome/.test(r.args)).reduce((sum,r)=>sum+r.rss,0);
}
const png=await readFile(new URL('../fixtures/persistence/owned-pixels.png',import.meta.url));
const record={id:'owned-pixels',mediaType:'image/png',encoding:'base64',byteLength:png.length,sha256:createHash('sha256').update(png).digest('hex'),data:png.toString('base64')};

test('package/P3: browser file roundtrip, isolated validation, atomic import and resources',{timeout:180000},async t=>{
 const h=await createPlotHarness(t,'package-p3',[],'persistence-fixture');
 await t.test('mixed scene → real download → clean context import → independent values/styles/IDs → edit → second roundtrip',async t=>{
  const page=await h.open(t);await page.evaluate(()=>window.__files.mixed());await current(page);const before=await snap(page);
  const first=await download(page,page.getByRole('button',{name:'Експортувати демонстрацію',exact:true}));assert.equal(first.file.suggestedFilename(),'Урок P3.nnlab.json');const exported=JSON.parse(first.bytes.toString());assert.equal(exported.schemaVersion,1);assert.equal(exported.document.items.find(i=>i.source==='1+').source,'1+');assert.ok(exported.bindingStates.some(b=>b.status==='missing-source'));
  const clean=await h.open(t);await importFile(clean,first.bytes);await current(clean);const imported=await snap(clean);
  assert.deepEqual(imported.document,before.document);assert.deepEqual(imported.workspace,before.workspace);assert.deepEqual(imported.session,before.session);assert.equal(imported.work.title,'Урок P3');assert.equal(imported.versions.documentEpoch,1);assert.equal(imported.history.undoDepth,0);assert.equal(imported.history.redoDepth,0);
  const p=await publication(clean),n=imported.document.network,id=n.layers.at(-1).neurons[0].id;assert.ok(Math.abs(p.network.forward.neurons[id].a.value-.9866142981514305)<1e-8);
  const stats=await clean.evaluate(()=>window.__plot.stats());assert.ok(stats.points.some(p=>p.coordinates[0]===2&&p.coordinates[1]===4));assert.ok(stats.points.some(p=>Math.abs(p.coordinates[1]-.9866142981514305)<1e-8));assert.ok(stats.curves.some(c=>c.width===4&&c.visible==='hidden'));assert.equal(await clean.locator('.calculator-item img').count(),0);
  await clean.getByLabel('Точне значення x1',{exact:true}).first().fill('4');await clean.getByLabel('Точне значення x1',{exact:true}).first().press('Enter');await current(clean);assert.ok(Math.abs((await publication(clean)).network.forward.neurons[id].a.value-.006692545022057739)<1e-8);
  const field=clean.locator('.calculator-item').filter({has:clean.locator('math-field')}).locator('math-field').first();await field.evaluate(f=>{f.setValue('a=3');f.dispatchEvent(new InputEvent('input',{bubbles:true}));});await current(clean);
  await title(clean).fill('Продовження P3');await title(clean).press('Enter');const second=await download(clean,clean.getByRole('button',{name:'Експортувати демонстрацію',exact:true}));
  const again=await h.open(t);await importFile(again,second.bytes);await current(again);assert.deepEqual((await snap(again)).document,(await snap(clean)).document);assert.equal((await snap(again)).work.title,'Продовження P3');assert.ok((await again.evaluate(()=>window.__plot.stats())).points.some(p=>p.coordinates[0]===3&&p.coordinates[1]===9));
  await again.screenshot({path:join(h.artifacts,'portable-light.png'),fullPage:true});await again.locator('.theme-control select').selectOption('dark');await again.setViewportSize({width:390,height:844});await current(again);assert.equal(await again.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await again.screenshot({path:join(h.artifacts,'portable-dark-narrow.png'),fullPage:true});
 });
 await t.test('dirty-dialog export/cancel/replacement; picker cancel and malformed/unknown files preserve all live state',async t=>{
  const page=await h.open(t);await page.evaluate(()=>window.__files.mixed());await current(page);const json=await page.evaluate(()=>window.__files.file()),before=await snap(page);
  await picker(page).setInputFiles([]);assert.deepEqual(await snap(page),before);
  await importFile(page,Buffer.from('{broken'));await page.getByRole('alert').filter({hasText:'JSON'}).waitFor();assert.deepEqual(await snap(page),before);
  const future=JSON.parse(json);future.schemaVersion=90;await importFile(page,Buffer.from(JSON.stringify(future)));await page.getByRole('alert').filter({hasText:/schemaVersion/}).waitFor();assert.deepEqual(await snap(page),before);
  await importFile(page,Buffer.from(json));await page.getByRole('dialog',{name:'Замінити незбережену роботу?'}).waitFor();await download(page,page.getByRole('button',{name:'Експортувати поточну',exact:true}));assert.equal(await page.getByRole('dialog').count(),1);assert.deepEqual(await snap(page),before);
  await page.getByRole('button',{name:'Скасувати',exact:true}).click();assert.deepEqual(await snap(page),before);
  await page.evaluate(()=>window.__plot.store.setItemSource(window.__plot.store.getSnapshot().document.items.find(i=>i.kind==='math').id,'a=9'));await current(page);
  await importFile(page,Buffer.from(json));await page.getByRole('button',{name:'Замінити',exact:true}).click();await current(page);assert.equal((await snap(page)).versions.documentEpoch,before.versions.documentEpoch+1);assert.equal((await snap(page)).history.undoDepth,0);assert.deepEqual((await snap(page)).document,before.document);
 });
 await t.test('PNG real Worker decode/hash/corruption guards, portable bytes, and URL cleanup after epoch',async t=>{
  const page=await h.open(t);await page.evaluate(()=>window.__files.mixed());await current(page);
  const decoded=await page.evaluate(record=>window.__files.resource(record),record);assert.deepEqual(decoded,{width:2,height:2,bytes:png.length});await current(page);
  const saved=await download(page,page.getByRole('button',{name:'Експортувати демонстрацію',exact:true}));const data=JSON.parse(saved.bytes);assert.equal(data.resources[0].sha256,record.sha256);assert.deepEqual(Buffer.from(data.resources[0].data,'base64'),png);
  const before=await snap(page),bad=structuredClone(data);bad.resources[0].sha256='0'.repeat(64);await importFile(page,Buffer.from(JSON.stringify(bad)));await page.getByRole('alert').filter({hasText:'SHA-256'}).waitFor();assert.deepEqual(await snap(page),before);
  const corrupt=structuredClone(data);const bytes=Buffer.from(png);bytes.fill(0,33);corrupt.resources[0].data=bytes.toString('base64');corrupt.resources[0].sha256=createHash('sha256').update(bytes).digest('hex');await importFile(page,Buffer.from(JSON.stringify(corrupt)));await page.getByRole('alert').filter({hasText:'декодувати'}).waitFor();assert.deepEqual(await snap(page),before);
  const fresh=await h.open(t);await importFile(fresh,saved.bytes);await current(fresh);assert.equal((await snap(fresh)).resources[0].sha256,record.sha256);const leases=await fresh.evaluate(()=>window.__files.leases());assert.equal(leases.count,1);assert.equal(leases.after,0);assert.equal(await fresh.evaluate(async url=>{try{await fetch(url);return true;}catch{return false;}},leases.url),false);
  const generated=await page.evaluate(()=>window.__files.generatedResource());const residentBefore=chromeResidentBytes();let residentObservedMax=residentBefore;const sampling=setInterval(()=>{residentObservedMax=Math.max(residentObservedMax,chromeResidentBytes());},50);let report;
  try{report=await page.evaluate(r=>window.__files.roundtripResource(r),generated);}finally{clearInterval(sampling);}
  report.resident={before:residentBefore,observedMax:residentObservedMax,after:chromeResidentBytes(),scope:'sum of this test Chrome descendant RSS; shared pages counted per process; 50ms samples, not guaranteed peak'};assert.ok(residentBefore>0);assert.equal(report.creates,3);assert.equal(report.closes,3);assert.equal(report.hash,generated.sha256);assert.equal(report.resourceBytes,generated.byteLength);h.evidence.resourceRoundtrip=report;
 });
 await t.test('accepted random settings/realized parameters survive import without a new draw',async t=>{
  const page=await h.open(t);await page.getByRole('button',{name:'Контрольний приклад',exact:true}).click();await current(page);
  await page.getByText('Випадкові параметри',{exact:true}).click();await page.getByLabel('Розподіл weights',{exact:true}).selectOption('normal');
  for(const [label,value] of [['scale weights','0'],['offset weights','-2'],['scale biases','0'],['offset biases','4']])await page.getByLabel(label,{exact:true}).fill(value);
  await page.getByRole('button',{name:'Рандомізувати параметри',exact:true}).click();await current(page);const before=await snap(page);assert.equal(before.document.initialization.weights.distribution,'normal');assert.ok(before.document.network.layers.every(l=>l.neurons.every(n=>n.bias.value===4&&n.weights.every(w=>w.value===-2))));
  const file=await download(page,page.getByRole('button',{name:'Експортувати демонстрацію',exact:true}));const fresh=await h.open(t);await importFile(fresh,file.bytes);await current(fresh);assert.deepEqual((await snap(fresh)).document.network,before.document.network);assert.deepEqual((await snap(fresh)).document.initialization,before.document.initialization);
 });
 await t.test('real delayed validation: edits remain live, cancel/stale result and replace interrupt active gesture',async t=>{
  const page=await h.open(t);await page.evaluate(()=>window.__files.mixed());await current(page);const text=await page.evaluate(()=>window.__files.file());
  await page.addInitScript(()=>{window.__heldFiles=[];window.__holdFiles=true;const Native=Worker;window.Worker=class extends Native{addEventListener(type,listener,options){if(type!=='message')return super.addEventListener(type,listener,options);this.bound??=new Map();const wrapped=e=>{const deliver=()=>typeof listener==='function'?listener.call(this,e):listener.handleEvent(e);if(window.__holdFiles&&e.data.type==='prepared')window.__heldFiles.push(deliver);else deliver();};this.bound.set(listener,wrapped);super.addEventListener(type,wrapped,options);}removeEventListener(type,listener,options){super.removeEventListener(type,this.bound?.get(listener)??listener,options);this.bound?.delete(listener);}};});
  await page.reload();await page.locator('math-field').waitFor();await importFile(page,Buffer.from(text));await page.waitForFunction(()=>window.__heldFiles.length===2);
  await page.locator('math-field').first().evaluate(f=>{f.setValue('7');f.dispatchEvent(new InputEvent('input',{bubbles:true}));});await current(page);
  await page.evaluate(()=>window.__heldFiles.splice(0).forEach(deliver=>deliver()));await page.getByRole('dialog').waitFor();assert.equal((await snap(page)).document.items.find(i=>i.kind==='math').source,'7');await page.getByRole('button',{name:'Скасувати',exact:true}).click();
  const before=await snap(page);await importFile(page,Buffer.from(text));await page.waitForFunction(()=>window.__heldFiles.length===2);await page.getByRole('button',{name:'Скасувати перевірку',exact:true}).click();await page.evaluate(()=>{window.__holdFiles=false;window.__heldFiles.splice(0).forEach(deliver=>{deliver();deliver();});});assert.deepEqual(await snap(page),before);
  await importFile(page,Buffer.from(text));await page.getByRole('button',{name:'Замінити',exact:true}).click();await current(page);
  const slider=page.getByRole('slider',{name:'Слайдер x1',exact:true}).first();await slider.scrollIntoViewIfNeeded();const box=await slider.boundingBox(),y=box.y+box.height/2;await page.mouse.move(box.x+box.width*.5,y);await page.mouse.down();await page.mouse.move(box.x+box.width*.8,y);assert.equal((await snap(page)).history.transactionActive,true);
  // Programmatic picker delivery models an external open while pointer is held;
  // the actual import/dirty dialog/Worker/store path remains unchanged.
  // Confirm with keyboard while the original pointer remains down: a second
  // mouse click would be retargeted to the range that still owns capture.
  const epochBefore=(await snap(page)).versions.documentEpoch;await importFile(page,Buffer.from(text));const replace=page.getByRole('button',{name:'Замінити',exact:true});await replace.focus();await replace.press('Enter');assert.equal((await snap(page)).versions.documentEpoch,epochBefore+1,'keyboard confirmation commits while old pointer is held');await page.mouse.move(box.x+box.width*.9,y);await page.mouse.up();await current(page);assert.equal((await snap(page)).history.transactionActive,false);assert.equal((await snap(page)).document.network.inputs[0].value,2);assert.equal((await snap(page)).history.undoDepth,0);
 });

 await t.test('production bundle exports/imports one editable network file with real module Worker',async t=>{
  const page=await h.open(t,h.productOrigin);await page.getByRole('button',{name:'Контрольний приклад',exact:true}).click();await page.waitForFunction(()=>document.querySelector('[data-network-outputs]')?.textContent.includes('0.006692545'));
  const saved=await download(page,page.getByRole('button',{name:'Експортувати демонстрацію',exact:true}));const raw=JSON.parse(saved.bytes);assert.equal(raw.document.network.layers[0].neurons[0].bias.value,-5);
  const fresh=await h.open(t,h.productOrigin);await importFile(fresh,saved.bytes);await fresh.waitForFunction(()=>document.querySelector('[data-network-outputs]')?.textContent.includes('0.006692545'));await fresh.getByLabel('Точне значення x1',{exact:true}).first().fill('2');await fresh.getByLabel('Точне значення x1',{exact:true}).first().press('Enter');await fresh.waitForFunction(()=>document.querySelector('[data-network-outputs]')?.textContent.includes('0.986614298'));
  assert.ok(await fresh.evaluate(()=>window.__workerTraffic.some(w=>w.requests.some(r=>r.type==='import')&&w.responses.some(r=>r.type==='prepared'))));
 });

 await t.test('same-ID import clears native MathLive history and numeric drafts; detached editor events cannot restore old work',async t=>{
  const page=await h.open(t);await page.evaluate(()=>window.__files.mixed());await current(page);const text=await page.evaluate(()=>window.__files.file());
  const field=page.locator('math-field').first();await field.evaluate(f=>{window.__oldEditor=f;});await field.focus();await page.waitForFunction(()=>document.activeElement===document.querySelector('math-field'));await page.keyboard.press('End');await page.keyboard.type('+1');await current(page);assert.equal(await field.evaluate(f=>f.canUndo()),true,JSON.stringify(await field.evaluate(f=>({value:f.value,focused:document.activeElement===f,active:document.activeElement?.outerHTML.slice(0,250)}))));
  const input=page.getByLabel('Точне значення x1',{exact:true}).first();await input.fill('1e-');
  // Deliver old editor actions in the epoch→React-commit boundary itself,
  // in addition to the detached-node event checked after unmount below.
  await page.evaluate(()=>{const store=window.__plot.store,replace=store.replaceWork;store.replaceWork=work=>{const old=document.querySelector('math-field');replace(work);const clipboardData=new DataTransfer();clipboardData.setData('text/plain','old_a=99\nold_b=88');old.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true}));old.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',ctrlKey:true,bubbles:true,cancelable:true}));};});
  await importFile(page,Buffer.from(text));await page.getByRole('button',{name:'Замінити',exact:true}).click();await current(page);
  assert.equal((await snap(page)).document.items.length,JSON.parse(text).document.items.length,'old multi-paste/add-row cannot mutate the new epoch');assert.equal(await field.evaluate(f=>f.value),'a=2');assert.equal(await field.evaluate(f=>f.canUndo()),false);assert.equal(await field.evaluate(f=>f.canRedo()),false);assert.equal(await input.inputValue(),'2');assert.equal(await page.locator('.network-controls').count(),1,'epoch replacement must not leave an old controls subtree');
  const document=(await snap(page)).document;await field.focus();await field.press('Control+z');assert.deepEqual((await snap(page)).document,document);
  await page.evaluate(()=>window.__oldEditor.dispatchEvent(new InputEvent('input',{bubbles:true})));assert.deepEqual((await snap(page)).document,document);
  await field.focus();await field.press('Control+a');await field.evaluate(f=>{const clipboardData=new DataTransfer();clipboardData.setData('text/plain','a=5');f.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true}));});await current(page);assert.equal(await field.evaluate(f=>f.canUndo()),true,'first paste after import retains an undo baseline');await field.press('Control+z');await current(page);assert.equal(await field.evaluate(f=>f.value),'a=2');
 });

});
