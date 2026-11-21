import { reveal } from '../browser/disclosures.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir,networkInterfaces } from 'node:os';
import { chromium } from 'playwright';
import { servePhysical } from '../browser/serve-physical.mjs';
import { boundedRecorder, observeInput } from '../browser/physical-fixture/recorder.ts';
import { recordingPolicy } from '../browser/physical-fixture/policy.ts';

const executablePath = process.env.NNLAB_CHROMIUM || '/opt/google/chrome/chrome';
async function identify(page) {
  await page.locator('#performer').fill('AUTOMATED HARNESS CHECK — NOT PHYSICAL');
  await page.locator('#device').fill('Playwright — NOT PHYSICAL');
}
const recording = page => page.locator('#record-status').filter({ hasText: 'Вільно випробуйте' }).waitFor();

test('physical recorder: bounded retention and passive listener cleanup', () => {
  const r = boundedRecorder(3);
  for (let i = 0; i < 10000; i++) assert.equal(r.add(i), i < 3);
  assert.deepEqual(r.entries, [0, 1, 2]); assert.equal(r.dropped, 9997);
  const listeners = new Map(), boundaryListeners = new Map();
  const target = map => ({ addEventListener(type, fn, options) {
    assert.deepEqual(options, { capture: true, passive: true }); map.set(type, fn);
  }, removeEventListener(type, fn, capture) {
    assert.equal(fn, map.get(type)); assert.equal(capture, true); map.delete(type);
  } });
  let seen = 0;
  const detach = observeInput(target(listeners), (event, prevented) => {
    seen++;
    assert.equal(prevented(), false); event.preventDefault(); assert.equal(prevented(), true);
  }, target(boundaryListeners));
  listeners.get('wheel')(new Event('wheel', { cancelable: true }));
  boundaryListeners.get('mouseleave')(new Event('mouseleave', { cancelable: true }));
  assert.ok(listeners.has('keydown')); assert.equal(seen, 2);
  detach(); assert.equal(listeners.size, 0); assert.equal(boundaryListeners.size, 0);
});

