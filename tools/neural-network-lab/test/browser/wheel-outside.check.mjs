import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPlotHarness, currentPlot, plotSnapshot, closeBounds, pointLabelGeometry, curveLabelGeometry } from './plot-helpers.mjs';

const V = { xMin: 2, xMax: 14, yMin: -12, yMax: 4 };
const frame = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
const history = (page, redo = false) => page.locator('.expression-visibility-controls').getByRole('button',
  { name: redo ? 'Повторити останню зміну документа' : 'Скасувати останню зміну документа', exact: true });
// Independent affine expectation; do not import production transform helpers.
function zoom(v, r, x, y, factor) {
  const ax = v.xMin + (x - r.left) / r.width * (v.xMax - v.xMin);
  const ay = v.yMax - (y - r.top) / r.height * (v.yMax - v.yMin);
  return { xMin: ax + (v.xMin - ax) * factor, xMax: ax + (v.xMax - ax) * factor,
    yMin: ay + (v.yMin - ay) * factor, yMax: ay + (v.yMax - ay) * factor };
}

test('E2.9g.3 queued outside input: real leave, old host delivery, native scroll and re-entry', { timeout: 90000 }, async t => {
  const { evidence, open } = await createPlotHarness(t, 'wheel-outside');
  for (const kind of ['point', 'curve']) await t.test(kind, async t => {
    const page = await open(t); await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(({ kind, viewport }) => {
      const s = window.__plot.store;
      s.replaceDocument({ ...s.getSnapshot().document, viewport, items: (s.getSnapshot().document).items.map((item, index) => index===0 ? {...item, source: kind === 'point' ? '(8,-4)' : 'x-12', pointLabel: { text: 'Outside P', visible: true }, curveLabel: { text: 'Outside C', visible: true }} : item) });
    }, { kind, viewport: V });
    await currentPlot(page, kind, 'outside initial');
    await page.locator('.plot-board').scrollIntoViewIfNeeded(); await frame(page);
    const r = await page.locator('.plot-board').boundingBox();
    const x = Math.floor(r.x + r.width / 4), y = Math.floor(r.y + r.height / 2);
    await page.mouse.move(x, y);
    await page.evaluate(({ x, y }) => {
      const host = document.querySelector('.plot-board'), store = window.__plot.store;
      const rect = host.getBoundingClientRect();
      // This object exists BEFORE leave. dispatchEvent controls delivery only;
      // pointer departure, outside wheel and scrolling below are native input.
      window.__queuedOutsideWheel = new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: x, clientY: y, deltaY: -600 });
      window.__outside = { rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height }, events: [] };
      document.addEventListener('wheel', e => window.__outside.events.push({ trusted: e.isTrusted, prevented: e.defaultPrevented,
        overBoard: e.composedPath().includes(host), active: store.getSnapshot().history.transactionActive, at: performance.now() }), { passive: true });
    }, { x, y });
    await page.mouse.wheel(0, -600);
    await page.waitForFunction(() => window.__plot.store.getSnapshot().versions.viewportRevision > 0
      && window.__plot.store.getSnapshot().history.transactionActive);
    await page.evaluate(() => {
      const host = document.querySelector('.plot-board'), store = window.__plot.store;
      // Register AFTER the controller's per-burst leave listener, so delivery
      // follows its commit, not a microtask checkpoint between native listeners.
      host.addEventListener('mouseleave', e => {
        const committed = store.getSnapshot(), hovered = host.matches(':hover');
        const queued = window.__queuedOutsideWheel;
        host.dispatchEvent(queued);
        Object.assign(window.__outside, { leaveTrusted: e.isTrusted, leaveAt: performance.now(), hovered,
          queuedPrevented: queued.defaultPrevented, committed, late: store.getSnapshot() });
      }, { once: true, passive: true });
    });
    await page.mouse.move(2, y);
    const beforeScroll = await page.evaluate(() => scrollY);
    await page.mouse.wheel(0, 100);
    await page.waitForFunction(old => scrollY > old, beforeScroll);
    await page.waitForFunction(() => !window.__plot.store.getSnapshot().history.transactionActive);
    const data = await page.evaluate(() => window.__outside), after = (await plotSnapshot(page)).snapshot;
    const scroll = await page.evaluate(() => ({ y: scrollY, top: document.querySelector('.plot-board').getBoundingClientRect().top }));
    evidence.scenarios.push({ kind, data, after, beforeScroll, scroll });
    assert.ok(data.leaveTrusted); assert.equal(data.hovered, false);
    const first = data.events.find(e => e.trusted && e.overBoard);
    assert.ok(first?.prevented); assert.ok(data.leaveAt - first.at < 180, JSON.stringify(data));
    const outside = data.events.find(e => e.trusted && !e.overBoard);
    assert.ok(outside && !outside.prevented); assert.ok(scroll.y > beforeScroll); assert.notEqual(scroll.top, data.rect.top);
    assert.equal(data.queuedPrevented, false, JSON.stringify({ kind, data, after }));
    assert.equal(outside.active, false); assert.deepEqual(data.late, data.committed);
    assert.deepEqual(after, data.committed);
    closeBounds(after.document.viewport, zoom(V, data.rect, x, y, .5));
    assert.deepEqual(after.history, { undoDepth: 1, redoDepth: 0, transactionActive: false });
    const labels = async () => kind === 'point' ? pointLabelGeometry(page, 'Outside P') : curveLabelGeometry(page, 'Outside C', undefined, true);
    await currentPlot(page, kind, 'outside scroll accepted'); await labels();
    await history(page).click(); await currentPlot(page, kind, 'outside Undo');
    assert.deepEqual((await plotSnapshot(page)).snapshot.document.viewport, V); await labels();
    await history(page, true).click(); await currentPlot(page, kind, 'outside Redo');
    assert.deepEqual((await plotSnapshot(page)).snapshot.document.viewport, after.document.viewport); await labels();
    // Return through genuine browser hover, then accept a NEW native wheel.
    await page.locator('.plot-board').scrollIntoViewIfNeeded(); await frame(page);
    const next = await page.locator('.plot-board').boundingBox();
    const nx = Math.floor(next.x + next.width / 4), ny = Math.floor(next.y + next.height / 2);
    await page.mouse.move(nx, ny);
    assert.equal(await page.locator('.plot-board').evaluate(host => host.matches(':hover')), true);
    await page.mouse.wheel(0, 600);
    await page.waitForFunction(() => window.__plot.store.getSnapshot().history.transactionActive);
    await page.waitForFunction(() => !window.__plot.store.getSnapshot().history.transactionActive);
    const fresh = (await plotSnapshot(page)).snapshot;
    closeBounds(fresh.document.viewport, zoom(after.document.viewport, { left: next.x, top: next.y, ...next }, nx, ny, 2));
    assert.deepEqual(fresh.history, { undoDepth: 2, redoDepth: 0, transactionActive: false });
    await currentPlot(page, kind, 're-entry accepted'); await labels();
    for (const wanted of [after.document.viewport, V]) {
      await history(page).click(); await currentPlot(page, kind, 're-entry Undo');
      assert.deepEqual((await plotSnapshot(page)).snapshot.document.viewport, wanted); await labels();
    }
    for (const wanted of [after.document.viewport, fresh.document.viewport]) {
      await history(page, true).click(); await currentPlot(page, kind, 're-entry Redo');
      assert.deepEqual((await plotSnapshot(page)).snapshot.document.viewport, wanted); await labels();
    }
  });
});
