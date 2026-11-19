import { chooseTheme, tabToControl } from './disclosures.mjs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pngPixels } from './painted-frame.mjs';
import { waitingPreview } from './plot-helpers.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPlotHarness, currentPlot, plotSnapshot, publication, pointLabelGeometry, curveLabelGeometry } from './plot-helpers.mjs';

const frame = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));

// The instruction belongs to the fixed notice, outside every plotted pixel.
async function hintLayout(page) {
  const layout = await page.evaluate(() => {
    const rect = el => { const r=el.getBoundingClientRect(); return {x:r.x,y:r.y,width:r.width,height:r.height}; };
    const hint=document.querySelector('.plot-wheel-hint'), board=document.querySelector('.plot-board');
    const notice=document.querySelector('.plot-notice'), panel=hint.closest('.panel');
    const style=getComputedStyle(hint), stats=window.__plot.stats();
    return { hint:rect(hint), board:rect(board), notice:rect(notice), extent:[stats.width,stats.height],
      text:hint.closest('.plot-help').textContent, outside:!hint.closest('.plot-surface') && notice.contains(hint),
      visible:style.display!=='none' && style.visibility==='visible' && Number(style.opacity)>0,
      font:parseFloat(style.fontSize), color:style.color, background:getComputedStyle(panel).backgroundColor,
      hintOverflow:hint.scrollWidth>hint.clientWidth+1 || hint.scrollHeight>hint.clientHeight+1,
      noticeOverflow:notice.scrollWidth>notice.clientWidth+1,
      pageOverflow:document.documentElement.scrollWidth>innerWidth,
      description:document.getElementById(board.getAttribute('aria-describedby'))?.textContent,
      controls:[...notice.querySelectorAll('button')].map(rect).filter(r=>r.width>0 && r.height>0) };
  });
  assert.ok(layout.outside && layout.visible); assert.ok(layout.font>=12);
  assert.match(layout.text,/Ctrl\+коліщатко/); assert.match(layout.text,/два — масштаб/);
  assert.match(layout.description,/Tab/); assert.match(layout.description,/Escape/);
  assert.ok(layout.hint.y>=layout.board.y+layout.board.height, 'hint must not cover geometry or labels');
  assert.ok(!layout.hintOverflow && !layout.noticeOverflow && !layout.pageOverflow, 'no clipped instructions or horizontal overflow');
  for (const r of [layout.hint,...layout.controls]) {
    assert.ok(r.x>=layout.notice.x && r.x+r.width<=layout.notice.x+layout.notice.width+1);
    assert.ok(r.y>=layout.notice.y && r.y+r.height<=layout.notice.y+layout.notice.height+1, 'instructions and controls fit the fixed notice');
  }
  const luminance=color=>color.match(/[\d.]+/g).slice(0,3).map(n=>Number(n)/255)
    .map(n=>n<=0.04045?n/12.92:((n+0.055)/1.055)**2.4).reduce((sum,n,i)=>sum+n*[0.2126,0.7152,0.0722][i],0);
  const a=luminance(layout.color),b=luminance(layout.background);
  assert.ok((Math.max(a,b)+0.05)/(Math.min(a,b)+0.05)>=4.5,'readable instruction contrast');
  return layout;
}

