import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pngPixels } from './painted-frame.mjs';
import { waitingPreview } from './plot-helpers.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPlotHarness, currentPlot, plotSnapshot, publication, pointLabelGeometry, curveLabelGeometry } from './plot-helpers.mjs';

const frame = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));

test('E2.7c preview: held real Worker, painted viewport frames and accepted swap', { timeout: 90000 }, async t => {
  const { open, evidence, artifacts } = await createPlotHarness(t, 'plot-preview');
  for (const narrow of [false, true]) for (const kind of ['point', 'curve']) await t.test(`${kind}-${narrow ? 'narrow-dark' : 'desktop-light'}`, async t => {
    const page = await open(t, undefined, true);
    if (narrow) {
      await page.setViewportSize({ width:390,height:844 });
      await page.getByRole('combobox', { name:'Тема',exact:true }).selectOption('dark');
    }
    await page.evaluate(({ kind, narrow }) => {
      const s = window.__plot.store;
      s.replaceDocument({ ...s.getSnapshot().document, // Keep the pixel witness below the existing multi-line wheel hint on narrow screens.
      expressionSource: kind === 'point' ? narrow ? '(2,1)' : '(2,4)' : 'x',
        viewport: { xMin: -10, xMax: 10, yMin: -10, yMax: 10 },
        pointLabel: { text: 'Preview P', visible: true }, curveLabel: { text: 'Preview C', visible: true },
        pointStyle: { ...s.getSnapshot().document.pointStyle, color: '#d81b60' },
        curveStyle: { ...s.getSnapshot().document.curveStyle, color: '#d81b60', width: 4 } });
    }, { kind, narrow });
    await currentPlot(page, kind, 'preview baseline');
    await page.locator('.plot-board').scrollIntoViewIfNeeded();
    const origin = await publication(page);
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
        const stats = window.__plot.stats(), v = s.document.viewport, p = kind === 'point' ? narrow ? [2,1] : [2,4] : [1,1];
        const label = document.querySelector(kind === 'point' ? '.plot-point-label' : '.plot-curve-label');
        const r = label.getBoundingClientRect();
        return { x: host.x + (p[0]-v.xMin)/(v.xMax-v.xMin)*stats.width,
          y: host.y + (v.yMax-p[1])/(v.yMax-v.yMin)*stats.height,
          label: { x:r.x,y:r.y,width:r.width,height:r.height }, rgb: getComputedStyle(label).color.match(/\d+/g).slice(0,3).map(Number) };
      }, { kind, narrow });
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
      const png = Buffer.from(data, 'base64'), pixels = pngPixels(png);
      await writeFile(join(artifacts, `${kind}-${narrow ? 'narrow-dark' : 'desktop-light'}-${name}.png`), png);
      assert.ok(pixels.matches({ x:info.x-5,y:info.y-5,width:10,height:10 }, [216,27,96]) >= 4, `geometry is painted at independently expected screen coordinates ${JSON.stringify({info,width:pixels.width,height:pixels.height})}`);
      assert.ok(pixels.matches(info.label, info.rgb, 35) >= 3, 'label text is painted');
      const after = await plotSnapshot(page); assert.deepEqual(after.snapshot, before.snapshot, 'screenshot must not mutate viewport/extent');
      assert.equal(after.stats.width, before.stats.width); assert.equal(after.stats.height, before.stats.height);
      return { name, info, mode: await page.locator('.plot-panel').getAttribute('data-geometry') };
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
        anchor = screen(narrow ? [2,1] : [2,4]); gap = 12;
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
    evidence.scenarios.push({ kind, narrow, origin, shots, frames, accepted: await publication(page) });
  });
  for (const fence of ['source-return', 'extent-return']) await t.test(`hard fence ${fence} with saved real replies`, async t => {
    const page = await open(t, undefined, true);
    await page.evaluate(() => {
      const store = window.__plot.store;
      store.replaceDocument({ ...store.getSnapshot().document, expressionSource: '(2,4)',
        viewport: { xMin:-10,xMax:10,yMin:-10,yMax:10 }, pointLabel: { text:'Fence P',visible:true } });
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
