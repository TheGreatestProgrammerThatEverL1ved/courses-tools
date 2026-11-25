import { chooseTheme } from './disclosures.mjs';
import { waitingPreview } from './plot-helpers.mjs';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { createPlotHarness, currentPlot, plotSnapshot, publication, renderedPoint, renderedGeometry,
  pointLabelGeometry, curveLabelGeometry, closeBounds } from './plot-helpers.mjs';
import { fitDiagnosticsPlugin, fitDiagnosticDestination, preserveFitFailure, fitScreenshot } from './fit-diagnostics.mjs';
import { observeFitDelivery } from './fit-delivery.mjs';

const V = { xMin: 2, xMax: 14, yMin: -12, yMax: 4 };
const historyButton = (page, redo = false) => page.locator('.expression-visibility-controls').getByRole('button',
  { name: redo ? 'Повторити останню зміну документа' : 'Скасувати останню зміну документа', exact: true });
const frame = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
const idle = page => page.waitForFunction(() => !window.__plot.store.getSnapshot().history.transactionActive);
async function nativeWheel(page, dx, dy) {
  const count = await page.evaluate(() => window.__wheel.length);
  await page.mouse.wheel(dx, dy);
  await page.waitForFunction(n => window.__wheel.length > n, count);
}
async function load(page, kind = 'point', viewport = V) {
  await page.evaluate(({ kind, viewport }) => {
    const s = window.__plot.store;
    s.replaceDocument({ ...s.getSnapshot().document, viewport, items: (s.getSnapshot().document).items.map((item, index) => index===0 ? {...item, source: kind === 'point' ? '(8,-4)' : 'x-12', pointLabel: { text: 'Wheel P', visible: true }, curveLabel: { text: 'Wheel C', visible: true }} : item) });
  }, { kind, viewport });
  await currentPlot(page, kind, 'wheel initial');
}
async function position(page) {
  await page.locator('.plot-board').scrollIntoViewIfNeeded(); await frame(page);
  const r = await page.locator('.plot-board').boundingBox();
  const x = Math.floor(r.x + r.width / 4), y = Math.floor(r.y + r.height / 4);
  await page.mouse.move(x, y); return { r, x, y };
}
// Independent ordinary-range affine formula, no production helpers.
function expected(v, r, x, y, factor) {
  const u = (x - r.x) / r.width, w = 1 - (y - r.y) / r.height;
  const ax = v.xMin + u * (v.xMax - v.xMin), ay = v.yMin + w * (v.yMax - v.yMin);
  return { xMin: ax + factor * (v.xMin - ax), xMax: ax + factor * (v.xMax - ax),
    yMin: ay + factor * (v.yMin - ay), yMax: ay + factor * (v.yMax - ay) };
}
async function labels(page, kind) {
  const p = await publication(page), stats = (await plotSnapshot(page)).stats;
  if (kind === 'point') { renderedPoint(stats, p.geometry, [8, -4], true); await pointLabelGeometry(page, 'Wheel P'); }
  else { renderedGeometry(stats, p.geometry.curves[0].result.value, p.geometry.viewport, true); await curveLabelGeometry(page, 'Wheel C', p, true); }
}
async function synthetic(page, extra = {}) {
  return page.locator('.plot-board').evaluate((host, extra) => {
    const r = host.getBoundingClientRect();
    const e = new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: r.left + r.width / 4,
      clientY: r.top + r.height / 4, deltaY: -600, ...extra });
    host.dispatchEvent(e); return e.defaultPrevented;
  }, extra);
}

