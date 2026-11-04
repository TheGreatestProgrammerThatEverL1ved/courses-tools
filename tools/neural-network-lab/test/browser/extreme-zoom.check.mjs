import { chooseTheme } from './disclosures.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { join } from 'node:path';
import { pngPixels } from './painted-frame.mjs';
import { createPlotHarness, input, publication, plotSnapshot, currentPlot } from './plot-helpers.mjs';

const bounds = n => ({ xMin: -n, xMax: n, yMin: -n, yMax: n });
const frame = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
const setView = (page, viewport) => page.evaluate(viewport => window.__plot.store.dispatch({ type: 'set-viewport', viewport }), viewport);

// A renderer loop blocks browser timers and Playwright's in-page predicates.
// This watchdog runs in Node and closes this isolated browser on expiry.
async function guarded(browser, body) {
  let timer;
  try {
    return await Promise.race([body(), new Promise((_, reject) => {
      timer = setTimeout(() => { reject(new Error('External renderer watchdog (15 s)')); void browser.close(); }, 15000);
    })]);
  } finally { clearTimeout(timer); }
}

// Unlike currentPlot, a valid partial nonlinear result may contain only gaps.
async function settled(page) {
  await page.waitForFunction(() => {
    const s = window.__plot.store.getSnapshot(), panel = document.querySelector('.plot-panel');
    const result = window.__workerTraffic.flatMap(w => w.responses).filter(m => m.type === 'result' && m.geometry).at(-1);
    return ['ready', 'partial', 'domain'].includes(panel.dataset.phase)
      && result?.geometry.curves[0].source === s.document.items.find(i => i.kind === 'math').source
      && Object.keys(s.versions).every(k => s.versions[k] === result[k])
      && Object.keys(s.document.viewport).every(k => s.document.viewport[k] === result.geometry.viewport[k]);
  });
  await frame(page);
}

function geometry(snapshot, result) {
  const { stats, snapshot: s } = snapshot, v = result.geometry.viewport;
  const value = result.geometry.curves[0].result;
  assert.equal(value.ok, true);
  for (const axis of stats.axes) { assert.ok(Number.isFinite(axis.delta) && axis.delta > 0); assert.ok(axis.ticks > 0 && axis.ticks < 2048, JSON.stringify({v,axes:stats.axes})); }
  const want = [v.xMin, v.yMax, v.xMax, v.yMin];
  stats.box.forEach((n, i) => assert.ok(Math.abs((n - want[i]) / (v.xMax - v.xMin)) < 1e-14));
  assert.deepEqual(s.document.viewport, { xMin:v.xMin, xMax:v.xMax, yMin:v.yMin, yMax:v.yMax });
  const screen = ([x,y]) => [(x-v.xMin)/(v.xMax-v.xMin)*v.width, (v.yMax-y)/(v.yMax-v.yMin)*v.height];
  const check = (actual, point) => actual.forEach((n,i) => assert.ok(Number.isFinite(n) && Math.abs(n-screen(point)[i]) <= .5, `${actual} vs ${screen(point)}`));
  if (value.value.kind === 'point') {
    assert.equal(stats.points.length,1); check(stats.points[0].screen, value.value.coordinates);
  } else {
    const g=value.value;
    if (s.document.items.find(i => i.kind === 'math').source==='x') for(const segment of g.segments) for(const [x,y] of segment) assert.equal(y,x);
    assert.deepEqual(stats.curves.map(c=>c.x.map((x,i)=>[x,c.y[i]])),g.segments);
    for (const c of stats.curves) c.screen.forEach((p,i)=>check(p,[c.x[i],c.y[i]]));
    for (const gap of g.gaps) for(const seg of g.segments) assert.ok(seg.at(-1)[0] <= gap.xMin || seg[0][0] >= gap.xMax, 'no bridge across a gap');
    assert.ok(g.stats.evaluations <= 20000 && g.stats.vertices <= 8192 && g.stats.depth <= 24);
  }
  return { source:s.document.items.find(i => i.kind === 'math').source, viewport:s.document.viewport, axes:stats.axes,
    status:value.value.status ?? 'point', diagnostics:value.value.diagnostics ?? [], gaps:value.value.gaps?.length ?? 0 };
}