test('comprehensive session: setup switch, >1200 inputs, real geometry, failed-save recovery and export', { timeout: 90000 }, async () => {
  const work = await mkdtemp(join(tmpdir(), 'nnlab-comprehensive-check-'));
  const artifacts = join(work, 'reports');
  let h, browser;
  try {
    h = await servePhysical({ port: 0, artifacts });
    browser = await chromium.launch({ executablePath, headless: true });
    const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.goto(h.origin); await identify(page);
    assert.equal(await page.locator('#duration').inputValue(), '300000');
    assert.deepEqual(await page.locator('#duration option').evaluateAll(options => options.map(el => Number(el.value))), recordingPolicy.durationsMs);
    // A single Start prepares the empty plot and waits for real Worker geometry.
    await page.locator('#start').click(); await recording(page);
    assert.equal(await page.evaluate(() => window.__plot.stats().points.length), 1);
    assert.equal(await page.locator('#curve').isEnabled(), true);
    await page.locator('#curve').click();
    await page.waitForFunction(() => document.querySelector('.plot-panel').dataset.phase === 'ready' && window.__plot.stats().curves.length > 0);
    await page.locator('.plot-board').scrollIntoViewIfNeeded();
    const r = await page.locator('.plot-board').boundingBox();
    await page.mouse.move(r.x + r.width / 4, r.y + r.height / 4); await page.mouse.wheel(0, -300);
    await page.waitForFunction(() => window.__plot.store.getSnapshot().history.undoDepth === 1);
    await page.waitForFunction(() => document.querySelector('.plot-panel').dataset.phase === 'ready');
    await page.screenshot({ path: '/tmp/nnlab-manual-wide.png', fullPage: false });
    await page.keyboard.press('Escape');
    await page.mouse.move(0, 0);
    // Interrupted contacts must not trap Stop after the window regains focus.
    await page.evaluate(() => {
      window.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 77, pointerType: 'touch' }));
      window.dispatchEvent(new Event('blur'));
    });
    // Automated instrumentation traffic, explicitly not physical acceptance.
    await page.evaluate(() => { for (let i = 0; i < 2000; i++) window.dispatchEvent(new Event('scroll')); });
    await page.locator('#stop').click();
    const before = await page.evaluate(() => window.__plot.store.getSnapshot());
    assert.equal(await page.locator('#start').isDisabled(), true); // protect unsaved session
    await page.locator('#notes').fill('Automated plumbing only; no physical result.');
    await page.locator('[name="coverage"][value="navigation"]').check();
    await page.route('**/__physical', route => route.fulfill({ status: 503, body: 'test failure' }));
    await page.locator('#save').click();
    await page.locator('#record-status').filter({ hasText: 'Не збережено:' }).waitFor();
    assert.equal(await page.locator('#start').isDisabled(), true);
    const downloadPromise = page.waitForEvent('download');
    await page.locator('#download').click();
    const download = await downloadPromise; await download.saveAs(join(work, 'backup.json'));
    const backup = JSON.parse(await readFile(join(work, 'backup.json'), 'utf8'));
    assert.ok(!('token' in backup)); assert.ok(backup.events.length > 2000);
    await page.unroute('**/__physical');
    // Later store changes cannot mutate the sealed recording.
    await page.evaluate(() => window.__plot.store.setExpressionSource('x^2'));
    await page.locator('#save').click();
    await page.locator('#record-status').filter({ hasText: 'Збережено локально:' }).waitFor();
    const files = await readdir(artifacts); assert.equal(files.length, 1);
    const report = JSON.parse(await readFile(join(artifacts, files[0]), 'utf8'));
    assert.equal(report.build, h.head); assert.ok(!('token' in report));
    assert.equal(report.protocol, 'comprehensive-v1'); assert.equal(report.limits.durationMs, 300000);
    assert.ok(report.events.length > 2000); assert.deepEqual(report.dropped, { events: 0, states: 0, canonical:0 });
    assert.deepEqual(report.coverage, ['navigation']); assert.equal(report.setups.length, 1); assert.equal(report.setups[0].kind, 'curve');
    assert.equal(report.initialGeometry.points.length, 1); assert.ok(report.finalGeometry.curves.length > 0);
    assert.equal(report.finalGeometry.labels[0].text, 'Фізична крива');
    assert.equal(report.final.source, 'x-12'); assert.equal(report.final.history.undoDepth, 1);
    assert.equal(report.final.history.transactionActive, false);
    assert.deepEqual(report.final.viewport, before.document.viewport);
    const wheel = report.events.find(e => e.type === 'wheel');
    assert.equal(wheel.defaultPrevented, true); assert.equal(wheel.mode, 0); assert.equal(wheel.dy, -300);
    const v = wheel.before.viewport, factor = 2 ** (-300 / 600);
    const u = (wheel.x - wheel.before.rect.left) / wheel.before.rect.width;
    const w = 1 - (wheel.y - wheel.before.rect.top) / wheel.before.rect.height;
    const ax = v.xMin + u * (v.xMax - v.xMin), ay = v.yMin + w * (v.yMax - v.yMin);
    const expected = { xMin: ax + factor * (v.xMin - ax), xMax: ax + factor * (v.xMax - ax),
      yMin: ay + factor * (v.yMin - ay), yMax: ay + factor * (v.yMax - ay) };
    for (const k of Object.keys(expected)) assert.ok(Math.abs(report.final.viewport[k] - expected[k]) < 1e-10);
    assert.ok(report.events.some(e => e.type === 'keydown' && e.key === 'Escape'));
    assert.ok(report.events.some(e => e.type === 'mouseleave' && e.overBoard));
    assert.ok(report.events.some(e => e.control?.label === 'Крива x−12'));
    assert.equal(report.reason, 'operator');
    const denied = await fetch(h.origin + '/__physical', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://elsewhere.invalid' }, body: '{}' });
    assert.equal(denied.status, 403);
    assert.equal((await fetch(h.origin + '/../AGENTS.md')).status, 404);
    const excessive = await page.evaluate(async count => {
      const response = await fetch('/__physical', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
        token: document.querySelector('meta[name="physical-token"]').content,
        build: document.querySelector('meta[name="physical-build"]').content,
        schema: 'nnlab-physical-v1', events: Array(count).fill(null), states: [],
      }) }); return response.status;
    }, recordingPolicy.maxEvents + 1);
    assert.equal(excessive, 400);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('#point').click();
    await page.waitForFunction(() => document.querySelector('.plot-panel').dataset.phase === 'ready' && window.__plot.stats().points.length === 1);
    await page.locator('#preparation > summary').click();
    await page.evaluate(() => scrollTo(0, 0));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: '/tmp/nnlab-manual-preparation.png', fullPage: false });
    await page.locator('#preparation > summary').click();
    await page.locator('#observations > summary').click();
    await page.locator('.plot-board').scrollIntoViewIfNeeded();
    await page.locator('.plot-board').evaluate(el=>el.scrollIntoView({block:'start'}));
    const bar = await page.locator('#recorder-bar').boundingBox(); assert.equal(bar.y, 0);
    await page.screenshot({ path: '/tmp/nnlab-manual-narrow.png', fullPage: false });
    assert.deepEqual(errors, []);
  } finally { await browser?.close(); await h?.close(); await rm(work, { recursive: true, force: true }); }
});

