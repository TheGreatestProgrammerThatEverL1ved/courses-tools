import assert from 'node:assert/strict';
import { readFile,writeFile } from 'node:fs/promises';
import { withBrowser } from './browser-session.mjs';
import { artifacts as directory, prepareArtifacts } from './artifacts.mjs';
import { png } from './png-fixture.mjs';
import { fixture } from './portable-fixture.mjs';
await prepareArtifacts();
// Fixtures походять із e0:persistence (з тим самим E0_ARTIFACTS), не створюються приховано тестом.
const readFixture = async name => {
  try { return await readFile(new URL(name, directory)); }
  catch (error) { throw new Error(`Missing ${name}: run e0:persistence with the same E0_ARTIFACTS first`, { cause: error }); }
};
const small = JSON.parse(await readFixture('demo.nnlab.json'));
const large = await readFixture('large.nnlab.json');
await withBrowser(async ({ browser, server }) => {
  const networkRequests=[],errors=[],workerURLs=[];
  async function cleanPage(){const context=await browser.newContext({viewport:{width:1366,height:768}});
    await context.route('**/*',route=>route.request().url().startsWith(server.url)?route.continue():route.abort());
    const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('worker',w=>workerURLs.push(w.url()));
    await page.goto(`${server.url}/portability.html`);await page.waitForFunction(()=>window.portability);
    assert.deepEqual(await page.evaluate(()=>window.portability.ready),{kind:'ready',noDOM:true});
    page.on('request',r=>{if(/^https?:/.test(r.url()))networkRequests.push(r.url());});
    await context.setOffline(true);return {page,context};}
  const first=await cleanPage();
  assert.equal(await first.page.evaluate(()=>window.portability.snapshot().current),null);
  await first.page.locator('#import').setInputFiles({name:'demo.nnlab.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(small))});
  await first.page.waitForFunction(()=>window.portability.snapshot().epoch===1);
  const downloadPromise=first.page.waitForEvent('download');await first.page.locator('#export').click();const download=await downloadPromise;
  assert.equal(download.suggestedFilename(),'демонстрація.nnlab.json');
  const saved=new URL('downloaded.nnlab.json',directory);await download.saveAs(saved.pathname);await first.context.close();
  // Новий context: ні localStorage, ні IndexedDB, ні старих object URLs, мережа після завантаження вимкнена.
  const second=await cleanPage(),{page,context}=second;
  assert.equal(await page.evaluate(()=>localStorage.length),0);
  await page.locator('#import').setInputFiles(saved.pathname);await page.waitForFunction(()=>window.portability.snapshot().epoch===1);
  const imported=await page.evaluate(()=>window.portability.snapshot()),expected=structuredClone(small);
  expected.document.sliders[0].animation.playing=false;for(const k of ['ticker','animationSettings','toneSettings'])expected.document.interaction[k].playing=false;
  assert.deepEqual(imported.current,expected);assert.equal(imported.counters.liveURLs,1);
  assert.equal(await page.locator('img').evaluate(img=>img.naturalWidth),1);
  const pixel=await page.locator('img').evaluate(img=>{const c=document.createElement('canvas');c.width=c.height=1;const ctx=c.getContext('2d');ctx.drawImage(img,0,0);return [...ctx.getImageData(0,0,1,1).data];});assert.deepEqual(pixel,[255,0,0,255]);
  await page.locator('#weight').fill('6');await page.locator('#source').fill('f(x)=x^2');
  const edited=await page.evaluate(()=>window.portability.snapshot());assert.equal(edited.current.document.network.parameters[0].value,6);
  assert.equal(JSON.parse(await page.locator('#summary').innerText()).y,1/(1+Math.exp(-7))-1/(1+Math.exp(5)));
  assert.match(await page.locator('#summary').innerText(),/<script>/);assert.equal(await page.locator('#summary script').count(),0);
  const exported=JSON.parse(await page.evaluate(async()=>await(await window.portability.exportFile()).text()));assert.deepEqual(exported,edited.current);
  // Реальна відмова у Worker і незмінні документ/history/ресурси.
  for(const [name,change]of [['capability',x=>x.requiredCapabilities.push('future.v9')],['missing-resource',x=>x.resources=[]],['hash',x=>x.resources[0].sha256='0'.repeat(64)],['matrix',x=>x.document.network.edges.pop()]]){
    const bad=structuredClone(small);change(bad);const before=await page.evaluate(()=>window.portability.snapshot());
    const result=await page.evaluate(async text=>{try{await window.portability.importFile(new File([text],'bad.nnlab.json'));return 'unexpected-success';}catch(e){return e.message;}},JSON.stringify(bad));
    assert.notEqual(result,'unexpected-success',name);assert.deepEqual(await page.evaluate(()=>window.portability.snapshot()),before,name);
  }
  // Коректні hash/header, але неможливе декодування PNG: атомарна відмова.
  const corrupted=await fixture(png().subarray(0,33)),beforeDecode=await page.evaluate(()=>window.portability.snapshot());
  const decodeError=await page.evaluate(async text=>{try{await window.portability.importFile(new File([text],'bad-png.nnlab.json'));return null;}catch(e){return e.message;}},JSON.stringify(corrupted));
  assert.ok(decodeError);assert.deepEqual(await page.evaluate(()=>window.portability.snapshot()),beforeDecode);
  const cdp=await context.newCDPSession(page);await cdp.send('HeapProfiler.collectGarbage');
  const baselineHeap=await cdp.send('Runtime.getHeapUsage'),heaps=[];
  for(let i=0;i<20;i++){
    await page.evaluate(async()=>{const file=await window.portability.exportFile();await window.portability.importFile(file);});
    if(i===9||i===19){await cdp.send('HeapProfiler.collectGarbage');heaps.push(await cdp.send('Runtime.getHeapUsage'));}
  }
  const cycles=await page.evaluate(()=>window.portability.snapshot());assert.deepEqual(cycles.current,edited.current);
  assert.equal(cycles.counters.liveURLs,1);assert.equal(cycles.pending,0);assert.equal(cycles.counters.workers,1);
  // Великий файл перевіряється справжнім Worker; UI rAF працює під час parse/hash/decode.
  await page.evaluate(()=>{window.framesDuringImport=0;window.countFrames=true;const frame=()=>{if(window.countFrames){window.framesDuringImport++;requestAnimationFrame(frame);}};requestAnimationFrame(frame);});
  const started=performance.now(),previousEpoch=cycles.epoch;
  await page.locator('#import').setInputFiles({name:'large.nnlab.json',mimeType:'application/json',buffer:large});
  await page.waitForFunction(epoch=>window.portability.snapshot().epoch>epoch,previousEpoch,{timeout:30000});
  const largeElapsed=performance.now()-started,largeState=await page.evaluate(()=>{window.countFrames=false;return {frames:window.framesDuringImport,liveURLs:window.portability.snapshot().counters.liveURLs};});
  assert.equal(largeState.liveURLs,3);assert.ok(largeState.frames>1);
  assert.deepEqual(await page.locator('img').evaluateAll(imgs=>imgs.map(x=>[x.naturalWidth,x.naturalHeight])),[[1280,1280],[1280,1280],[1280,1280]]);
  const largeHeap=await cdp.send('Runtime.getHeapUsage');
  await cdp.send('HeapProfiler.collectGarbage');const largeHeapAfterGC=await cdp.send('Runtime.getHeapUsage');
  const largeWorkerMetrics=await page.evaluate(()=>window.portability.snapshot().lastMetrics);
  // Зміна поточного документа під час перевірки не губиться через пізній import.
  const stale=await page.evaluate(async text=>{const job=window.portability.importFile(new File([text],'candidate.nnlab.json'));
    const w=document.querySelector('#weight');w.value='7';w.dispatchEvent(new Event('input'));try{await job;return 'unexpected-success';}catch(e){return e.message;}},JSON.stringify(small));
  assert.equal(stale,'stale-import');assert.equal(await page.locator('#weight').inputValue(),'7');
  // 16 MP декодування в браузері (дані стиснені), після close bitmap не зберігається.
  const pixelLimit=await fixture(png(4000,4000));
  await page.evaluate(async text=>window.portability.importFile(new File([text],'16mp.nnlab.json')),JSON.stringify(pixelLimit));
  assert.equal(await page.locator('img').evaluate(i=>i.naturalWidth*i.naturalHeight),16_000_000);
  await page.screenshot({path:new URL('r5.png',directory).pathname,fullPage:true});
  await page.evaluate(()=>window.portability.dispose());await cdp.send('HeapProfiler.collectGarbage');
  const afterDispose=await cdp.send('Runtime.getHeapUsage'),disposed=await page.evaluate(()=>window.portability.snapshot());
  assert.equal(disposed.counters.liveURLs,0);assert.equal(disposed.counters.workers,0);
  assert.deepEqual(networkRequests,[]);assert.deepEqual(errors,[]);assert.ok(workerURLs.every(x=>/\/assets\/persistence.worker-.*\.js$/.test(x)));
  const report={browser:browser.version(),download:download.suggestedFilename(),roundTrip:'all fixture fields except forced pause',cycles:20,counters:disposed.counters,decodeError,largeFileBytes:large.length,largeElapsedMs:largeElapsed,large:largeState,largeWorkerMetrics,baselineHeap,cycleHeaps:heaps,largeHeap,largeHeapAfterGC,afterDispose,workerURLs,networkRequests,errors,
    memoryScope:'CDP main-isolate JS/external arrays; не Worker heap, native decoder або GPU/RSS peak; 16 MP=64 MB RGBA перед додатковими копіями',unverified:'інший фізичний комп’ютер, повна schema/dirty-dialog/міграції E5, повний P5 E11'};
  await writeFile(new URL('portability-browser.json',directory),JSON.stringify(report,null,2));console.log('R5 browser PASS',JSON.stringify(report));await context.close();
});