test('E2.7c extreme zoom: valid bounds, real wheel and recovery', { timeout:180000 }, async t => {
  const { open, browser, evidence, artifacts } = await createPlotHarness(t, 'extreme-zoom');
  const page = await open(t, undefined, true);
  // This exact first case hung before the fix, with a finite valid span 2e155.
  await input(page, '(2,4)'); await currentPlot(page,'point','initial');
  await guarded(browser,async()=>{ await setView(page,bounds(1e155)); await settled(page); });
  evidence.scenarios.push(geometry(await plotSnapshot(page),await publication(page)));
  for (const source of ['(2,4)', 'x', 'x^2']) await t.test(`direct bounds ${source}`,async()=> {
    await input(page,source);
    for (const scale of [1e150,1e153,1e154,1.3e154,1.4e154,1e155,1e160,1e164,1e300,8e307]) {
      await guarded(browser,async()=>{ await setView(page,bounds(scale)); await settled(page); });
      evidence.scenarios.push(geometry(await plotSnapshot(page),await publication(page)));
    }
    await page.getByRole('button',{name:'Початковий вид',exact:true}).click(); await settled(page);
    assert.deepEqual((await plotSnapshot(page)).snapshot.document.viewport,bounds(10));
  });
  for (const source of ['(2,4)', 'x', 'x^2']) await t.test(`native wheel crosses failure boundary: ${source}`, async()=>guarded(browser,async()=>{
    await page.evaluate(({source,viewport})=>{
      const s=window.__plot.store;
      s.replaceDocument({ ...s.getSnapshot().document, viewport, items: (s.getSnapshot().document).items.map((item, index) => index===0 ? {...item, source: source} : item) });
      window.__extremeWheel=[];
      window.addEventListener('wheel',e=>window.__extremeWheel.push({trusted:e.isTrusted,prevented:e.defaultPrevented,x:e.clientX,y:e.clientY,dy:e.deltaY}),{once:true});
    },{source,viewport:bounds(1e154)});
    await settled(page);
    const r=await page.locator('.plot-board').boundingBox();
    await page.mouse.move(r.x+r.width/2,r.y+r.height/2);
    await page.mouse.wheel(0,600);
    await page.waitForFunction(()=>window.__extremeWheel.length===1 && !window.__plot.store.getSnapshot().history.transactionActive);
    await settled(page);
    const after=await plotSnapshot(page), e=await page.evaluate(()=>window.__extremeWheel[0]);
    assert.ok(e.trusted && e.prevented); assert.equal(e.dy,600);
    // Independent affine reference using the actual delivered CSS coordinates.
    const ax=-1e154+(e.x-r.x)/r.width*2e154, ay=1e154-(e.y-r.y)/r.height*2e154;
    const expected={xMin:-2e154-ax,xMax:2e154-ax,yMin:-2e154-ay,yMax:2e154-ay};
    for(const key of Object.keys(expected)) assert.ok(Math.abs((after.snapshot.document.viewport[key]-expected[key])/2e154)<1e-14);
    assert.deepEqual(after.snapshot.history,{undoDepth:1,redoDepth:0,transactionActive:false});
    evidence.scenarios.push({...geometry(after,await publication(page)),route:'native-wheel',event:e});
    await page.evaluate(()=>window.__plot.store.undo()); await settled(page);
    assert.deepEqual((await plotSnapshot(page)).snapshot.document.viewport,bounds(1e154));
    await page.evaluate(()=>window.__plot.store.redo()); await settled(page);
    assert.deepEqual((await plotSnapshot(page)).snapshot.document.viewport,after.snapshot.document.viewport);
    await page.getByRole('button',{name:'Початковий вид',exact:true}).click(); await settled(page);
    assert.equal((await plotSnapshot(page)).snapshot.document.items.find(i => i.kind === 'math').source,source);
    assert.deepEqual((await plotSnapshot(page)).snapshot.document.viewport,bounds(10));
  }));

  await t.test('invalid first candidate and invalid continuation preserve source/history with full rollback',async()=>guarded(browser,async()=>{
    await page.evaluate(viewport=>{
      const s=window.__plot.store; s.replaceDocument({ ...s.getSnapshot().document, viewport, items: (s.getSnapshot().document).items.map((item, index) => index===0 ? {...item, source: '(2,4)'} : item) });
    },bounds(8e307)); await settled(page);
    const r=await page.locator('.plot-board').boundingBox(); await page.mouse.move(r.x+r.width/2,r.y+r.height/2);
    const before=(await plotSnapshot(page)).snapshot;
    await page.mouse.wheel(0,600); await page.locator('.plot-pan-error').waitFor();
    assert.deepEqual((await plotSnapshot(page)).snapshot,before,'invalid first candidate must not begin/write');
    // Remount ends the previous controller suppression; no time-based retry.
    await page.evaluate(()=>{window.__plot.unmount();window.__plot.mount();}); await page.locator('math-field').waitFor();
    await page.evaluate(viewport=>{
      const s=window.__plot.store; s.replaceDocument({ ...s.getSnapshot().document, viewport, items: (s.getSnapshot().document).items.map((item, index) => index===0 ? {...item, source: '(2,4)'} : item) });
    },bounds(3e307)); await settled(page);
    const r2=await page.locator('.plot-board').boundingBox(); await page.mouse.move(r2.x+r2.width/2,r2.y+r2.height/2);
    const result=await page.evaluate(async()=>{
      const host=document.querySelector('.plot-board'),r=host.getBoundingClientRect(),s=window.__plot.store;
      const wheel=()=>{const e=new WheelEvent('wheel',{bubbles:true,cancelable:true,deltaY:600,clientX:r.x+r.width/2,clientY:r.y+r.height/2});host.dispatchEvent(e);return e.defaultPrevented;};
      const first=wheel(); await new Promise(requestAnimationFrame);
      const preview=s.getSnapshot(); s.setExpressionSource('(3,5)'); const second=wheel();
      return {first,second,preview,after:s.getSnapshot()};
    });
    assert.ok(result.first && result.second && result.preview.history.transactionActive);
    assert.ok(result.preview.document.viewport.xMax>5e307);
    assert.deepEqual(result.after.document.viewport,bounds(3e307));
    assert.equal(result.after.document.items.find(i => i.kind === 'math').source,'(3,5)');
    assert.deepEqual(result.after.history,{undoDepth:0,redoDepth:0,transactionActive:false});
    assert.ok(result.after.versions.viewportRevision>result.preview.versions.viewportRevision);
    await settled(page); geometry(await plotSnapshot(page),await publication(page));
    await page.getByRole('button',{name:'Початковий вид',exact:true}).click(); await settled(page);
  }));

  await t.test('held extreme reply, preview/Fit separation, source fence, gaps and cleanup',async()=>guarded(browser,async()=>{
    await input(page,'x'); await setView(page,bounds(1e154)); await settled(page);
    await page.evaluate(()=>{window.__hold=true;}); await setView(page,bounds(1e155));
    await page.waitForFunction(()=>window.__delayed.length>0); await frame(page);
    assert.equal(await page.locator('.plot-panel').getAttribute('data-geometry'),'preview');
    assert.equal(await page.locator('.plot-panel').getAttribute('data-phase'),'waiting');
    assert.equal(await page.getByRole('button',{name:'Підлаштувати вид до точки',exact:true}).getAttribute('aria-disabled'),'true');
    assert.ok((await plotSnapshot(page)).stats.curves.length>0);
    assert.equal(await page.getByRole('button',{name:'Підлаштувати Y до кривої на поточному X',exact:true}).getAttribute('aria-disabled'),'true');
    const waiting=(await plotSnapshot(page)).snapshot;
    // Deliberately activate the aria-disabled control to check its execution guard.
    await page.getByRole('button',{name:'Підлаштувати Y до кривої на поточному X',exact:true}).evaluate(button=>button.click());
    assert.deepEqual((await plotSnapshot(page)).snapshot,waiting);
    await page.evaluate(()=>{window.__oldExtremeReplies=window.__delayed.splice(0);window.__plot.store.setExpressionSource('1/x');});
    await page.getByRole('button',{name:'Початковий вид',exact:true}).click();
    await page.evaluate(()=>window.__oldExtremeReplies.forEach(deliver=>{deliver();deliver();})); await frame(page);
    assert.equal((await plotSnapshot(page)).stats.curves.length,0,'stale reply must not resurrect source');
    assert.equal(await page.locator('.plot-panel').getAttribute('data-geometry'),'empty');
    await page.waitForFunction(()=>window.__delayed.length>0);
    await page.evaluate(()=>{window.__hold=false;window.__delayed.splice(0).forEach(deliver=>deliver());});
    await settled(page);
    const now=await plotSnapshot(page),p=await publication(page);
    geometry(now,p); assert.ok(p.geometry.curves[0].result.value.gaps.some(g=>g.xMin<=0 && g.xMax>=0));
    await page.evaluate(()=>window.__oldExtremeReplies.forEach(deliver=>deliver())); await frame(page);
    assert.deepEqual(await plotSnapshot(page),now);
  }));

  await page.evaluate(()=>{window.__plot.unmount();window.__plot.mount();}); await page.locator('math-field').waitFor();
  for(const theme of ['light','dark']) for(const source of ['(2,4)','x']) await t.test(`painted extreme ${source} ${theme}`,async()=>guarded(browser,async()=>{
    await chooseTheme(page,theme);
    await page.evaluate(({source,viewport})=>{
      const s=window.__plot.store; s.replaceDocument({ ...s.getSnapshot().document, viewport, items: (s.getSnapshot().document).items.map((item, index) => index===0 ? {...item, source: source, pointStyle: {...s.getSnapshot().document.items.find(i => i.kind === 'math').pointStyle,color:'#d81b60'}, curveStyle: {...s.getSnapshot().document.items.find(i => i.kind === 'math').curveStyle,color:'#d81b60',width:4}} : item) });
    },{source,viewport:bounds(1e155)}); await settled(page);
    const snap=await plotSnapshot(page), r=await page.locator('.plot-board').boundingBox();
    const x=r.x+snap.stats.width*(source==='x'?.75:.5),y=r.y+snap.stats.height*(source==='x'?.25:.5);
    const png=await page.screenshot({path:join(artifacts,`extreme-${theme}-${source==='x'?'curve':'point'}.png`)});
    assert.ok(pngPixels(png).matches({x:x-5,y:y-5,width:10,height:10},[216,27,96])>=4,'actual geometry is painted');
  }));
  await page.evaluate(()=>{window.__hold=true;}); await setView(page,bounds(1e156));
  await page.waitForFunction(()=>window.__delayed.length>0);
  await page.evaluate(()=>{window.__plot.unmount();window.__delayed.splice(0).forEach(deliver=>{deliver();deliver();});});
  await page.waitForFunction(()=>window.__plot.stats().active===0 && window.__workerTraffic.every(w=>w.terminated));
  assert.equal((await plotSnapshot(page)).stats.created,(await plotSnapshot(page)).stats.freed);

});