test('selected duration stops an idle recording without waiting for a future input', { timeout: 90000 }, async () => {
  const artifacts = await mkdtemp(join(tmpdir(), 'nnlab-manual-timer-'));
  let h, browser;
  try {
    h = await servePhysical({ port: 0, artifacts });
    browser = await chromium.launch({ executablePath, headless: true });
    const page = await browser.newPage();
    await page.clock.install();
    await page.goto(h.origin); await identify(page);
    await page.locator('#duration').selectOption('120000');
    await page.locator('#start').click(); await recording(page);
    await page.clock.fastForward(120100);
    assert.equal(await page.locator('#stop').isDisabled(), true);
    assert.equal(await page.locator('#save').isEnabled(), true);
    await page.locator('#notes').fill('First session only');
    await page.locator('[name="coverage"][value="history"]').check();
    await page.locator('#save').click();
    await page.locator('#record-status').filter({ hasText: 'Збережено локально:' }).waitFor();
    const [name] = await readdir(artifacts), report = JSON.parse(await readFile(join(artifacts, name), 'utf8'));
    assert.equal(report.reason, 'time-limit'); assert.equal(report.limits.durationMs, 120000);
    assert.equal(report.final.history.transactionActive, false); assert.equal(report.final.source, '(8,-4)');
    assert.deepEqual(report.dropped, { events: 0, states: 0, canonical:0 });
    await page.locator('#start').click(); await recording(page);
    assert.equal(await page.locator('#notes').inputValue(), '');
    assert.equal(await page.locator('[name="coverage"][value="history"]').isChecked(), false);
    await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 88, pointerType: 'touch' })));
    await page.locator('#stop').click();
    assert.equal(await page.locator('#stop').isEnabled(), true);
    await page.clock.fastForward(120100);
    await page.locator('#save').click();
    await page.locator('#record-status').filter({ hasText: 'Збережено локально:' }).waitFor();
    const reports = await Promise.all((await readdir(artifacts)).map(async name => JSON.parse(await readFile(join(artifacts, name), 'utf8'))));
    assert.equal(reports.length, 2);
    assert.ok(reports.some(r => r.reason === 'time-limit; active-gesture; incomplete'));
  } finally { await browser?.close(); await h?.close(); await rm(artifacts, { recursive: true, force: true }); }
});


