import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { createPlotHarness, input, finish, publication, currentPlot, renderedPoint,
  plotSnapshot, pointLabelGeometry, beginPan, closeBounds } from './plot-helpers.mjs';

const fit = page => page.getByRole('button', { name: 'Підлаштувати вид до точки', exact: true });
const history = page => page.locator('.expression-visibility-controls');
const undo = page => history(page).getByRole('button', { name: 'Скасувати останню зміну документа', exact: true });
const redo = page => history(page).getByRole('button', { name: 'Повторити останню зміну документа', exact: true });
const frame = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
const defaults = { xMin: -10, xMax: 10, yMin: -10, yMax: 10 };

async function centered(page, point, expected, step) {
  await currentPlot(page, 'point', step);
  const now = await plotSnapshot(page), pub = await publication(page);
  assert.deepEqual(now.snapshot.document.viewport, expected);
  renderedPoint(now.stats, pub.geometry, point, true);
  for (const [i, size] of [now.stats.width, now.stats.height].entries())
    assert.ok(Math.abs(now.stats.points[0].screen[i] - size / 2) < 1e-7);
  return now;
}

test('E2.9d.1: fit поточної окремої точки, accepted geometry/history та lifecycle', { timeout: 180000 }, async t => {
  const { artifacts, evidence, open, origin, productOrigin } = await createPlotHarness(t, 'fit-point');

  await t.test('production: real Tab/Enter/Space, one undo/redo and current MathLive source/history', async t => {
    const page = await open(t, productOrigin), field = page.locator('math-field');
    assert.ok(await fit(page).isDisabled());
    await field.click();
    await page.waitForFunction(() => document.querySelector('math-field').shadowRoot.activeElement?.matches('[part="keyboard-sink"]'));
    await page.keyboard.type('(100,200)'); await finish(page);
    await fit(page).waitFor({ state: 'visible' }); assert.ok(await fit(page).isEnabled());
    await page.getByRole('button', { name: 'Початковий вид', exact: true }).focus(); await page.keyboard.press('Tab');
    assert.equal(await fit(page).evaluate(b => b === document.activeElement && b.matches(':focus-visible')), true);
    const original = (await publication(page)).geometry.viewport;
    await page.keyboard.press('Enter'); await finish(page);
    closeBounds((await publication(page)).geometry.viewport, { xMin: 90, xMax: 110, yMin: 190, yMax: 210 });
    await page.keyboard.press('Shift+Tab');
    assert.equal(await page.getByRole('button', { name: 'Початковий вид', exact: true }).evaluate(b => b === document.activeElement), true);
    await undo(page).click(); await finish(page); closeBounds((await publication(page)).geometry.viewport, original);
    assert.ok(await undo(page).isDisabled());
    await fit(page).focus(); await page.keyboard.press('Space'); await finish(page);
    closeBounds((await publication(page)).geometry.viewport, { xMin: 90, xMax: 110, yMin: 190, yMax: 210 });
    await field.click();
    await page.waitForFunction(() => document.querySelector('math-field').shadowRoot.activeElement?.matches('[part="keyboard-sink"]'));
    await page.keyboard.press('Control+a'); await page.keyboard.type('x'); await finish(page);
    const source = await field.evaluate(f => f.value);
    await undo(page).click(); await finish(page); closeBounds((await publication(page)).geometry.viewport, original);
    assert.equal(await field.evaluate(f => f.value), source); assert.ok(await undo(page).isDisabled());
    await redo(page).click(); await finish(page); closeBounds((await publication(page)).geometry.viewport, { xMin: 90, xMax: 110, yMin: 190, yMax: 210 });
    assert.equal(await field.evaluate(f => f.value), source); assert.ok(await fit(page).isDisabled());
    await field.click();
    await page.waitForFunction(() => document.querySelector('math-field').shadowRoot.activeElement?.matches('[part="keyboard-sink"]'));
    await page.keyboard.press('Control+z'); await finish(page);
    assert.notEqual(await field.evaluate(f => f.value), source);
    closeBounds((await publication(page)).geometry.viewport, { xMin: 90, xMax: 110, yMin: 190, yMax: 210 });
  });

  await t.test('refinement production: real ArrowRight pan → fit, source/history and no-op with redo', async t => {
    const page = await open(t, productOrigin), field = page.locator('math-field');
    await field.click();
    await page.waitForFunction(() => document.querySelector('math-field').shadowRoot.activeElement?.matches('[part="keyboard-sink"]'));
    await page.keyboard.type('(100,200)'); await finish(page);
    async function ready(revision) {
      await page.waitForFunction(revision => {
        const request = window.__workerTraffic.flatMap(w => w.requests).filter(m => m.type === 'evaluate').at(-1);
        const response = window.__workerTraffic.flatMap(w => w.responses).filter(m => m.type === 'result' && m.geometry).at(-1);
        return document.querySelector('.plot-panel').dataset.phase === 'ready'
          && request?.requestId === response?.requestId && response?.viewportRevision === revision
          && response.geometry.curves[0]?.source === document.querySelector('math-field').value;
      }, revision);
      return publication(page);
    }
    const source = await field.evaluate(f => f.value);
    let revision = (await publication(page)).viewportRevision, presses = 0;
    await page.getByRole('application', { name: 'Координатна площина графіка', exact: true }).focus();
    for (; presses < 24; presses++) { await page.keyboard.press('ArrowRight'); revision++; }
    let panned = await ready(revision);
    // The first rounding event depends on the actual integer renderer extent.
    // Keep real key presses; require the regression precondition explicitly.
    while (panned.geometry.viewport.xMax - panned.geometry.viewport.xMin === 20 && presses < 64) {
      await page.keyboard.press('ArrowRight'); presses++; panned = await ready(++revision);
    }
    const v = panned.geometry.viewport;
    assert.notEqual(v.xMax - v.xMin, 20, `no rounded span after ${presses} real keys at width ${v.width}`);
    assert.ok(Math.abs((v.xMax - v.xMin) / 20 - 1) < 1e-14);
    await fit(page).click(); const fitted = await ready(++revision);
    closeBounds(fitted.geometry.viewport, { xMin: 90, xMax: 110, yMin: 190, yMax: 210 });
    const marker = page.locator('.plot-board svg ellipse:visible');
    for (const [attribute, size] of [['cx', fitted.geometry.viewport.width], ['cy', fitted.geometry.viewport.height]])
      assert.ok(Math.abs(Number(await marker.getAttribute(attribute)) - size / 2) < 0.01);
    assert.equal(await page.locator('.plot-zoom-error').count(), 0);
    await undo(page).click(); assert.deepEqual((await ready(++revision)).geometry.viewport, v);
    await redo(page).click(); assert.deepEqual((await ready(++revision)).geometry.viewport, fitted.geometry.viewport);
    await page.getByRole('button', { name: 'Збільшити масштаб', exact: true }).click(); await ready(++revision);
    await undo(page).click(); await ready(++revision);
    assert.ok(await redo(page).isEnabled());
    const before = await publication(page), requests = await page.evaluate(() => window.__workerTraffic.flatMap(w => w.requests).filter(m => m.type === 'evaluate').length);
    await fit(page).focus(); await page.keyboard.press('Enter'); await page.keyboard.press('Space'); await frame(page);
    assert.deepEqual(await publication(page), before); assert.ok(await redo(page).isEnabled());
    assert.equal(await page.evaluate(() => window.__workerTraffic.flatMap(w => w.requests).filter(m => m.type === 'evaluate').length), requests);
    await redo(page).click(); closeBounds((await ready(++revision)).geometry.viewport, { xMin: 95, xMax: 105, yMin: 195, yMax: 205 });
    assert.equal(await field.evaluate(f => f.value), source);
    evidence.scenarios.push({ name: t.name, presses, panned: v, fitted: fitted.geometry.viewport });
  });

  await t.test('refinement: counterexample, real fractional zoom/mouse pan → fit, label and exact undo/redo/no-op', async t => {
    const page = await open(t);
    await page.evaluate(() => window.__plot.store.replaceDocument({ ...window.__plot.store.getSnapshot().document, viewport: { xMin: -17.30593607305937, xMax: 2.6940639269406312, yMin: -10, yMax: 10 }, items: (window.__plot.store.getSnapshot().document).items.map((item, index) => index===0 ? {...item, source: '(100,200)'} : item) }));
    await currentPlot(page, 'point', 'review counterexample');
    await fit(page).click(); await centered(page, [100, 200], { xMin: 90, xMax: 110, yMin: 190, yMax: 210 }, 'counterexample fitted');
    await page.evaluate(() => window.__plot.store.replaceDocument({ ...window.__plot.store.getSnapshot().document, viewport: { xMin: -0.1, xMax: 0.2, yMin: -0.1, yMax: 0.2 }, items: (window.__plot.store.getSnapshot().document).items.map((item, index) => index===0 ? {...item, source: '(1,2)', pointLabel: { text: 'Дробова точка', visible: true }} : item) }));
    await currentPlot(page, 'point', 'fractional initial');
    await page.getByRole('button', { name: 'Збільшити масштаб', exact: true }).click(); await currentPlot(page, 'point', 'fractional zoom');
    const zoomed = await plotSnapshot(page);
    const drag = await beginPan(page); await page.mouse.move(drag.x + 37, drag.y + 19); await page.mouse.up();
    await currentPlot(page, 'point', 'fractional mouse pan');
    const before = await plotSnapshot(page);
    assert.ok(before.snapshot.document.viewport.xMin < zoomed.snapshot.document.viewport.xMin);
    assert.ok(before.snapshot.document.viewport.yMin > zoomed.snapshot.document.viewport.yMin);
    assert.deepEqual(before.snapshot.history, { undoDepth: 2, redoDepth: 0, transactionActive: false });
    await fit(page).click(); await currentPlot(page, 'point', 'fractional fit');
    const after = await plotSnapshot(page), pub = await publication(page), v = after.snapshot.document.viewport;
    closeBounds(v, { xMin: 0.925, xMax: 1.075, yMin: 1.925, yMax: 2.075 });
    renderedPoint(after.stats, pub.geometry, [1, 2], true);
    async function fractionalLabel() {
      const label = page.locator('.plot-point-label'); await label.waitFor();
      assert.equal(await label.textContent(), 'Дробова точка');
      const r = await label.evaluate(el => {
        const a = el.getBoundingClientRect(), b = el.closest('.plot-surface').getBoundingClientRect();
        return { x: a.x - b.x, y: a.y - b.y, w: a.width, h: a.height, width: b.width, height: b.height,
          children: el.childElementCount, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight };
      });
      // At a rounded center, JSXGraph's screen coordinate can round to exactly
      // half-size while label projection lies an ulp to either side. Choose
      // the expected quadrant from distances in accepted mathematical bounds.
      const left = 1 - v.xMin, right = v.xMax - 1, top = v.yMax - 2, bottom = 2 - v.yMin;
      const sx = left / (v.xMax - v.xMin) * after.stats.width;
      const sy = top / (v.yMax - v.yMin) * after.stats.height;
      const gap = after.stats.points[0].size + 8;
      assert.equal(r.children, 0); assert.ok(r.scrollHeight <= r.clientHeight + 1);
      assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= r.width + 1 && r.y + r.h <= r.height + 1);
      assert.ok(Math.abs((left > right ? sx - r.x - r.w : r.x - sx) - gap) < 1, JSON.stringify({ r, v }));
      assert.ok(Math.abs((top > bottom ? sy - r.y - r.h : r.y - sy) - gap) < 1, JSON.stringify({ r, v }));
    }
    await fractionalLabel();
    for (const [min, max, size, coordinate] of [['xMin', 'xMax', after.stats.width, 1], ['yMin', 'yMax', after.stats.height, 2]]) {
      const oldSpan = before.snapshot.document.viewport[max] - before.snapshot.document.viewport[min];
      assert.ok(Math.abs((v[max] - v[min]) / oldSpan - 1) < 1e-13);
      assert.ok(Math.abs((coordinate - v[min]) / (v[max] - v[min]) * size - size / 2) < 1e-9);
    }
    assert.deepEqual(after.snapshot.document, { ...before.snapshot.document, viewport: v });
    assert.deepEqual(after.snapshot.history, { undoDepth: 3, redoDepth: 0, transactionActive: false });
    assert.deepEqual(after.snapshot.versions, { ...before.snapshot.versions, viewportRevision: before.snapshot.versions.viewportRevision + 1 });
    await undo(page).click(); await currentPlot(page, 'point', 'fractional fit undo');
    assert.deepEqual((await plotSnapshot(page)).snapshot.document, before.snapshot.document);
    await redo(page).click(); await currentPlot(page, 'point', 'fractional fit redo');
    assert.deepEqual((await plotSnapshot(page)).snapshot.document, after.snapshot.document);
    await page.evaluate(() => { window.__fractionFit = window.__plot.store.getSnapshot(); });
    const saved = await plotSnapshot(page);
    await fit(page).click(); await fit(page).click(); await frame(page);
    assert.equal(await page.evaluate(() => window.__fractionFit === window.__plot.store.getSnapshot()), true);
    assert.deepEqual(await plotSnapshot(page), saved);
    await fractionalLabel();
    await page.screenshot({ path: join(artifacts, 'fit-point-refinement-fraction.png'), fullPage: true });
    evidence.scenarios.push({ name: t.name, before: before.snapshot.document.viewport, after: v });
  });

  await t.test('independent bounds, offscreen eligibility, one atomic history/revision, renderer center and label', async t => {
    const page = await open(t);
    for (const [source, point, beforeBounds, expected] of [
      ['(2,4)', [2, 4], defaults, { xMin: -8, xMax: 12, yMin: -6, yMax: 14 }],
      ['(-3,-5)', [-3, -5], defaults, { xMin: -13, xMax: 7, yMin: -15, yMax: 5 }],
      ['(-2,3)', [-2, 3], { xMin: 2, xMax: 14, yMin: -12, yMax: 4 }, { xMin: -8, xMax: 4, yMin: -5, yMax: 11 }],
      ['(100,200)', [100, 200], defaults, { xMin: 90, xMax: 110, yMin: 190, yMax: 210 }],
    ]) {
      await page.evaluate(({ source, viewport }) => window.__plot.store.replaceDocument({ ...window.__plot.store.getSnapshot().document, viewport, items: (window.__plot.store.getSnapshot().document).items.map((item, index) => index===0 ? {...item, source: source, pointLabel: { text: 'Fit P', visible: true }, pointStyle: { color: '#176a58', size: 7, opacity: 0.75, marker: 'open' }} : item) }), { source, viewport: beforeBounds });
      await currentPlot(page, 'point', `${source} initial`);
      const before = await plotSnapshot(page); assert.ok(await fit(page).isEnabled());
      await fit(page).click(); const after = await centered(page, point, expected, `${source} fit`);
      assert.deepEqual(after.snapshot.document, { ...before.snapshot.document, viewport: expected });
      assert.deepEqual(after.snapshot.versions, { ...before.snapshot.versions, viewportRevision: before.snapshot.versions.viewportRevision + 1 });
      assert.deepEqual(after.snapshot.history, { undoDepth: 1, redoDepth: 0, transactionActive: false });
      await pointLabelGeometry(page, 'Fit P');
      await undo(page).click(); await currentPlot(page, 'point', `${source} undo`);
      assert.deepEqual((await plotSnapshot(page)).snapshot.document, before.snapshot.document);
      await redo(page).click(); await centered(page, point, expected, `${source} redo`);
    }
  });

  await t.test('centered no-op preserves snapshot/redo/revisions/publication and makes no Worker request', async t => {
    const page = await open(t); await input(page, '(0,0)'); await currentPlot(page, 'point', t.name);
    await page.evaluate(() => {
      const s = window.__plot.store;
      s.dispatch({ type: 'set-point-label', label: { text: 'redo me', visible: true } }); s.undo();
      window.__fitSnapshot = s.getSnapshot();
    });
    const before = await plotSnapshot(page), pub = await publication(page);
    assert.equal(before.snapshot.history.redoDepth, 1);
    await fit(page).click(); await fit(page).focus(); await page.keyboard.press('Enter'); await page.keyboard.press('Space'); await frame(page);
    assert.equal(await page.evaluate(() => window.__fitSnapshot === window.__plot.store.getSnapshot()), true);
    assert.deepEqual(await plotSnapshot(page), before); assert.deepEqual(await publication(page), pub);
    await redo(page).click(); assert.equal((await plotSnapshot(page)).snapshot.document.items.find(i => i.kind === 'math').pointLabel.text, 'redo me');
  });

  await t.test('execution-time fences despite stale React control; pending/source/viewport/epoch and old duplicate replies', async t => {
    const page = await open(t, origin, true); await input(page, '(100,200)'); await currentPlot(page, 'point', t.name);
    // Store mutation and DOM click in the same JS task: React has not committed
    // the disabled state. The session must still reject the stale target.
    for (const mutation of ['source', 'viewport', 'epoch', 'transaction', 'hidden', 'extent']) {
      const unchanged = await page.evaluate(mutation => {
        const s = window.__plot.store, button = document.querySelectorAll('.plot-zoom button')[3];
        const host = document.querySelector('.plot-board');
        if (mutation === 'source') s.setExpressionSource('(101,201)');
        if (mutation === 'viewport') s.dispatch({ type: 'set-viewport', viewport: { xMin: -20, xMax: 20, yMin: -10, yMax: 10 } });
        if (mutation === 'epoch') s.replaceDocument(s.getSnapshot().document);
        if (mutation === 'transaction') s.beginTransaction();
        if (mutation === 'hidden') s.dispatch({ type: 'set-expression-visible', visible: false });
        if (mutation === 'extent') host.style.width = `${host.getBoundingClientRect().width - 3}px`;
        const before = s.getSnapshot(); button.click(); const same = s.getSnapshot() === before;
        if (mutation === 'transaction') s.cancelTransaction();
        if (mutation === 'hidden') s.undo();
        if (mutation === 'extent') host.style.width = '';
        return same;
      }, mutation);
      assert.equal(unchanged, true, mutation); await currentPlot(page, 'point', `after ${mutation}`);
    }
    await page.evaluate(() => { window.__hold = true; window.__plot.store.setExpressionSource('(300,400)'); });
    await page.waitForFunction(() => window.__delayed.length > 0);
    assert.ok(await fit(page).isDisabled());
    await page.evaluate(() => {
      window.__fitOld = window.__delayed.slice();
      window.__plot.store.setExpressionSource('(500,600)');
      window.__plot.store.replaceDocument(window.__plot.store.getSnapshot().document);
      window.__fitOld.forEach(deliver => deliver());
    });
    assert.ok(await fit(page).isDisabled());
    await page.evaluate(() => { window.__hold = false; window.__delayed.splice(0).forEach(deliver => deliver()); });
    await currentPlot(page, 'point', 'latest source and epoch');
    await page.evaluate(() => window.__fitOld.forEach(deliver => deliver())); await frame(page);
    assert.ok(await fit(page).isEnabled());
    await fit(page).click(); await centered(page, [500, 600], { xMin: 480, xMax: 520, yMin: 590, yMax: 610 }, 'latest target after duplicate');
  });

  await t.test('disabled empty/curve/error/hidden/active numeric or mouse transaction, atomic numeric diagnostic and recovery', async t => {
    const page = await open(t); assert.ok(await fit(page).isDisabled());
    for (const source of ['x', '1+']) { await input(page, source); await finish(page); assert.ok(await fit(page).isDisabled()); }
    await input(page, '(100,200)'); await currentPlot(page, 'point', t.name);
    await page.getByRole('checkbox', { name: 'Показувати графік', exact: true }).uncheck(); assert.ok(await fit(page).isDisabled());
    await page.getByRole('checkbox', { name: 'Показувати графік', exact: true }).check(); assert.ok(await fit(page).isEnabled());
    await page.evaluate(() => window.__plot.store.beginTransaction()); assert.ok(await fit(page).isDisabled());
    await page.evaluate(() => window.__plot.store.cancelTransaction()); assert.ok(await fit(page).isEnabled());
    await beginPan(page); assert.ok(await fit(page).isDisabled()); await page.keyboard.press('Escape'); await page.mouse.up();
    await currentPlot(page, 'point', 'after mouse cancel'); assert.ok(await fit(page).isEnabled());
    await input(page, '(100,10^{17})'); await currentPlot(page, 'point', 'numeric refusal setup');
    const before = await plotSnapshot(page);
    await fit(page).click(); await page.getByRole('alert').filter({ hasText: 'Не вдалося підлаштувати' }).waitFor(); await frame(page);
    const after = await plotSnapshot(page);
    assert.deepEqual(after.snapshot, before.snapshot); assert.equal(after.requests, before.requests);
    assert.deepEqual(after.stats, before.stats);
    await input(page, '(100,200)'); await currentPlot(page, 'point', 'numeric recovery');
    await fit(page).click(); await centered(page, [100, 200], { xMin: 90, xMax: 110, yMin: 190, yMax: 210 }, 'numeric recovery fit');
    assert.equal(await page.locator('.plot-zoom-error').count(), 0);
  });

  await t.test('accepted screenshots, light/dark/narrow/resize, remount and disposed control cleanup', async t => {
    const page = await open(t);
    for (const theme of ['light', 'dark']) {
      await page.getByRole('combobox', { name: 'Тема', exact: true }).selectOption(theme);
      for (const [layout, width, height] of [['desktop', 1366, 768], ['narrow', 390, 844], ['return', 1366, 768]]) {
        await page.setViewportSize({ width, height });
        await page.evaluate(viewport => window.__plot.store.replaceDocument({ ...window.__plot.store.getSnapshot().document, viewport, items: (window.__plot.store.getSnapshot().document).items.map((item, index) => index===0 ? {...item, source: '(100,200)', pointLabel: { text: 'Центр (100, 200)', visible: true }} : item) }), defaults);
        await currentPlot(page, 'point', `${theme} ${layout} initial`);
        await fit(page).focus(); await page.keyboard.press('Enter');
        await centered(page, [100, 200], { xMin: 90, xMax: 110, yMin: 190, yMax: 210 }, `${theme} ${layout} screenshot`);
        await pointLabelGeometry(page, 'Центр (100, 200)');
        assert.equal(await fit(page).evaluate(b => b === document.activeElement && b.matches(':focus-visible')), true);
        await page.screenshot({ path: join(artifacts, `fit-point-${layout}-${theme}.png`), fullPage: true });
      }
    }
    for (let i = 0; i < 3; i++) {
      await page.evaluate(() => { window.__fitOldButton = document.querySelectorAll('.plot-zoom button')[3]; window.__plot.unmount(); });
      assert.equal((await plotSnapshot(page)).stats.active, 0);
      assert.equal(await page.evaluate(() => window.__workerTraffic.filter(w => !w.terminated).length), 0);
      const before = (await plotSnapshot(page)).snapshot;
      await page.evaluate(() => window.__fitOldButton.click()); assert.deepEqual((await plotSnapshot(page)).snapshot, before);
      await page.evaluate(() => window.__plot.mount());
      await centered(page, [100, 200], { xMin: 90, xMax: 110, yMin: 190, yMax: 210 }, `remount ${i}`);
      const traffic = (await plotSnapshot(page)).requests;
      await fit(page).click(); await frame(page);
      assert.equal((await plotSnapshot(page)).requests, traffic);
      assert.equal((await plotSnapshot(page)).stats.active, 1);
    }
    evidence.scenarios.push({ name: t.name, snapshot: (await plotSnapshot(page)).snapshot });
  });
});
