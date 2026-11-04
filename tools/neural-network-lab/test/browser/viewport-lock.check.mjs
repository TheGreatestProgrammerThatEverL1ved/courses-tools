import assert from 'node:assert/strict';
import { join } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { test } from 'node:test';
import { createPlotHarness, input, finish, currentPlot, plotSnapshot, publication,
  renderedPoint, pointLabelGeometry, curveLabelGeometry, beginPan, closeBounds, panBounds } from './plot-helpers.mjs';
import { fitDiagnosticsPlugin, fitDiagnosticDestination, preserveFitFailure, fitScreenshot } from './fit-diagnostics.mjs';
import { observeFitDelivery } from './fit-delivery.mjs';
import { currentEditorPublication, editorKeyboardReady, editorPublicationReady, installLockInputTrace,
  markLockInput, readLockInput, captureLockInputFailure } from './lock-input.mjs';

const lock = page => page.getByRole('button', { name: 'Блокування виду', exact: true });
const zoomIn = page => page.getByRole('button', { name: 'Збільшити масштаб', exact: true });
const zoomOut = page => page.getByRole('button', { name: 'Зменшити масштаб', exact: true });
const home = page => page.getByRole('button', { name: 'Початковий вид', exact: true });
const pointFit = page => page.getByRole('button', { name: 'Підлаштувати вид до точки', exact: true });
const curveFit = page => page.getByRole('button', { name: 'Підлаштувати Y до кривої на поточному X', exact: true });
const undo = page => page.locator('.expression-visibility-controls').getByRole('button', { name: 'Скасувати останню зміну документа', exact: true });
const redo = page => page.locator('.expression-visibility-controls').getByRole('button', { name: 'Повторити останню зміну документа', exact: true });
const frame = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
const defaults = { xMin: -10, xMax: 10, yMin: -10, yMax: 10 };
const luminance = color => color.match(/[\d.]+/g).slice(0, 3).map(n => Number(n) / 255)
  .map(n => n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4)
  .reduce((sum, n, i) => sum + n * [0.2126, 0.7152, 0.0722][i], 0);

