import { reveal } from './disclosures.mjs';
import { chooseTheme } from './disclosures.mjs';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { createPlotHarness, input, finish, publication, currentPlot, renderedGeometry, renderedPoint,
  plotSnapshot, pointLabelGeometry, curveLabelGeometry, beginPan, panBounds, closeBounds } from './plot-helpers.mjs';

async function planeFocus(page) {
  const host = page.getByRole('application', { name: 'Координатна площина графіка', exact: true });
  // The existing panel link focuses the section; Tab reaches its first control.
  const link=page.getByRole('navigation', { name: 'Перейти до панелі' }).getByRole('link', { name: 'Графіки', exact: true });
  await link.focus();await link.press('Enter');
  await page.keyboard.press('Tab');
  assert.equal(await host.evaluate(h => h === document.activeElement), true);
  assert.equal(await host.evaluate(h => h.matches(':focus-visible') && parseFloat(getComputedStyle(h).outlineWidth) >= 3), true);
  return host;
}

test('E2.9c.2: keyboard pan, accepted geometry та lifecycle', { timeout: 180000 }, async t => {
  const { artifacts, evidence, open, origin, productOrigin } = await createPlotHarness(t, 'keyboard-pan');
  await t.test('E2.9c.2: production Tab/focus/keydown, document undo/redo and independent MathLive history', async t => {
    const page = await open(t, productOrigin), field = page.locator('math-field');
    await field.click();
    await page.waitForFunction(() => document.querySelector('math-field').shadowRoot.activeElement?.matches('[part="keyboard-sink"]'));
    await page.keyboard.type('x'); await finish(page);
    const before = (await publication(page)).geometry.viewport;
    const host = await planeFocus(page);
    assert.match(await host.getAttribute('aria-describedby'), /.+/);
    const description = await host.evaluate(h => document.getElementById(h.getAttribute('aria-describedby')).textContent);
    assert.match(description, /10.*40.*Tab/s);
    await page.keyboard.press('ArrowRight'); await finish(page);
    const after = (await publication(page)).geometry.viewport; closeBounds(after, panBounds(before, 10, 0));
    await page.keyboard.press('Tab');
    assert.equal(await host.evaluate(h => h === document.activeElement), false);
    await page.keyboard.press('Shift+Tab'); assert.equal(await host.evaluate(h => h === document.activeElement), true);
    await page.keyboard.press('Shift+Tab'); assert.equal(await host.evaluate(h => h === document.activeElement), false);
    await field.click();
    await page.waitForFunction(() => document.querySelector('math-field').shadowRoot.activeElement?.matches('[part="keyboard-sink"]'));
    await page.keyboard.press('End'); await page.keyboard.type('+1'); await finish(page);
    const source = await field.evaluate(f => f.value), history = page.locator('.expression-visibility-controls');
    await history.getByRole('button', { name: 'Скасувати останню зміну документа', exact: true }).click(); await finish(page);
    closeBounds((await publication(page)).geometry.viewport, before); assert.equal(await field.evaluate(f => f.value), source);
    assert.ok(await history.getByRole('button', { name: 'Скасувати останню зміну документа', exact: true }).isDisabled());
    await history.getByRole('button', { name: 'Повторити останню зміну документа', exact: true }).click(); await finish(page);
    closeBounds((await publication(page)).geometry.viewport, after); assert.equal(await field.evaluate(f => f.value), source);
    await field.click();
    await page.waitForFunction(() => document.querySelector('math-field').shadowRoot.activeElement?.matches('[part="keyboard-sink"]'));
    await page.keyboard.press('Control+z'); await finish(page);
    assert.notEqual(await field.evaluate(f => f.value), source); closeBounds((await publication(page)).geometry.viewport, after);
  });

  await t.test('E2.9c.2: four directions/Shift, real autorepeat and one undo/redo per keydown, point/curve and both labels', async t => {
    const page = await open(t);
    for (const kind of ['point', 'curve']) {
      await page.evaluate(kind => window.__plot.store.replaceDocument({ ...window.__plot.store.getSnapshot().document, viewport: { xMin: -4, xMax: 12, yMin: -6, yMax: 10 }, items: (window.__plot.store.getSnapshot().document).items.map((item, index) => index===0 ? {...item, source: kind === 'point' ? '(3,0)' : 'x+1', pointLabel: { text: 'Keys P', visible: true }, curveLabel: { text: 'Keys C', visible: true }} : item) }), kind);
      await currentPlot(page, kind, `${t.name}: ${kind} initial/resize`); await planeFocus(page);
      const states = [(await plotSnapshot(page)).snapshot.document.viewport];
      const cases = [['ArrowLeft', -10, 0], ['ArrowRight', 10, 0], ['ArrowUp', 0, -10], ['ArrowDown', 0, 10],
        ['Shift+ArrowLeft', -40, 0], ['Shift+ArrowRight', 40, 0], ['Shift+ArrowUp', 0, -40], ['Shift+ArrowDown', 0, 40]];
      async function check(step) {
        await currentPlot(page, kind, step);
        const now = await plotSnapshot(page), pub = await publication(page);
        if (kind === 'point') { renderedPoint(now.stats, pub.geometry, [3, 0], true); await pointLabelGeometry(page, 'Keys P'); }
        else {
          const g = pub.geometry.curves[0].result.value;
          renderedGeometry(now.stats, g, pub.geometry.viewport, true);
          for (const segment of g.segments) for (const [x, y] of segment) assert.ok(Math.abs(y - x - 1) < 1e-10);
          await curveLabelGeometry(page, 'Keys C', pub, true);
        }
      }
      for (const [key, dx, dy] of cases) {
        const before = await plotSnapshot(page), expected = panBounds((await publication(page)).geometry.viewport, dx, dy);
        await page.keyboard.press(key); await check(`${kind} ${key}`);
        const now = await plotSnapshot(page); closeBounds(now.snapshot.document.viewport, expected);
        assert.deepEqual(now.snapshot.document, { ...before.snapshot.document, viewport: now.snapshot.document.viewport });
        assert.deepEqual(now.snapshot.versions, { ...before.snapshot.versions, viewportRevision: before.snapshot.versions.viewportRevision + 1 });
        assert.deepEqual(now.snapshot.history, { undoDepth: before.snapshot.history.undoDepth + 1, redoDepth: 0, transactionActive: false });
        if (kind === 'point') for (const [i, d] of [dx, dy].entries()) assert.ok(Math.abs(now.stats.points[0].screen[i] - before.stats.points[0].screen[i] - d) < 1e-7);
        states.push(now.snapshot.document.viewport);
      }
      await page.locator('.plot-board').evaluate(h => {
        window.__keyRepeats = [];
        const track = e => {
          window.__keyRepeats.push(e.repeat);
          if (window.__keyRepeats.length === 3) h.removeEventListener('keydown', track);
        };
        h.addEventListener('keydown', track);
      });
      for (let n = 0; n < 3; n++) {
        const v = (await publication(page)).geometry.viewport;
        await page.keyboard.down('ArrowRight'); await check(`${kind} autorepeat ${n}`);
        closeBounds((await plotSnapshot(page)).snapshot.document.viewport, panBounds(v, 10, 0));
        states.push((await plotSnapshot(page)).snapshot.document.viewport);
      }
      await page.keyboard.up('ArrowRight');
      assert.deepEqual(await page.evaluate(() => window.__keyRepeats), [false, true, true]);
      assert.equal((await plotSnapshot(page)).snapshot.history.undoDepth, states.length - 1);
      const history = page.locator('.expression-visibility-controls');
      for (let n = states.length - 2; n >= 0; n--) {
        await history.getByRole('button', { name: 'Скасувати останню зміну документа', exact: true }).click(); await check(`${kind} undo ${n}`);
        closeBounds((await plotSnapshot(page)).snapshot.document.viewport, states[n]);
      }
      for (let n = 1; n < states.length; n++) {
        await history.getByRole('button', { name: 'Повторити останню зміну документа', exact: true }).click(); await check(`${kind} redo ${n}`);
        closeBounds((await plotSnapshot(page)).snapshot.document.viewport, states[n]);
      }
    }
  });

  await t.test('E2.9c.2: editor/controls/splitters/inspector isolation, modifiers, mouse/numeric guard and atomic numerical diagnostic', async t => {
    const page = await open(t); await input(page, '(2,4)'); await currentPlot(page, 'point', t.name);
    async function unchanged(action) {
      const before = (await plotSnapshot(page)).snapshot;
      await action(); const after = (await plotSnapshot(page)).snapshot;
      assert.deepEqual(after.document, before.document); assert.deepEqual(after.versions, before.versions); assert.deepEqual(after.history, before.history);
    }
    await planeFocus(page);
    for (const key of ['Control+ArrowLeft', 'Alt+ArrowRight', 'Meta+ArrowDown']) await unchanged(() => page.keyboard.press(key));
    await page.locator('math-field').click();
    await page.waitForFunction(() => document.querySelector('math-field').shadowRoot.activeElement?.matches('[part="keyboard-sink"]'));
    for (const key of ['ArrowLeft', 'ArrowRight', 'Shift+ArrowLeft']) await unchanged(() => page.keyboard.press(key));
    for (const locator of [page.getByRole('button', { name: 'Початковий вид', exact: true }), page.getByRole('combobox', { name: 'Тема', exact: true,includeHidden:true }),
      page.getByRole('separator', { name: 'Функції', exact: true }), page.getByRole('separator', { name: 'Графіки', exact: true }), page.getByRole('separator', { name: 'Нейромережа', exact: true })]) {
      await reveal(locator);await locator.focus(); await unchanged(() => page.keyboard.press('ArrowLeft')); await unchanged(() => page.keyboard.press('Shift+ArrowRight'));
    }
    await page.locator('.point-style-controls summary').click();
    const text = page.locator('.point-style-controls input[type="text"]').last();
    await text.focus(); await unchanged(() => page.keyboard.press('ArrowLeft'));
    // A future focusable descendant must not inherit the host shortcut.
    await page.locator('.plot-board').evaluate(h => { const input = document.createElement('input'); input.id = 'plane-child'; h.append(input); input.focus(); });
    await unchanged(() => page.keyboard.press('ArrowDown'));
    await page.locator('#plane-child').evaluate(h => h.remove());
    await page.getByRole('button', { name: 'Відкрити інспектор', exact: true }).click();
    await unchanged(() => page.keyboard.press('ArrowDown')); await page.keyboard.press('Escape');
    await currentPlot(page, 'point', t.name); await planeFocus(page);
    await page.evaluate(() => window.__plot.store.beginTransaction());
    await unchanged(() => page.keyboard.press('ArrowLeft')); await unchanged(() => page.keyboard.press('Shift+ArrowDown'));
    await page.evaluate(() => window.__plot.store.cancelTransaction());
    await planeFocus(page); const drag = await beginPan(page);
    await page.mouse.move(drag.x + 20, drag.y + 15);
    await page.waitForFunction(() => window.__plot.store.getSnapshot().document.viewport.xMin !== -10);
    await unchanged(() => page.keyboard.press('ArrowRight'));
    await page.keyboard.press('Escape'); await page.mouse.up();
    await page.evaluate(() => window.__plot.store.replaceDocument({ ...window.__plot.store.getSnapshot().document, viewport: { xMin: -10, xMax: 10, yMin: 1.6e308, yMax: Number.MAX_VALUE }, items: (window.__plot.store.getSnapshot().document).items.map((item, index) => index===0 ? {...item, source: ''} : item) }));
    await planeFocus(page);
    await unchanged(() => page.keyboard.press('Shift+ArrowDown'));
    await page.locator('.plot-pan-error').waitFor(); assert.match(await page.locator('.plot-pan-error').textContent(), /Не вдалося зсунути графік/);
    await page.evaluate(() => window.__plot.store.replaceDocument({ ...window.__plot.store.getSnapshot().document, viewport: { xMin: -10, xMax: 10, yMin: -10, yMax: 10 }, items: (window.__plot.store.getSnapshot().document).items.map((item, index) => index===0 ? {...item, source: '(2,4)'} : item) }));
    await currentPlot(page, 'point', t.name); await page.keyboard.press('ArrowLeft'); await currentPlot(page, 'point', t.name);
    assert.equal(await page.locator('.plot-pan-error').count(), 0);
  });

  await t.test('E2.9c.2: pending/burst repeat uses latest bounds, stale duplicate response cannot restore geometry or either label', async t => {
    const page = await open(t, origin, true);
    for (const kind of ['point', 'curve']) {
      await page.evaluate(kind => window.__plot.store.replaceDocument({ ...window.__plot.store.getSnapshot().document, viewport: { xMin: -10, xMax: 10, yMin: -10, yMax: 10 }, items: (window.__plot.store.getSnapshot().document).items.map((item, index) => index===0 ? {...item, source: kind === 'point' ? '(2,4)' : 'x', pointLabel: { text: 'Latest keys P', visible: true }, curveLabel: { text: 'Latest keys C', visible: true }} : item) }), kind);
      await currentPlot(page, kind, `${t.name}: ${kind} initial/resize`); await planeFocus(page);
      await page.evaluate(() => { window.__hold = true; window.__plot.store.setExpressionSource('x+1'); });
      await page.waitForFunction(() => window.__delayed.length > 0);
      await page.evaluate(kind => { window.__oldKeys = window.__delayed.slice(); window.__plot.store.setExpressionSource(kind === 'point' ? '(2,4)' : 'x'); }, kind);
      const before = await plotSnapshot(page);
      await page.locator('.plot-board').evaluate(h => {
        for (let n = 0; n < 80; n++) h.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', repeat: n > 0, bubbles: true, cancelable: true }));
      });
      const pending = await plotSnapshot(page);
      closeBounds(pending.snapshot.document.viewport, panBounds({ ...before.snapshot.document.viewport, width: before.stats.width, height: before.stats.height }, 800, 0));
      assert.equal(pending.snapshot.history.undoDepth, before.snapshot.history.undoDepth + 80);
      assert.equal(pending.snapshot.versions.viewportRevision, before.snapshot.versions.viewportRevision + 80);
      assert.equal(pending.snapshot.history.transactionActive, false);
      assert.deepEqual(pending.stats.points, []); assert.deepEqual(pending.stats.curves, []);
      assert.equal(await page.locator('.plot-point-label, .plot-curve-label').count(), 0);
      // Return the image into view with real keys while still pending.
      for (let n = 0; n < 20; n++) await page.keyboard.press('Shift+ArrowLeft');
      await page.evaluate(() => { window.__hold = false; window.__delayed.splice(0).forEach(deliver => deliver()); });
      await currentPlot(page, kind, `${kind} pending/burst release`);
      const latest = await publication(page), now = await plotSnapshot(page);
      closeBounds(now.snapshot.document.viewport, before.snapshot.document.viewport);
      assert.equal(now.snapshot.history.undoDepth, before.snapshot.history.undoDepth + 100);
      assert.ok(now.requests <= before.requests + 22, 'one coalesced burst plus at most one request per subsequent real key');
      if (kind === 'point') { renderedPoint(now.stats, latest.geometry, [2, 4], true); await pointLabelGeometry(page, 'Latest keys P'); }
      else { renderedGeometry(now.stats, latest.geometry.curves[0].result.value, latest.geometry.viewport, true); await curveLabelGeometry(page, 'Latest keys C', latest, true); }
      await page.evaluate(() => window.__oldKeys.forEach(deliver => deliver()));
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.deepEqual((await plotSnapshot(page)).stats, now.stats);
      if (kind === 'point') await pointLabelGeometry(page, 'Latest keys P'); else await curveLabelGeometry(page, 'Latest keys C', latest, true);
    }
  });

  await t.test('E2.9c.2: accepted screenshots in both themes, narrow/resize/remount, focus and listener cleanup', async t => {
    const page = await open(t);
    for (const theme of ['light', 'dark']) {
      await chooseTheme(page,theme);
      for (const kind of ['point', 'curve']) {
        await page.evaluate(kind => window.__plot.store.replaceDocument({ ...window.__plot.store.getSnapshot().document, viewport: { xMin: -10, xMax: 10, yMin: -10, yMax: 10 }, items: (window.__plot.store.getSnapshot().document).items.map((item, index) => index===0 ? {...item, source: kind === 'point' ? '(2,4)' : 'x', pointLabel: { text: 'Keyboard P', visible: true }, curveLabel: { text: 'Keyboard C', visible: true }} : item) }), kind);
        for (const [layout, width, height] of [['desktop', 1366, 768], ['narrow', 390, 844], ['return', 1366, 768]]) {
          await page.setViewportSize({ width, height }); await currentPlot(page, kind, `${t.name}: ${kind} initial/resize`); await planeFocus(page);
          const before = await plotSnapshot(page), v = (await publication(page)).geometry.viewport;
          await page.keyboard.press('Shift+ArrowDown'); await currentPlot(page, kind, `${theme} ${kind} ${layout} pan before screenshot`);
          const now = await plotSnapshot(page), pub = await publication(page);
          closeBounds(now.snapshot.document.viewport, panBounds(v, 0, 40));
          assert.equal(now.snapshot.history.undoDepth, before.snapshot.history.undoDepth + 1);
          if (kind === 'point') { renderedPoint(now.stats, pub.geometry, [2, 4], true); await pointLabelGeometry(page, 'Keyboard P'); }
          else { renderedGeometry(now.stats, pub.geometry.curves[0].result.value, pub.geometry.viewport, true); await curveLabelGeometry(page, 'Keyboard C', pub, true); }
          assert.equal(await page.locator('.plot-board').evaluate(h => h === document.activeElement && h.matches(':focus-visible')), true);
          await page.screenshot({ path: join(artifacts, `keyboard-pan-${kind}-${layout}-${theme}.png`), fullPage: true });
        }
      }
    }
    for (let n = 0; n < 3; n++) {
      await page.evaluate(() => { window.__oldPlane = document.querySelector('.plot-board'); window.__plot.unmount(); });
      assert.equal((await page.evaluate(() => window.__plot.stats())).active, 0);
      assert.equal(await page.evaluate(() => window.__workerTraffic.filter(w => !w.terminated).length), 0);
      const before = (await plotSnapshot(page)).snapshot;
      await page.evaluate(() => window.__oldPlane.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })));
      assert.deepEqual((await plotSnapshot(page)).snapshot, before);
      await page.evaluate(() => window.__plot.mount()); await currentPlot(page, 'curve', `remount ${n}`); await planeFocus(page);
      await page.keyboard.press('ArrowLeft'); await currentPlot(page, 'curve', `remount ${n} pan`);
      assert.equal((await plotSnapshot(page)).snapshot.history.undoDepth, before.history.undoDepth + 1);
      assert.equal((await plotSnapshot(page)).stats.active, 1);
    }
    evidence.scenarios.push({ name: t.name, snapshot: (await plotSnapshot(page)).snapshot });
  });
});
