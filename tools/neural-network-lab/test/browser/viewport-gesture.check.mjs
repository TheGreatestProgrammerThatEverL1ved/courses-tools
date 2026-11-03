import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { createPlotHarness, currentPlot, plotSnapshot, publication, renderedPoint,
  pointLabelGeometry, curveLabelGeometry, beginPan, closeBounds, panBounds } from './plot-helpers.mjs';
import { fitDiagnosticsPlugin, fitDiagnosticDestination, preserveFitFailure, fitScreenshot } from './fit-diagnostics.mjs';
import { observeFitDelivery } from './fit-delivery.mjs';

const defaults = { xMin: -10, xMax: 10, yMin: -10, yMax: 10 };
const frame = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
const undo = page => page.locator('.expression-visibility-controls').getByRole('button', { name: 'Скасувати останню зміну документа', exact: true });
const redo = page => page.locator('.expression-visibility-controls').getByRole('button', { name: 'Повторити останню зміну документа', exact: true });
const fit = page => page.getByRole('button', { name: 'Підлаштувати Y до кривої на поточному X', exact: true });
async function labels(page, kind) {
  if (kind === 'point') {
    const p = await publication(page); renderedPoint((await plotSnapshot(page)).stats, p.geometry, [2, 4], true);
    await pointLabelGeometry(page, 'Жест P'); assert.equal(await page.locator('.plot-curve-label').count(), 0);
  } else {
    await curveLabelGeometry(page, 'Жест C', undefined, true); assert.equal(await page.locator('.plot-point-label').count(), 0);
  }
}
async function document(page, source, viewport = defaults) {
  await page.evaluate(({ source, viewport }) => {
    const s = window.__plot.store;
    s.replaceDocument({ ...s.getSnapshot().document, viewport, items: (s.getSnapshot().document).items.map((item, index) => index===0 ? {...item, source: source, pointLabel: { text: 'Жест P', visible: true }, curveLabel: { text: 'Жест C', visible: true }} : item) });
  }, { source, viewport });
}