test('E2.9e: shared viewport lock, execution guards, allowed edits/history and lifecycle', { timeout: 180000 }, async t => {
  const { artifacts, evidence, open, productOrigin } = await createPlotHarness(t, 'viewport-lock', [fitDiagnosticsPlugin({ readiness: true })]);
  const scenario = (name, body, product = false) => t.test(name, async t => {
    const page = await open(t, product ? productOrigin : undefined);
    fitDiagnosticDestination(page, artifacts);
    await observeFitDelivery(page); await page.reload(); await page.locator('math-field').waitFor();
    if (product) await installLockInputTrace(page);
    try {
      await body(page);
      evidence.scenarios.push({ name, snapshot: product ? undefined : (await plotSnapshot(page)).snapshot });
    } catch (error) { await captureLockInputFailure(page, artifacts, name, error); await preserveFitFailure(page, name, error); }
  });

  await scenario('production: native Enter/Space, focus/Tab, locked keyboard/mouse, permitted Undo/Redo and real editor', async page => {
    const field = page.locator('math-field');
    await markLockInput(page, 'first editor click'); await field.click(); await editorKeyboardReady(page);
    await markLockInput(page, 'first editor ready');
    await page.keyboard.type('(100,200)');
    const pointSource = await field.evaluate(f => f.value);
    await editorPublicationReady(page, pointSource, 'point');
    assert.deepEqual((await publication(page)).geometry.curves[0].result.value.coordinates, [100, 200]);
    await zoomIn(page).click(); await finish(page);
    const before = await publication(page);
    await lock(page).focus(); await page.keyboard.press('Enter');
    assert.equal(await lock(page).getAttribute('aria-pressed'), 'true');
    assert.match(await lock(page).textContent(), /замкнено/);
    assert.equal(await lock(page).evaluate(b => b === document.activeElement && b.matches(':focus-visible')), true);
    assert.ok(await zoomIn(page).isDisabled()); assert.ok(await pointFit(page).isDisabled()); assert.ok(await curveFit(page).isDisabled());
    await page.keyboard.press('Tab'); assert.equal(await lock(page).evaluate(b => b === document.activeElement), false);
    const plane = page.getByRole('application', { name: 'Координатна площина графіка' }); await plane.focus();
    for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Shift+ArrowLeft', 'Shift+ArrowRight', 'Shift+ArrowUp', 'Shift+ArrowDown']) await page.keyboard.press(key);
    const drag = await beginPan(page); await page.mouse.move(drag.x + 25, drag.y + 15); await page.mouse.up(); await frame(page);
    assert.deepEqual(await publication(page), before);
    await undo(page).click(); await finish(page); closeBounds((await publication(page)).geometry.viewport, defaults);
    assert.equal(await lock(page).getAttribute('aria-pressed'), 'true');
    await redo(page).click(); await finish(page); closeBounds((await publication(page)).geometry.viewport, before.geometry.viewport);
    await markLockInput(page, 'before second editor click: old point is ready');
    // A ready point publication cannot prove acceptance of the next source x.
    assert.equal(await page.evaluate(currentEditorPublication, { source: 'x', kind: 'curve' }), false);
    await field.click(); await editorKeyboardReady(page);
    await markLockInput(page, 'second editor keyboard sink ready');
    await page.keyboard.press('Control+a'); await page.keyboard.type('x');
    await editorPublicationReady(page, 'x', 'curve');
    await markLockInput(page, 'current x curve accepted');
    assert.equal(await lock(page).getAttribute('aria-pressed'), 'true');
    closeBounds((await publication(page)).geometry.viewport, before.geometry.viewport);
    await lock(page).focus();
    assert.equal(await lock(page).evaluate(b => b === document.activeElement), true);
    await markLockInput(page, 'native-space');
    await page.keyboard.down('Space');
    assert.equal(await lock(page).evaluate(b => b === document.activeElement), true);
    await page.keyboard.up('Space');
    // Native activation is dispatched at keyup; React's displayed state follows.
    await page.waitForFunction(() => document.querySelector('.plot-lock').getAttribute('aria-pressed') === 'false');
    assert.equal(await lock(page).getAttribute('aria-pressed'), 'false');
    assert.equal(await lock(page).evaluate(b => b === document.activeElement && b.matches(':focus-visible')), true);
    await markLockInput(page, 'native-space displayed');
    const trace = await readLockInput(page), events = trace.entries.filter(e => e.stage === 'native-space');
    for (const type of ['keydown', 'keyup']) {
      const keys = events.filter(e => e.type === type && e.code === 'Space');
      assert.equal(keys.length, 1); assert.ok(keys[0].trusted && keys[0].target.lock && keys[0].target.tag === 'BUTTON');
      assert.equal(keys[0].path[0].tag, 'BUTTON'); assert.equal(keys[0].active.lock, true);
    }
    assert.equal(events.filter(e => e.type === 'click' && e.trusted && e.target.lock).length, 1);
    assert.equal(trace.current.source, 'x'); assert.equal(trace.current.publication.source, 'x');
    assert.equal(trace.current.publication.kind, 'curve'); assert.ok(trace.entries.length <= trace.limit);
    // Capture before this scenario's final reload and before page cleanup.
    await writeFile(join(artifacts, 'lock-input-space.json'), JSON.stringify(trace, null, 2));
    evidence.scenarios.push({ name: 'native Space input proof', trace });
    await home(page).click(); await finish(page); closeBounds((await publication(page)).geometry.viewport, defaults);
    await lock(page).click(); await page.reload(); await lock(page).waitFor();
    assert.equal(await lock(page).getAttribute('aria-pressed'), 'false');
  }, true);

  await scenario('saved DOM callbacks check live lock; zero dispatch/history/revisions/traffic; all paths work after unlock', async page => {
    await input(page, '(100,200)'); await currentPlot(page, 'point', 'before stale callbacks');
    await page.evaluate(() => {
      window.__staleNavigation = [...document.querySelectorAll('.plot-zoom button, .plot-curve-fit button')].map(button => {
        const key = Object.keys(button).find(key => key.startsWith('__reactProps$')); return button[key].onClick;
      });
      const s = window.__plot.store, dispatch = s.dispatch;
      window.__lockDispatches = 0; s.dispatch = command => { window.__lockDispatches++; return dispatch(command); };
    });
    const before = await plotSnapshot(page);
    await page.evaluate(() => {
      document.querySelector('.plot-lock').click();
      window.__staleNavigation.forEach(callback => callback());
      document.querySelectorAll('.plot-zoom button').forEach(b => b.click());
    });
    await frame(page); const after = await plotSnapshot(page);
    assert.deepEqual(after.snapshot, before.snapshot); assert.equal(after.requests, before.requests);
    assert.equal(await page.evaluate(() => window.__lockDispatches), 0);
    await lock(page).click(); await frame(page); assert.deepEqual((await plotSnapshot(page)).snapshot, before.snapshot);
    await pointFit(page).click(); await currentPlot(page, 'point', 'point fit unlocked');
    closeBounds((await plotSnapshot(page)).snapshot.document.viewport, { xMin: 90, xMax: 110, yMin: 190, yMax: 210 });
    await zoomIn(page).click(); await currentPlot(page, 'point', 'zoom in unlocked');
    closeBounds((await plotSnapshot(page)).snapshot.document.viewport, { xMin: 95, xMax: 105, yMin: 195, yMax: 205 });
    await zoomOut(page).click(); await currentPlot(page, 'point', 'zoom out unlocked');
    await home(page).click(); await currentPlot(page, 'point', 'Home unlocked');
    const p = await publication(page), plane = page.locator('.plot-board'); await plane.focus(); await page.keyboard.press('Shift+ArrowRight');
    await currentPlot(page, 'point', 'keyboard unlocked'); closeBounds((await plotSnapshot(page)).snapshot.document.viewport, panBounds(p.geometry.viewport, 40, 0));
    const start = await publication(page), drag = await beginPan(page);
    await page.mouse.move(drag.x + 20, drag.y + 10); await page.mouse.up(); await currentPlot(page, 'point', 'mouse unlocked');
    closeBounds((await plotSnapshot(page)).snapshot.document.viewport, panBounds(start.geometry.viewport, 20, 10));
  });

  await scenario('lock during active mouse transaction cancels gesture/capture; unlock and old pointerup cannot revive it', async page => {
    await input(page, '(2,4)'); await currentPlot(page, 'point', 'before drag');
    const before = (await plotSnapshot(page)).snapshot, drag = await beginPan(page);
    await page.mouse.move(drag.x + 30, drag.y + 20);
    await page.waitForFunction(() => window.__plot.store.getSnapshot().versions.viewportRevision > 0);
    assert.equal((await plotSnapshot(page)).snapshot.history.transactionActive, true);
    await page.evaluate(() => document.querySelector('.plot-lock').click());
    const stopped = (await plotSnapshot(page)).snapshot;
    assert.deepEqual(stopped.document, before.document); assert.deepEqual(stopped.history, before.history);
    assert.equal(await page.locator('.plot-board').getAttribute('data-panning'), null);
    await page.evaluate(() => document.querySelector('.plot-lock').click());
    await page.mouse.move(drag.x + 60, drag.y + 30); await page.mouse.up(); await currentPlot(page, 'point', 'cancelled drag');
    assert.deepEqual((await plotSnapshot(page)).snapshot, stopped);
    const fresh = await beginPan(page); await page.mouse.move(fresh.x + 10, fresh.y); await page.mouse.up();
    await currentPlot(page, 'point', 'new gesture'); assert.equal((await plotSnapshot(page)).snapshot.history.undoDepth, 1);
  });

  await scenario('held real fit result is cancelled immediately; stale curve callback/duplicate cannot revive; fresh fit succeeds', async page => {
    await page.evaluate(() => window.__plot.store.replaceDocument({ ...window.__plot.store.getSnapshot().document, viewport: { xMin: -2, xMax: 2, yMin: 100, yMax: 200 }, items: (window.__plot.store.getSnapshot().document).items.map((item, index) => index===0 ? {...item, source: '2x+1'} : item) }));
    await finish(page); await page.waitForFunction(() => document.querySelector('.plot-curve-fit button').getAttribute('aria-disabled') === 'false');
    const before = await plotSnapshot(page);
    await page.evaluate(() => {
      const b = document.querySelector('.plot-curve-fit button');
      window.__staleCurveFit = b[Object.keys(b).find(key => key.startsWith('__reactProps$'))].onClick;
      window.__fitWire.hold = true;
    });
    await curveFit(page).click(); await page.waitForFunction(() => window.__fitWire.held.length > 0);
    await lock(page).click();
    assert.equal(await page.locator('.plot-curve-fit').getAttribute('data-status'), 'cancelled');
    const record = await page.evaluate(() => window.__fitWire.records.at(-1));
    assert.equal(record.terminated, true); assert.equal(record.listeners, 0);
    await page.evaluate(() => window.__staleCurveFit());
    assert.deepEqual((await plotSnapshot(page)).snapshot, before.snapshot);
    await lock(page).click();
    await page.evaluate(() => { window.__fitWire.release(); window.__fitWire.duplicate(); }); await frame(page);
    assert.deepEqual((await plotSnapshot(page)).snapshot, before.snapshot);
    assert.equal((await plotSnapshot(page)).requests, before.requests);
    assert.equal(await page.evaluate(() => window.__workerTraffic.flatMap(w => w.requests).filter(m => m.type === 'fit-request').length), 1);
    await curveFit(page).click(); await page.waitForFunction(() => document.querySelector('.plot-curve-fit').dataset.status === 'applied');
    await currentPlot(page, 'curve', 'fresh explicit fit');
    closeBounds((await plotSnapshot(page)).snapshot.document.viewport, { xMin: -2, xMax: 2, yMin: -3.4, yMax: 5.4 });
    assert.equal((await plotSnapshot(page)).snapshot.history.undoDepth, 1);
  });

  await scenario('locked edits/styles/visibility/history, themes/narrow/resize accepted geometry and labels, cleanup', async page => {
    await input(page, '(2,4)');
    await page.evaluate(() => window.__plot.store.dispatch({ type: 'set-point-label', label: { text: 'Точка під lock', visible: true } }));
    await currentPlot(page, 'point', 'initial point'); await lock(page).click();
    const before = (await plotSnapshot(page)).snapshot;
    for (const theme of ['light', 'dark']) {
      await page.getByRole('combobox', { name: 'Тема', exact: true }).selectOption(theme);
      for (const [layout, width, height] of [['desktop', 1366, 768], ['narrow', 390, 844]]) {
        await page.setViewportSize({ width, height }); await currentPlot(page, 'point', `${theme} ${layout} locked`);
        const s = await plotSnapshot(page), p = await publication(page);
        assert.deepEqual(s.snapshot, before); assert.equal(await lock(page).getAttribute('aria-pressed'), 'true');
        renderedPoint(s.stats, p.geometry, [2, 4]); await pointLabelGeometry(page, 'Точка під lock');
        await page.keyboard.press('Tab'); await lock(page).focus();
        const focused = await lock(page).evaluate(b => {
          const r = b.getBoundingClientRect(), parent = b.closest('.plot-notice').getBoundingClientRect(), css = getComputedStyle(b);
          return { active: b === document.activeElement, visible: b.matches(':focus-visible'), outline: css.outlineStyle,
            color: css.color, background: css.backgroundColor,
            rect: r.toJSON(), parent: parent.toJSON(),
            contained: r.x >= parent.x && r.right <= parent.right && r.y >= parent.y && r.bottom <= parent.bottom };
        });
        assert.equal(focused.active && focused.visible && focused.outline !== 'none' && focused.contained, true, JSON.stringify(focused));
        const a = luminance(focused.color), b = luminance(focused.background);
        assert.ok((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 4.5, JSON.stringify(focused));
        await fitScreenshot(page, { path: join(artifacts, `lock-${layout}-${theme}.png`) });
      }
    }
    await page.evaluate(() => {
      const s = window.__plot.store;
      s.dispatch({ type: 'set-point-style', style: { ...s.getSnapshot().document.items.find(i => i.kind === 'math').pointStyle, size: 7 } });
      s.dispatch({ type: 'set-expression-visible', visible: false });
    });
    assert.equal(await page.locator('.plot-point-label').count(), 0); await undo(page).click(); await currentPlot(page, 'point', 'show after undo');
    assert.equal((await plotSnapshot(page)).stats.points[0].size, 7); assert.equal(await lock(page).getAttribute('aria-pressed'), 'true');
    await input(page, 'x');
    await page.evaluate(() => {
      const s = window.__plot.store;
      s.dispatch({ type: 'set-curve-label', label: { text: 'Крива під lock', visible: true } });
      s.dispatch({ type: 'set-curve-style', style: { ...s.getSnapshot().document.items.find(i => i.kind === 'math').curveStyle, width: 4 } });
    });
    await currentPlot(page, 'curve', 'curve edited while locked'); await curveLabelGeometry(page, 'Крива під lock');
    const curve = (await plotSnapshot(page)).snapshot;
    await page.setViewportSize({ width: 1366, height: 768 }); await currentPlot(page, 'curve', 'locked curve resize');
    assert.deepEqual((await plotSnapshot(page)).snapshot, curve); await curveLabelGeometry(page, 'Крива під lock');
    const saved = await page.evaluate(() => {
      const b = document.querySelector('.plot-lock'); window.__oldLock = b[Object.keys(b).find(k => k.startsWith('__reactProps$'))].onClick;
      window.__plot.unmount(); return window.__plot.store.getSnapshot();
    });
    assert.equal((await plotSnapshot(page)).stats.active, 0);
    assert.equal(await page.evaluate(() => window.__workerTraffic.filter(w => !w.terminated).length), 0);
    await page.evaluate(() => window.__oldLock()); assert.deepEqual((await plotSnapshot(page)).snapshot, saved);
    await page.evaluate(() => window.__plot.mount()); await currentPlot(page, 'curve', 'remount');
    assert.equal(await lock(page).getAttribute('aria-pressed'), 'false');
  });
});