test('E2.7c preview: held real Worker, painted viewport frames and accepted swap', { timeout: 90000 }, async t => {
  const { open, evidence, artifacts } = await createPlotHarness(t, 'plot-preview');
  for (const narrow of [false, true]) for (const theme of ['light','dark']) for (const kind of ['point', 'curve']) await t.test(`${kind}-${narrow ? 'narrow' : 'desktop'}-${theme}`, async t => {
    const page = await open(t, undefined, true);
    if (narrow) {
      await page.setViewportSize({ width:390,height:844 });
    }
    await chooseTheme(page,theme);
    await page.evaluate(({ kind, narrow }) => {
      const s = window.__plot.store;
      s.replaceDocument({ ...s.getSnapshot().document, viewport: { xMin: -10, xMax: 10, yMin: -10, yMax: 10 }, items: (s.getSnapshot().document).items.map((item, index) => index===0 ? {...item, source: kind === 'point' ? '(2,4)' : 'x', pointLabel: { text: 'Preview P', visible: true }, curveLabel: { text: 'Preview C', visible: true }, pointStyle: { ...s.getSnapshot().document.items.find(i => i.kind === 'math').pointStyle, color: '#d81b60' }, curveStyle: { ...s.getSnapshot().document.items.find(i => i.kind === 'math').curveStyle, color: '#d81b60', width: 4 }} : item) });
    }, { kind, narrow });
    await currentPlot(page, kind, 'preview baseline');
    await page.locator('.plot-board').scrollIntoViewIfNeeded();
    const origin = await publication(page);
    const baselineLayout = await hintLayout(page);
    await page.evaluate(() => {
      window.__hintResizes=0; window.__hintObserver=new ResizeObserver(()=>window.__hintResizes++);
      window.__hintObserver.observe(document.querySelector('.plot-board'));
    });
    await frame(page);
    const baselineResizes=await page.evaluate(()=>window.__hintResizes);
    const cdp = await page.context().newCDPSession(page);
    await page.evaluate(() => {
      window.__previewFrames = []; window.__probeLive = true;
      const probe = () => {
        if (!window.__probeLive) return;
        const panel = document.querySelector('.plot-panel'), stats = window.__plot.stats();
        window.__previewFrames.push({ phase: panel.dataset.phase, mode: panel.dataset.geometry,
          origin: panel.dataset.previewOrigin, count: stats.points.length + stats.curves.length,
          width: stats.width, height: stats.height, surface: (() => { const r = panel.querySelector('.plot-surface').getBoundingClientRect(); return {x:r.x,y:r.y}; })(),
          box: stats.box, point: stats.points[0]?.screen, curve: stats.curves.map(c => ({ x: c.x, y: c.y, screen: c.screen })),
          labels: [...document.querySelectorAll('.plot-point-label,.plot-curve-label')].map(el => {
            const r = el.getBoundingClientRect(); return { text: el.textContent, x: r.x, y: r.y, width:r.width, height:r.height }; }) });
        requestAnimationFrame(probe);
      };
      requestAnimationFrame(probe);
    });
    async function painted(name) {
      const before = await plotSnapshot(page);
      const info = await page.evaluate(({ kind, narrow }) => {
        const host = document.querySelector('.plot-board').getBoundingClientRect(), s = window.__plot.store.getSnapshot();
        const stats = window.__plot.stats(), v = s.document.viewport, p = kind === 'point' ? [2,4] : [4,4];
        const label = document.querySelector(kind === 'point' ? '.plot-point-label' : '.plot-curve-label');
        const r = label.getBoundingClientRect();
        return { x: host.x + (p[0]-v.xMin)/(v.xMax-v.xMin)*stats.width,
          y: host.y + (v.yMax-p[1])/(v.yMax-v.yMin)*stats.height,
          label: { x:r.x,y:r.y,width:r.width,height:r.height }, rgb: getComputedStyle(label).color.match(/\d+/g).slice(0,3).map(Number) };
      }, { kind, narrow });
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
      const png = Buffer.from(data, 'base64'), pixels = pngPixels(png);
      await writeFile(join(artifacts, `${kind}-${narrow ? 'narrow' : 'desktop'}-${theme}-${name}.png`), png);
      assert.ok(pixels.matches({ x:info.x-5,y:info.y-5,width:10,height:10 }, [216,27,96]) >= 4, `geometry is painted at independently expected screen coordinates ${JSON.stringify({info,width:pixels.width,height:pixels.height})}`);
      assert.ok(pixels.matches(info.label, info.rgb, 35) >= 3, 'label text is painted');
      const after = await plotSnapshot(page); assert.deepEqual(after.snapshot, before.snapshot, 'screenshot must not mutate viewport/extent');
      assert.equal(after.stats.width, before.stats.width); assert.equal(after.stats.height, before.stats.height);
      const layout=await hintLayout(page);
      assert.deepEqual(layout.extent,baselineLayout.extent);
      assert.equal(layout.notice.height,baselineLayout.notice.height);
      assert.equal(await page.evaluate(()=>window.__hintResizes),baselineResizes,'phase and hint must not resize/cancel the renderer');
      return { name, info, layout, mode: await page.locator('.plot-panel').getAttribute('data-geometry') };
    }
    await page.evaluate(() => {
      window.__hold = true;
      window.__plot.store.dispatch({ type: 'set-viewport', viewport: { xMin: -5, xMax: 5, yMin: -5, yMax: 5 } });
    });
    await page.waitForFunction(() => window.__delayed.length > 0);
    const shots = [];
    for (let i = 0; i < 3; i++) {
      await frame(page);
      const now = await plotSnapshot(page);
      assert.equal(await page.locator('.plot-panel').getAttribute('data-phase'), 'waiting');
      assert.ok(now.stats.points.length + now.stats.curves.length > 0, 'viewport-only waiting must retain visible numeric geometry');
      assert.equal(await page.locator(kind === 'point' ? '.plot-point-label' : '.plot-curve-label').count(), 1);
      await waitingPreview(page, kind, origin);
      shots.push(await painted(`waiting-${i}`));
      if (i < 2) await page.evaluate(i => window.__plot.store.dispatch({ type: 'set-viewport',
        viewport: i === 0 ? { xMin:-6,xMax:6,yMin:-6,yMax:6 } : { xMin:-4.5,xMax:5.5,yMin:-4.5,yMax:5.5 } }), i);
    }
    await page.evaluate(() => { window.__hold = false; window.__delayed.splice(0).forEach(deliver => deliver()); });
    await currentPlot(page, kind, 'preview accepted swap');
    if (kind === 'point') await pointLabelGeometry(page, 'Preview P'); else await curveLabelGeometry(page, 'Preview C');
    shots.push(await painted('accepted-swap'));
    const frames = await page.evaluate(() => { window.__probeLive = false; return window.__previewFrames; });
    assert.ok(frames.some(f => f.phase === 'waiting') && frames.some(f => f.phase === 'ready'));
    assert.ok(frames.every(f => f.count > 0 && f.labels.length === 1), 'every observed frame, including accepted swap, contains geometry and label');
    assert.ok(frames.filter(f => f.mode === 'preview').every(f => f.origin === origin.requestId));
    for (const f of frames) {
      const [xMin,yMax,xMax,yMin] = f.box;
      const screen = ([x,y]) => [(x-xMin)/(xMax-xMin)*f.width,(yMax-y)/(yMax-yMin)*f.height];
      let anchor, gap;
      if (kind === 'point') {
        anchor = screen([2,4]); gap = 12;
        anchor.forEach((n,i) => assert.ok(Math.abs(n-f.point[i]) < 1e-7, 'every frame has the correct point projection'));
      } else {
        for (const c of f.curve) for (let i=0;i<c.x.length;i++) screen([c.x[i],c.y[i]])
          .forEach((n,j) => assert.ok(Math.abs(n-c.screen[i][j]) < 1e-7, 'every frame has the correct chord projection'));
        const first=f.curve[0].screen;
        anchor=[(first[0][0]+first[1][0])/2,(first[0][1]+first[1][1])/2]; gap=8;
      }
      const label=f.labels[0], x=label.x-f.surface.x,y=label.y-f.surface.y;
      assert.ok(Math.abs((anchor[0]>f.width/2 ? anchor[0]-x-label.width : x-anchor[0])-gap)<1, 'every frame has the correct label X');
      assert.ok(Math.abs((anchor[1]>f.height/2 ? anchor[1]-y-label.height : y-anchor[1])-gap)<1, 'every frame has the correct label Y');
    }
    await page.evaluate(() => window.__delayed.splice(0).forEach(deliver => { deliver(); deliver(); }));
    await frame(page);
    await page.evaluate(()=>window.__hintObserver.disconnect());
    const acceptedSnapshot=(await plotSnapshot(page)).snapshot;
    await page.locator('.plot-notice').scrollIntoViewIfNeeded();
    const instructions=await hintLayout(page);
    const capture=await cdp.send('Page.captureScreenshot',{format:'png',fromSurface:true});
    await writeFile(join(artifacts,`${kind}-${narrow ? 'narrow' : 'desktop'}-${theme}-instructions.png`),Buffer.from(capture.data,'base64'));
    assert.deepEqual((await plotSnapshot(page)).snapshot,acceptedSnapshot,'reading instructions does not mutate graph state');
    evidence.scenarios.push({ kind, narrow, theme, origin, shots, frames, instructions, accepted: await publication(page) });
  });
  for (const fence of ['source-return', 'extent-return']) await t.test(`hard fence ${fence} with saved real replies`, async t => {
    const page = await open(t, undefined, true);
    await page.evaluate(() => {
      const store = window.__plot.store;
      store.replaceDocument({ ...store.getSnapshot().document, viewport: { xMin:-10,xMax:10,yMin:-10,yMax:10 }, items: (store.getSnapshot().document).items.map((item, index) => index===0 ? {...item, source: '(2,4)', pointLabel: { text:'Fence P',visible:true }} : item) });
    });
    await currentPlot(page, 'point', 'hard fence origin');
    await page.evaluate(() => {
      window.__hold = true;
      window.__plot.store.dispatch({ type:'set-viewport',viewport:{ xMin:-5,xMax:5,yMin:-5,yMax:5 } });
    });
    await page.waitForFunction(() => window.__delayed.length > 0);
    await waitingPreview(page, 'point');
    await page.evaluate(() => { window.__savedPreviewReplies = window.__delayed.splice(0); });
    if (fence === 'extent-return') {
      await page.setViewportSize({ width:1200,height:768 });
      await page.waitForFunction(() => window.__plot.layoutCurrent()
        && window.__plot.stats().width === Math.floor(document.querySelector('.plot-board').getBoundingClientRect().width));
      await page.setViewportSize({ width:1366,height:768 });
      await page.waitForFunction(() => window.__plot.layoutCurrent()
        && window.__plot.stats().width === Math.floor(document.querySelector('.plot-board').getBoundingClientRect().width));
    } else await page.evaluate(() => {
      window.__plot.store.setExpressionSource('(3,5)');
      window.__plot.store.setExpressionSource('(2,4)');
      if (window.__plot.stats().points.length) throw new Error('hard fence failed to clear synchronously');
    });
    await frame(page);
    assert.equal((await plotSnapshot(page)).stats.points.length, 0);
    assert.equal(await page.locator('.plot-point-label').count(), 0);
    await page.evaluate(() => window.__savedPreviewReplies.forEach(deliver => { deliver(); deliver(); }));
    await frame(page);
    assert.equal((await plotSnapshot(page)).stats.points.length, 0);
    assert.equal(await page.locator('.plot-point-label').count(), 0);
    await page.waitForFunction(() => window.__delayed.length > 0);
    await page.evaluate(() => { window.__hold=false; window.__delayed.splice(0).forEach(deliver => deliver()); });
    await currentPlot(page,'point',`fresh after ${fence}`); await pointLabelGeometry(page,'Fence P');
    assert.equal(await page.locator('.plot-panel').getAttribute('data-geometry'),'accepted');
    const accepted = await plotSnapshot(page);
    await page.evaluate(() => window.__savedPreviewReplies.forEach(deliver => deliver())); await frame(page);
    assert.deepEqual(await plotSnapshot(page), accepted, 'stale delivery changes only observed raw traffic, never current renderer/store');
    await pointLabelGeometry(page,'Fence P');
    evidence.scenarios.push({ fence, final:await plotSnapshot(page) });
  });

});