test('E2.9g.3: wheel input, native default and viewport ownership', { timeout: 180000 }, async t => {
  const { artifacts, evidence, open } = await createPlotHarness(t, 'wheel-zoom', [fitDiagnosticsPlugin({ readiness: true })]);
  const scenario = (name, body) => t.test(name, async t => {
    const page = await open(t, undefined, true); fitDiagnosticDestination(page, artifacts);
    await observeFitDelivery(page); await page.reload(); await page.locator('math-field').waitFor();
    await page.evaluate(() => {
      window.__wheel = [];
      document.addEventListener('wheel', e => {
        const r = document.querySelector('.plot-board').getBoundingClientRect();
        window.__wheel.push({ trusted: e.isTrusted, prevented: e.defaultPrevented, ctrl: e.ctrlKey,
          alt: e.altKey, meta: e.metaKey, shift: e.shiftKey, at: performance.now(),
          target: e.target.tagName, overBoard: e.composedPath().some(el => el.classList?.contains('plot-board')),
          path: e.composedPath().map(el => el.tagName ?? el.constructor.name),
          x: e.clientX, y: e.clientY, dy: e.deltaY, mode: e.deltaMode, rect: { x: r.x, y: r.y, width: r.width, height: r.height },
          scale: visualViewport.scale, dpr: devicePixelRatio, scroll: scrollY });
      }, { passive: true });
    });
    try { await body(page); evidence.scenarios.push({ name, snapshot: (await plotSnapshot(page)).snapshot,
      events: await page.evaluate(() => window.__wheel) }); }
    catch (error) { evidence.failures??=[];evidence.failures.push({name,events:await page.evaluate(()=>window.__wheel)});await preserveFitFailure(page, name, error); }
  });

  await scenario('native wheel burst/frozen anchor/hover focus, Ctrl, one Undo/Redo, current point/curve and both labels', async page => {
    for (const kind of ['point', 'curve']) {
      await load(page, kind); await page.locator('math-field').focus();
      const active = await page.evaluateHandle(() => document.activeElement);
      const { r, x, y } = await position(page);
      const count=await page.evaluate(()=>window.__wheel.length);
      // Deliver the native burst without observation round trips between input
      // events; a delayed second gesture is not a frozen-anchor fixture.
      await page.mouse.wheel(0,-300); await page.mouse.move(x+12,y+9); await page.mouse.wheel(0,-300);
      await page.waitForFunction(n=>window.__wheel.length>=n+2,count);
      await idle(page); await currentPlot(page, kind, 'wheel burst');
      assert.equal(await page.evaluate(el => document.activeElement === el, active), true); await active.dispose();
      const events = await page.evaluate(() => window.__wheel.slice(-2));
      assert.ok(events[1].at-events[0].at<180,JSON.stringify(events));
      assert.ok(events.every(e => e.trusted && e.prevented && e.mode === 0));
      const after = (await plotSnapshot(page)).snapshot;
      closeBounds(after.document.viewport, expected(V, r, events[0].x, events[0].y, .5));
      assert.deepEqual(after.history, { undoDepth: 1, redoDepth: 0, transactionActive: false }); await labels(page, kind);
      await historyButton(page).click(); await currentPlot(page, kind, 'wheel Undo'); closeBounds((await plotSnapshot(page)).snapshot.document.viewport, V);
      await historyButton(page, true).click(); await currentPlot(page, kind, 'wheel Redo'); await labels(page, kind);
      const start = (await plotSnapshot(page)).snapshot.document.viewport, p = await position(page);
      await page.keyboard.down('Control'); await nativeWheel(page, 0, 600); await page.keyboard.up('Control');
      await idle(page); await currentPlot(page, kind, 'Ctrl wheel');
      const e = await page.evaluate(() => window.__wheel.at(-1)); assert.ok(e.ctrl && e.trusted && e.prevented);
      closeBounds((await plotSnapshot(page)).snapshot.document.viewport, expected(start, p.r, e.x, e.y, 2)); await labels(page, kind);
    }
  });

  await scenario('native scroll/default: plane, outside, controls, MathLive, excluded modifiers and lock', async page => {
    await page.setViewportSize({ width: 390, height: 844 }); await load(page); await position(page);
    const startScroll = await page.evaluate(() => scrollY), before = (await plotSnapshot(page)).snapshot;
    await nativeWheel(page, 0, 100); await idle(page); await currentPlot(page, 'point', 'native prevented scroll');
    assert.equal(await page.evaluate(() => scrollY), startScroll);
    assert.ok(await page.evaluate(() => window.__wheel.at(-1).prevented));
    for (const [key, modifier] of [['Alt', 'alt'], ['Meta', 'meta'], ['Shift', 'shift']]) {
      const { r } = await position(page), s = (await plotSnapshot(page)).snapshot;
      const { xMin, xMax, yMin, yMax } = s.document.viewport;
      // Shift near an axis is now an explicit zoom mode. Place the negative
      // control well outside either 12px zone at the current, zoomed viewport.
      const axisX = r.width * (-xMin / (xMax - xMin)), axisY = r.height * (yMax / (yMax - yMin));
      const away = (axis, extent) => [.2 * extent, .8 * extent].sort((a, b) => Math.abs(b - axis) - Math.abs(a - axis))[0];
      const x = away(axisX, r.width), y = away(axisY, r.height);
      assert.ok(Math.abs(x - axisX) > 20 && Math.abs(y - axisY) > 20);
      await page.mouse.move(Math.round(r.x + x), Math.round(r.y + y));
      await page.keyboard.down(key); await nativeWheel(page, 0, -40); await page.keyboard.up(key); await frame(page);
      const event = await page.evaluate(() => window.__wheel.at(-1));
      assert.ok(event.trusted && event.overBoard && event[modifier], JSON.stringify(event));
      assert.equal(event.prevented, false);
      assert.deepEqual((await plotSnapshot(page)).snapshot, s);
    }
    for (const selector of ['.plot-lock', 'math-field', '.item-toolbar']) {
      const target = page.locator(selector).first(); await target.scrollIntoViewIfNeeded();
      const r = await target.boundingBox(); await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
      const s = (await plotSnapshot(page)).snapshot;
      await nativeWheel(page, 0, 60); await frame(page);
      assert.equal(await page.evaluate(() => window.__wheel.at(-1).prevented), false);
      assert.deepEqual((await plotSnapshot(page)).snapshot, s);
    }
    await position(page); await page.evaluate(() => document.querySelector('.plot-lock').click());
    const scroll = await page.evaluate(() => scrollY), locked = (await plotSnapshot(page)).snapshot;
    await nativeWheel(page, 0, 120);
    await page.waitForFunction(y => scrollY !== y, scroll);
    assert.equal(await page.evaluate(() => window.__wheel.at(-1).prevented), false);
    assert.deepEqual((await plotSnapshot(page)).snapshot, locked);
    await position(page); await page.keyboard.down('Control'); await nativeWheel(page, 0, -100); await page.keyboard.up('Control');
    await frame(page); assert.equal(await page.evaluate(() => window.__wheel.at(-1).prevented), false);
    assert.deepEqual((await plotSnapshot(page)).snapshot, locked);
    assert.equal(before.history.undoDepth, 0);
  });

  await scenario('native active burst → outside target → actual page scroll preserves zoom and one Undo/Redo', async page => {
    await page.setViewportSize({ width: 390, height: 844 });
    const start = { xMin: -10, xMax: 10, yMin: -10, yMax: 10 };
    for (const [kind, atEdge] of [['point', false], ['curve', false], ['point', true]]) {
      // The long calculator list precedes the narrow plot. Keep the true
      // scrolling regression narrow; the page-edge control uses desktop layout.
      await page.setViewportSize(atEdge?{width:1366,height:768}:{width:390,height:844});
      await page.evaluate(() => window.scrollTo(0, 0)); await frame(page);
      await load(page, kind, start);
      if (kind === 'point') {
        await page.evaluate(() => window.__plot.store.setExpressionSource('(2,4)'));
        await currentPlot(page, kind, 'reviewer source');
      }
      const { r } = await position(page);
      const x = Math.floor(r.x + r.width / 2), y = Math.floor(r.y + r.height / 2);
      await page.mouse.move(x, y);
      const before = (await plotSnapshot(page)).snapshot;
      const scrolling = await page.evaluate(() => ({ y: scrollY, max: document.documentElement.scrollHeight - innerHeight }));
      // A page-edge wheel alone leaves the rect unchanged and did not
      // reproduce the old bug. Keep that control case distinct from real scroll.
      if (atEdge) assert.equal(scrolling.y, 0);
      else assert.ok(scrolling.max - scrolling.y >= 100, JSON.stringify(scrolling));
      await nativeWheel(page, 0, -300);
      await page.waitForFunction(rev => {
        const s = window.__plot.store.getSnapshot(); return s.versions.viewportRevision > rev && s.history.transactionActive;
      }, before.versions.viewportRevision);
      const preview = (await plotSnapshot(page)).snapshot;
      const first = await page.evaluate(() => window.__wheel.at(-1));
      const wanted = expected(start, first.rect, first.x, first.y, 1 / Math.sqrt(2));
      closeBounds(preview.document.viewport, wanted); assert.equal(preview.history.undoDepth, 0);
      await page.mouse.move(2, y); await nativeWheel(page, 0, atEdge ? -100 : 100);
      const second = await page.evaluate(() => window.__wheel.at(-1));
      assert.ok(first.trusted && first.overBoard && first.prevented, JSON.stringify(first));
      assert.ok(second.trusted && !second.overBoard && !second.prevented, JSON.stringify(second));
      assert.ok(second.at - first.at < 180, JSON.stringify({ first, second }));
      if (!atEdge) await page.waitForFunction(old => scrollY > old, scrolling.y);
      await idle(page); await frame(page);
      const after = (await plotSnapshot(page)).snapshot, scroll = await page.evaluate(() => scrollY);
      if (atEdge) assert.equal(scroll, scrolling.y);
      evidence.scenarios.push({ atEdge, name: 'outside transition', kind, first, second, scrolling, scroll, preview, after, wanted });
      // Diagnostic evidence is emitted before the assertion so the unmodified
      // production regression records its rollback rather than just a timeout.
      t.diagnostic(JSON.stringify({ kind, atEdge, gap: second.at - first.at, scrollBefore: scrolling.y, scrollAfter: scroll,
        preview: preview.document.viewport, after: after.document.viewport, history: after.history }));
      closeBounds(after.document.viewport, wanted);
      assert.deepEqual(after.history, { undoDepth: 1, redoDepth: 0, transactionActive: false });
      await currentPlot(page, kind, 'outside scroll accepted');
      const checkLabels = async () => {
        if (kind === 'point') { const p = await publication(page); renderedPoint((await plotSnapshot(page)).stats, p.geometry, [2, 4], true); await pointLabelGeometry(page, 'Wheel P'); }
        else await labels(page, kind);
      };
      await checkLabels();
      await historyButton(page).click(); await currentPlot(page, kind, 'outside scroll Undo');
      closeBounds((await plotSnapshot(page)).snapshot.document.viewport, start); await checkLabels();
      await historyButton(page, true).click(); await currentPlot(page, kind, 'outside scroll Redo');
      closeBounds((await plotSnapshot(page)).snapshot.document.viewport, wanted); await checkLabels();
    }
  });

  await scenario('synthetic modes/invalid/noncancelable, roundtrip redo, source rollback, numerical alert and foreign transaction', async page => {
    await load(page); const p = await position(page);
    for (const extra of [{ deltaMode: 1, deltaY: -37.5 }, { deltaMode: 2, deltaY: -600 / Math.floor(p.r.height) }]) {
      assert.equal(await synthetic(page, extra), true); await idle(page); await currentPlot(page, 'point', 'synthetic mode');
      const e = await page.evaluate(() => window.__wheel.at(-1));
      closeBounds((await plotSnapshot(page)).snapshot.document.viewport, expected(V, p.r, e.x, e.y, .5));
      await historyButton(page).click(); await currentPlot(page, 'point', 'synthetic undo');
      // Undo moved the real pointer onto a control. Return it to the plane;
      // fabricated inside coordinates alone no longer authorize wheel input.
      await position(page);
    }
    await synthetic(page); await frame(page); await synthetic(page, { deltaY: 600 }); await idle(page);
    assert.equal((await plotSnapshot(page)).snapshot.history.redoDepth, 1);
    await synthetic(page); await frame(page);
    await page.evaluate(() => window.__plot.store.setExpressionSource('(8,-3)'));
    assert.equal(await synthetic(page, { cancelable: false }), false); await frame(page);
    let s = (await plotSnapshot(page)).snapshot; closeBounds(s.document.viewport, V);
    assert.equal(s.document.items.find(i => i.kind === 'math').source, '(8,-3)'); assert.equal(s.history.redoDepth, 1);
    // A new modifier class starts immediately; invalid input rolls back its preview.
    await synthetic(page, { ctrlKey: true }); await frame(page);
    assert.equal(await synthetic(page, { ctrlKey: true, deltaMode: 99 }), true);
    s = (await plotSnapshot(page)).snapshot; closeBounds(s.document.viewport, V);
    assert.equal(s.history.redoDepth, 1); await page.locator('.plot-pan-error[role=alert]').waitFor();
    await synthetic(page, { ctrlKey: true }); assert.deepEqual((await plotSnapshot(page)).snapshot, s);
    await page.evaluate(() => window.__plot.store.beginTransaction()); const foreign = (await plotSnapshot(page)).snapshot;
    assert.equal(await synthetic(page), false); await frame(page); assert.deepEqual((await plotSnapshot(page)).snapshot, foreign);
    await page.evaluate(() => window.__plot.store.cancelTransaction());
    // First invalid candidate never publishes transaction/revisions/requests.
    await load(page); await position(page); const first = await plotSnapshot(page);
    assert.equal(await synthetic(page, { deltaY: 1e308 }), true); await frame(page);
    const after = await plotSnapshot(page); assert.deepEqual(after.snapshot, first.snapshot); assert.equal(after.requests, first.requests);
  });

  await scenario('native Escape/lock suppression, pending geometry and held stale fit cannot regain ownership', async page => {
    for (const action of ['Escape', 'lock']) {
      await load(page); await position(page); const before = (await plotSnapshot(page)).snapshot;
      await nativeWheel(page, 0, -300); await page.waitForFunction(() => window.__plot.store.getSnapshot().versions.viewportRevision > 0);
      if (action === 'Escape') await page.keyboard.press('Escape');
      else await page.evaluate(() => document.querySelector('.plot-lock').click());
      const s = (await plotSnapshot(page)).snapshot; closeBounds(s.document.viewport, V); assert.deepEqual(s.history, before.history);
      if (action === 'lock') await page.evaluate(() => document.querySelector('.plot-lock').click());
      await nativeWheel(page, 0, -300); await frame(page); assert.deepEqual((await plotSnapshot(page)).snapshot, s);
    }
    await load(page, 'curve', { xMin: -2, xMax: 2, yMin: -50, yMax: 50 });
    await page.waitForFunction(() => document.querySelector('.plot-curve-fit button').getAttribute('aria-disabled') === 'false');
    await page.evaluate(() => { window.__fitWire.hold = true; });
    await page.getByRole('button', { name: 'Підлаштувати Y до кривої на поточному X', exact: true }).click();
    await page.waitForFunction(() => window.__fitWire.held.length > 0);
    // Move into graph before enabling held sampling (separate Worker path).
    await position(page); const before = (await plotSnapshot(page)).snapshot;
    await page.evaluate(() => { window.__hold = true; });
    await nativeWheel(page, 0, -300);
    assert.equal(await page.evaluate(() => window.__fitTrace.read().sessions.find(s => !s.disposed).fit.state.status), 'cancelled');
    await page.waitForFunction(rev => window.__plot.store.getSnapshot().versions.viewportRevision > rev, before.versions.viewportRevision);
    await waitingPreview(page, 'curve');
    await page.keyboard.press('Escape'); const cancelled = (await plotSnapshot(page)).snapshot;
    closeBounds(cancelled.document.viewport, before.document.viewport); assert.deepEqual(cancelled.history, before.history);
    await page.waitForFunction(() => window.__delayed.length > 0);
    await page.evaluate(() => { window.__hold = false; const old = window.__delayed.splice(0); old.forEach(cb => cb()); old.forEach(cb => cb());
      window.__fitWire.release(); window.__fitWire.duplicate(); });
    await currentPlot(page, 'curve', 'held wheel cancelled');
    assert.deepEqual((await plotSnapshot(page)).snapshot, cancelled); await labels(page, 'curve');
  });

  await scenario('accepted wheel screenshots point/curve × themes × desktop/narrow; dispose/remount', async page => {
    for (const kind of ['point', 'curve']) for (const theme of ['light', 'dark']) for (const width of [1366, 390]) {
      await chooseTheme(page,theme);
      await page.setViewportSize({ width, height: width === 390 ? 844 : 768 }); await load(page, kind);
      const { r } = await position(page); await nativeWheel(page, 0, -600); await idle(page); await currentPlot(page, kind, 'wheel visual');
      const e = await page.evaluate(() => window.__wheel.at(-1));
      closeBounds((await plotSnapshot(page)).snapshot.document.viewport, expected(V, r, e.x, e.y, .5)); await labels(page, kind);
      await fitScreenshot(page, { path: join(artifacts, `${kind}-${theme}-${width}.png`) });
    }
    const before = (await plotSnapshot(page)).snapshot; await position(page); await nativeWheel(page, 0, -100);
    await page.waitForFunction(() => window.__plot.store.getSnapshot().history.transactionActive);
    await page.evaluate(() => window.__plot.unmount());
    assert.deepEqual((await plotSnapshot(page)).snapshot.document, before.document);
    assert.equal((await plotSnapshot(page)).stats.active, 0);
    await page.evaluate(() => window.__plot.mount()); await currentPlot(page, 'curve', 'wheel remount');
    const s = (await plotSnapshot(page)).snapshot; await position(page); await nativeWheel(page, 0, 600); await idle(page);
    await currentPlot(page, 'curve', 'new wheel owner');
    assert.equal((await plotSnapshot(page)).snapshot.history.undoDepth, s.history.undoDepth + 1); await labels(page, 'curve');
  });
});