test('C1 prepared scene on real insecure LAN: recorder, canonical file/epoch/history trace and save', {timeout:90000},async()=>{
 const work=await mkdtemp(join(tmpdir(),'nnlab-c1-check-'));let h,browser;
 try{
  h=await servePhysical({host:'0.0.0.0',port:0,scene:true,artifacts:join(work,'reports')});
  const address=Object.values(networkInterfaces()).flat().find(i=>i?.family==='IPv4'&&!i.internal)?.address;assert.ok(address);
  const origin=h.origin.replace('0.0.0.0',address);browser=await chromium.launch({executablePath,headless:true});const page=await browser.newPage({viewport:{width:1366,height:900}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin);await page.locator('#record-status').filter({hasText:'Демонстрацію C1 підготовлено.'}).waitFor();await identify(page);
  assert.equal(await page.evaluate(()=>isSecureContext),false);assert.equal(await page.evaluate(()=>typeof crypto.randomUUID),'undefined');
  const prepared=await page.evaluate(()=>window.__plot.store.getSnapshot().document);assert.equal(prepared.network.inputs[0].value,2);
  await page.waitForFunction(()=>document.querySelector('[data-output-id="c1-y1"]')?.textContent==='y1 = 6');
  assert.equal(await page.locator('[data-output-id="c1-y2"]').textContent(),'y2 = 3');const geometry=await page.evaluate(()=>window.__plot.stats());assert.ok(geometry.points.some(p=>p.coordinates[0]===2&&p.coordinates[1]===4));const curve=geometry.curves.find(c=>c.itemId==='c1-curve');assert.ok(curve&&curve.x.length>1);assert.ok(curve.x.every((x,i)=>Math.abs(curve.y[i]-(2*x+1))<1e-9));
  await page.screenshot({path:'/tmp/nnlab-c1-prepared-wide.png',fullPage:false});
   const scene=await(await fetch(origin+'/c1.nnlab.json')).json();
   // The released C1 fixture predates extended-real syntax. Preserve the file
   // and check the legacy import marker as well as the rest of the document.
   assert.ok(!scene.requiredCapabilities.includes('calculator.extended-real.v1'));
   assert.deepEqual(prepared,{...scene.document,items:scene.document.items.map(item=>item.kind==='math'?{...item,legacySyntax:true}:item)});
  await page.locator('#start').click();await recording(page);assert.deepEqual(await page.evaluate(()=>window.__plot.store.getSnapshot().document),prepared);
  const input=page.getByLabel('Точне значення x1',{exact:true}).first();await reveal(input);await input.fill('4');await input.press('Enter');await page.waitForFunction(()=>document.querySelector('[data-output-id="c1-y1"]')?.textContent==='y1 = 12');
  const diagram=await page.locator('.network-svg-scroll').boundingBox();await page.mouse.move(diagram.x+diagram.width/2,diagram.y+diagram.height/2);await page.mouse.wheel(0,-600);await page.waitForFunction(()=>Number(document.querySelector('.network-svg-scroll')?.getAttribute('data-network-scale'))===2);
  const next=page.waitForEvent('download');await reveal(page.getByRole('button',{name:'Експортувати демонстрацію',exact:true,includeHidden:true}));await page.getByRole('button',{name:'Експортувати демонстрацію',exact:true}).click();const exported=await next;const buffer=await readFile(await exported.path());
  await input.fill('-1');await input.press('Enter');const picker=page.getByLabel('Файл .nnlab.json',{exact:true});
  await picker.setInputFiles({name:'C1-export.nnlab.json',mimeType:'application/json',buffer});await page.getByRole('button',{name:'Скасувати',exact:true}).click();assert.equal(await input.inputValue(),'-1');
  await picker.setInputFiles({name:'C1-export.nnlab.json',mimeType:'application/json',buffer});await page.getByRole('button',{name:'Замінити',exact:true}).click();await page.waitForFunction(()=>window.__plot.store.getSnapshot().versions.documentEpoch===2);assert.equal(await input.inputValue(),'4');
  await reveal(input);const slider=page.getByRole('slider',{name:'Слайдер x1',exact:true}).first();await slider.focus();await slider.press('ArrowLeft');assert.equal(await input.inputValue(),'3.75');await page.getByRole('button',{name:'Скасувати зміну списку',exact:true}).click();assert.equal(await input.inputValue(),'4');
  await page.locator('#stop').click();await page.locator('#notes').fill('AUTOMATED C1 PLUMBING ONLY');await page.locator('[name="coverage"][value="calculator-network-file"]').check();await page.locator('#save').click();await page.locator('#record-status').filter({hasText:'Збережено локально:'}).waitFor();
  const names=await readdir(h.artifacts);assert.equal(names.length,1);const report=JSON.parse(await readFile(join(h.artifacts,names[0]),'utf8'));assert.equal(report.build,h.head);assert.equal('token'in report,false);assert.deepEqual(report.dropped,{events:0,states:0,canonical:0});assert.equal(report.reason,'operator');
  assert.deepEqual(report.initialDemonstration.document,prepared);assert.deepEqual(report.finalDemonstration.document,JSON.parse(buffer).document);
  const traces=report.canonical.map(e=>({...e,data:JSON.parse(e.json)}));assert.ok(traces.some(e=>e.data.document.network.inputs[0].value===-1));const committed=traces.find(e=>e.epoch===2);assert.ok(committed);assert.ok(traces.some(e=>e.epoch===1&&e.json===committed.json),'import exactly restored previously exported canonical content');
  assert.ok(report.events.some(e=>e.type==='change'&&e.value?.files?.[0]?.name==='C1-export.nnlab.json'));assert.ok(report.states.some(s=>s.versions.documentEpoch===2&&s.history.transactionActive));
  assert.ok(report.events.some(e=>e.type==='wheel'&&e.overDiagram&&e.defaultPrevented));assert.ok(report.states.some(s=>s.diagram?.scale===2&&s.diagram.matrix.a===2));
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();await h?.close();await rm(work,{recursive:true,force:true});}
});