test('E2.9g.2: production mouse lifecycle and cancelled held real fit delivery', { timeout: 180000 }, async t => {
  const { artifacts, evidence, open } = await createPlotHarness(t, 'viewport-gesture', [fitDiagnosticsPlugin({ readiness: true })]);
  const scenario = (name, body) => t.test(name, async t => {
    const page = await open(t); fitDiagnosticDestination(page, artifacts);
    await observeFitDelivery(page); await page.reload(); await page.locator('math-field').waitFor();
    try { await body(page); evidence.scenarios.push({ name, snapshot: (await plotSnapshot(page)).snapshot }); }
    catch (error) { await preserveFitFailure(page, name, error); }
  });

  await scenario('native mouse final up, one Undo/Redo, click/roundtrip redo, Escape/lock and current geometry/both labels', async page => {
    for (const kind of ['point', 'curve']) {
      await document(page, kind === 'point' ? '(2,4)' : 'x'); await currentPlot(page, kind, 'initial gesture');
      const before = await plotSnapshot(page), accepted = await publication(page), drag = await beginPan(page);
      await page.mouse.move(drag.x + 17, drag.y + 9);
      await page.waitForFunction(() => window.__plot.store.getSnapshot().versions.viewportRevision > 0);
      await page.mouse.move(drag.x + 51, drag.y + 23); await page.mouse.up();
      await currentPlot(page, kind, 'final up');
      const after = (await plotSnapshot(page)).snapshot;
      closeBounds(after.document.viewport, panBounds(accepted.geometry.viewport, 51, 23));
      assert.deepEqual(after.history, { undoDepth: 1, redoDepth: 0, transactionActive: false });
      await labels(page, kind);
      await undo(page).click(); await currentPlot(page, kind, 'undo');
      closeBounds((await plotSnapshot(page)).snapshot.document.viewport, before.snapshot.document.viewport);
      await labels(page, kind);
      const click = await beginPan(page); await page.mouse.up();
      const roundtrip = await beginPan(page); await page.mouse.move(roundtrip.x + 20, roundtrip.y + 12);
      await page.mouse.move(roundtrip.x, roundtrip.y); await page.mouse.up(); await currentPlot(page, kind, 'no-op');
      assert.equal((await plotSnapshot(page)).snapshot.history.redoDepth, 1);
      assert.ok(click); await redo(page).click(); await currentPlot(page, kind, 'redo');
      closeBounds((await plotSnapshot(page)).snapshot.document.viewport, after.document.viewport); await labels(page, kind);
      for (const reason of ['Escape', 'lock']) {
        const saved = (await plotSnapshot(page)).snapshot, d = await beginPan(page);
        await page.mouse.move(d.x + 20, d.y + 10);
        await page.waitForFunction(revision => window.__plot.store.getSnapshot().versions.viewportRevision > revision, saved.versions.viewportRevision);
        if (reason === 'Escape') await page.keyboard.press('Escape');
        else await page.evaluate(() => document.querySelector('.plot-lock').click());
        const cancelled = (await plotSnapshot(page)).snapshot;
        assert.deepEqual(cancelled.document, saved.document); assert.deepEqual(cancelled.history, saved.history);
        assert.equal(await page.locator('.plot-board').getAttribute('data-panning'), null);
        if (reason === 'lock') await page.evaluate(() => document.querySelector('.plot-lock').click());
        await page.mouse.move(d.x + 60, d.y + 30); await page.mouse.up(); await currentPlot(page, kind, reason);
        assert.deepEqual((await plotSnapshot(page)).snapshot, cancelled); await labels(page, kind);
      }
    }
  });

  await scenario('held NativeWorker fit-result → begin before first revision → cancel → release/duplicate; no fit resurrection', async page => {
    for (const preview of [false, true]) {
      await document(page, '2x+1', { xMin: -2, xMax: 2, yMin: -50, yMax: 50 });
      await currentPlot(page, 'curve', 'before held fit'); await labels(page, 'curve');
      await page.waitForFunction(() => document.querySelector('.plot-curve-fit button').getAttribute('aria-disabled') === 'false');
      const before = await plotSnapshot(page);
      await page.evaluate(() => { window.__fitWire.hold = true; });
      await fit(page).click(); await page.waitForFunction(() => window.__fitWire.held.length > 0);
      const start = await beginPan(page), began = (await plotSnapshot(page)).snapshot;
      assert.equal(await page.locator('.plot-curve-fit').getAttribute('data-status'), 'cancelled');
      assert.equal(began.history.transactionActive, true);
      assert.deepEqual(began.document, before.snapshot.document); assert.deepEqual(began.versions, before.snapshot.versions);
      const worker = await page.evaluate(() => window.__fitWire.records.at(-1));
      assert.equal(worker.terminated, true); assert.equal(worker.listeners, 0);
      if (preview) {
        await page.mouse.move(start.x + 25, start.y + 10);
        await page.waitForFunction(revision => window.__plot.store.getSnapshot().versions.viewportRevision > revision, began.versions.viewportRevision);
      }
      await page.keyboard.press('Escape'); await page.mouse.up(); await currentPlot(page, 'curve', 'cancel held fit gesture');
      const cancelled = await plotSnapshot(page);
      assert.deepEqual(cancelled.snapshot.document, before.snapshot.document);
      assert.deepEqual(cancelled.snapshot.history, before.snapshot.history); await labels(page, 'curve');
      await page.evaluate(() => { window.__fitWire.release(); window.__fitWire.duplicate(); }); await frame(page);
      assert.deepEqual((await plotSnapshot(page)).snapshot, cancelled.snapshot);
      assert.deepEqual((await plotSnapshot(page)).stats, cancelled.stats);
      assert.equal((await plotSnapshot(page)).requests, cancelled.requests); await labels(page, 'curve');
    }
  });

  await scenario('accepted point/curve after gesture in light/dark desktop/narrow; dispose/remount cleanup', async page => {
    for (const [kind, theme, width, height] of [['point', 'light', 1366, 768], ['curve', 'dark', 1366, 768],
      ['point', 'dark', 390, 844], ['curve', 'light', 390, 844]]) {
      await page.getByRole('combobox', { name: 'Тема', exact: true }).selectOption(theme);
      await page.setViewportSize({ width, height }); await document(page, kind === 'point' ? '(2,4)' : 'x');
      await currentPlot(page, kind, 'visual before pan');
      // Narrow layout scroll must settle before recording the gesture rect.
      await page.locator('.plot-board').scrollIntoViewIfNeeded();
      const d = await beginPan(page); await page.mouse.move(d.x + 10, d.y + 5); await page.mouse.up();
      await currentPlot(page, kind, 'visual accepted'); assert.equal((await plotSnapshot(page)).snapshot.history.undoDepth, 1);
      await labels(page, kind); await fitScreenshot(page, { path: join(artifacts, `${kind}-${theme}-${width}.png`) });
    }
    const before = (await plotSnapshot(page)).snapshot, d = await beginPan(page);
    await page.mouse.move(d.x + 20, d.y + 10);
    await page.waitForFunction(revision => window.__plot.store.getSnapshot().versions.viewportRevision > revision, before.versions.viewportRevision);
    await page.evaluate(() => window.__plot.unmount());
    assert.deepEqual((await plotSnapshot(page)).snapshot.document, before.document);
    assert.equal((await plotSnapshot(page)).snapshot.history.transactionActive, false);
    assert.equal((await plotSnapshot(page)).stats.active, 0);
    assert.equal(await page.evaluate(() => window.__workerTraffic.filter(w => !w.terminated).length), 0);
    await page.mouse.up(); await page.evaluate(() => window.__plot.mount()); await currentPlot(page, 'curve', 'remount');
    await labels(page, 'curve');
  });
});