test('E2.7c hint input: visibility keeps live pan; notice wheel and touch retain native defaults', { timeout: 90000 }, async t => {
    const {open,evidence}=await createPlotHarness(t,'plot-hint-input');
    const page=await open(t,undefined,true); await page.setViewportSize({width:390,height:844});
    await page.evaluate(()=>{
      const store=window.__plot.store;
      store.replaceDocument({ ...store.getSnapshot().document, viewport:{xMin:-10,xMax:10,yMin:-10,yMax:10}, items: (store.getSnapshot().document).items.map((item, index) => index===0 ? {...item, source: '(2,4)', pointLabel: {text:'Native P',visible:true}} : item) });
    });
    await currentPlot(page,'point','hint native baseline');
    await page.locator('.plot-wheel-hint').scrollIntoViewIfNeeded();
    await hintLayout(page);
    const box=await page.locator('.plot-board').boundingBox();
    await page.evaluate(()=>{window.__hold=true;});
    await page.mouse.move(box.x+box.width/2,box.y+box.height/2); await page.mouse.down();
    await page.mouse.move(box.x+box.width/2+20,box.y+box.height/2+10);
    await page.waitForFunction(()=>window.__plot.store.getSnapshot().history.transactionActive && window.__delayed.length>0);
    const before=await plotSnapshot(page);
    for (const hidden of [true,false]) {
      await page.locator('.plot-wheel-hint').evaluate((hint,hidden)=>{hint.style.visibility=hidden?'hidden':'visible';},hidden); await frame(page);
      assert.deepEqual(await plotSnapshot(page),before,'hint appearance cannot resize, cancel, mutate history or submit');
    }
    await page.mouse.up();
    await page.evaluate(()=>{window.__hold=false;window.__delayed.splice(0).forEach(deliver=>deliver());});
    await currentPlot(page,'point','hint pan committed');
    assert.equal((await plotSnapshot(page)).snapshot.history.undoDepth,1);
    await page.locator('.plot-board').focus(); await page.keyboard.press('Tab');
    await tabToControl(page,page.locator('.plot-lock'));assert.equal(await page.locator('.plot-lock').evaluate(el=>el===document.activeElement),true);
    assert.ok(await page.locator('.plot-lock').evaluate(el=>parseFloat(getComputedStyle(el).outlineWidth)>=2));
    await page.keyboard.press('Tab');await page.keyboard.press('Tab');
    assert.equal(await page.getByRole('button',{name:'Збільшити масштаб',exact:true}).evaluate(el=>el===document.activeElement),true);
    // Scroll the hint into view BEFORE the burst; no rect change during ownership.
    await page.locator('.plot-wheel-hint').scrollIntoViewIfNeeded();
    const b=await page.locator('.plot-board').boundingBox(),h=await page.locator('.plot-wheel-hint').boundingBox();
    await page.mouse.move(b.x+b.width/2,b.y+b.height/2); await page.mouse.wheel(0,-120);
    await page.waitForFunction(()=>window.__plot.store.getSnapshot().history.transactionActive);
    await page.mouse.move(h.x+h.width/2,h.y+h.height/2);
    await page.waitForFunction(()=>!window.__plot.store.getSnapshot().history.transactionActive);
    await currentPlot(page,'point','hint leave commits wheel');
    const committed=(await plotSnapshot(page)).snapshot;
    assert.equal(committed.history.undoDepth,2);
    await page.evaluate(()=>{
      window.__hintWheel=[];
      document.addEventListener('wheel',e=>window.__hintWheel.push({prevented:e.defaultPrevented, target:e.target.className, x:e.clientX,y:e.clientY,
        hint:e.composedPath().includes(document.querySelector('.plot-wheel-hint'))}),{passive:true});
    });
    const scroll=await page.evaluate(()=>scrollY); await page.mouse.wheel(0,120);
    await page.waitForFunction(old=>scrollY>old,scroll);
    assert.deepEqual((await plotSnapshot(page)).snapshot,committed);
    const outsideEvents=await page.evaluate(()=>window.__hintWheel);
    assert.ok(outsideEvents.length>0 && outsideEvents.every(e=>!e.prevented),JSON.stringify(outsideEvents));
    evidence.scenarios.push({name:'hint-after-active-wheel',committed,outsideEvents});
    // Independently test direct native scrolling over the hint on a fresh page.
    const direct=await open(t,undefined,true); await direct.setViewportSize({width:390,height:844});
    await direct.evaluate(()=>window.__plot.store.setExpressionSource('(2,4)'));
    await currentPlot(direct,'point','direct hint baseline');
    await direct.locator('.plot-wheel-hint').scrollIntoViewIfNeeded();
    const hint=await direct.locator('.plot-wheel-hint').boundingBox();
    const directBefore=(await plotSnapshot(direct)).snapshot;
    await direct.evaluate(()=>{
      window.__hintWheel=[];
      document.addEventListener('wheel',e=>window.__hintWheel.push({prevented:e.defaultPrevented,target:e.target.className,x:e.clientX,y:e.clientY,
        hint:e.composedPath().includes(document.querySelector('.plot-wheel-hint')),
        notice:e.composedPath().includes(document.querySelector('.plot-notice')),
        board:e.composedPath().includes(document.querySelector('.plot-board'))}),{passive:true});
    });
    await direct.mouse.move(hint.x+hint.width/2,hint.y+hint.height/2);
    const hit=await direct.evaluate(()=>{
      const r=document.querySelector('.plot-wheel-hint').getBoundingClientRect();
      return {rect:{x:r.x,y:r.y,width:r.width,height:r.height},at:document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.className,
        pointer:getComputedStyle(document.querySelector('.plot-wheel-hint')).pointerEvents,scrollY};
    });
    assert.equal(hit.at,'plot-wheel-hint','pointer is physically over the instruction before native wheel');
    evidence.scenarios.push({name:'hint-direct-hit',hit});
    // At the top edge, upward wheel proves the notice target without a
    // compositor scroll changing hit-testing before main-thread delivery.
    await frame(direct);await direct.mouse.wheel(0,-1);
    await direct.waitForFunction(()=>window.__hintWheel.length>0);
    const noticeEvents=await direct.evaluate(()=>window.__hintWheel);
    assert.ok(noticeEvents.some(e=>e.notice&&!e.board&&!e.prevented),JSON.stringify(noticeEvents));
    const directScroll=await direct.evaluate(()=>scrollY); await direct.mouse.wheel(0,120);
    await direct.waitForFunction(old=>scrollY>old,directScroll);
    assert.deepEqual((await plotSnapshot(direct)).snapshot,directBefore);
    const directEvents=await direct.evaluate(()=>window.__hintWheel);
    assert.ok(directEvents.every(e=>!e.prevented),JSON.stringify({hint,hit,directEvents}));
    evidence.scenarios.push({name:'hint-direct-wheel',directEvents});
    // A native touch beginning on the relocated instruction belongs to the page.
    await direct.locator('.plot-wheel-hint').scrollIntoViewIfNeeded();
    const touchHint=await direct.locator('.plot-wheel-hint').boundingBox();
    const cdp=await direct.context().newCDPSession(direct);
    await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true});
    const startScroll=await direct.evaluate(()=>scrollY),x=touchHint.x+touchHint.width/2,y=touchHint.y+touchHint.height/2;
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]});
    for(let i=1;i<=6;i++) await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y-i*12,id:1}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await direct.waitForFunction(old=>scrollY>old,startScroll);
    assert.deepEqual((await plotSnapshot(direct)).snapshot,directBefore);
    evidence.scenarios.push({name:'hint-native-input',committed,directBefore});
});
