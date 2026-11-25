import { chooseTheme, tabToControl } from './disclosures.mjs';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { join } from 'node:path';
import { test } from 'node:test';
import { createPlotHarness, input, finish, publication, currentPlot, plotSnapshot, renderedGeometry,
  curveLabelGeometry, pointLabelGeometry, renderedPoint, beginPan } from './plot-helpers.mjs';

import { fitDiagnosticsPlugin, fitDiagnosticDestination, fitBrowserDiagnostics, diagnosed, fitScreenshot, preserveFitFailure } from './fit-diagnostics.mjs';

import { observeFitDelivery } from './fit-delivery.mjs';

const fit = page => page.getByRole('button', { name: 'Підлаштувати Y до кривої на поточному X', exact: true });
const pointFit = page => page.getByRole('button', { name: 'Підлаштувати вид до точки', exact: true });
const control = page => page.locator('.plot-curve-fit');
const undo = page => page.locator('.expression-visibility-controls').getByRole('button', { name: 'Скасувати останню зміну документа', exact: true });
const redo = page => page.locator('.expression-visibility-controls').getByRole('button', { name: 'Повторити останню зміну документа', exact: true });
const frame = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
const status = (page, value) => diagnosed(page, `fit status ${value}`, () =>
  page.waitForFunction(value => document.querySelector('.plot-curve-fit')?.dataset.status === value, value));
const fits = page => page.evaluate(() => window.__workerTraffic.flatMap(w => w.requests).filter(m => m.type === 'fit-request'));
const results = page => page.evaluate(() => window.__workerTraffic.flatMap(w => w.responses).filter(m => m.type === 'fit-result'));
const bounds = page => page.evaluate(() => window.__plot.store.getSnapshot().document.viewport);
const extent = page => page.locator('.plot-board').evaluate(el => { const r = el.getBoundingClientRect(); return [r.width, r.height]; });


async function create(page, source = '2x+1', viewport = { xMin: -2, xMax: 2, yMin: 100, yMax: 200 }) {
  await page.evaluate(({ source, viewport }) => window.__plot.store.replaceDocument({ ...window.__plot.store.getSnapshot().document, viewport, items: (window.__plot.store.getSnapshot().document).items.map((item, index) => index===0 ? {...item, source: source, visible: true, curveLabel: { text: 'Поточна крива', visible: true }, pointLabel: { text: 'Поточна точка', visible: true }} : item) }), { source, viewport });
  await diagnosed(page, `create ${source}: finish before fit`, () => finish(page));
  await diagnosed(page, `create ${source}: availability before fit`, () => page.waitForFunction(() => document.querySelector('.plot-curve-fit button')?.getAttribute('aria-disabled') === 'false'));
}

async function startHeld(page) {
  await page.evaluate(() => { window.__fitWire.hold = true; });
  await fit(page).click(); await status(page, 'pending');
  await diagnosed(page, 'held result before release', () => page.waitForFunction(() => window.__fitWire.held.length > 0));
}

async function fresh(page) {
  await page.waitForFunction(() => {
    const requests = window.__workerTraffic.flatMap(w => w.requests).filter(m => m.type === 'evaluate');
    const p = window.__workerTraffic.flatMap(w => w.responses).filter(m => m.type === 'result' && m.geometry).at(-1);
    const r = requests.at(-1), surface = document.querySelector('.plot-surface').getBoundingClientRect();
    const snapshot = window.__plot?.store.getSnapshot();
    return ['ready', 'partial', 'domain', 'error'].includes(document.querySelector('.plot-panel').dataset.phase)
      && r?.requestId === p?.requestId && r?.sessionId === p?.sessionId
      && p?.geometry.curves[0]?.source === document.querySelector('math-field').value
      && p.geometry.viewport.width === Math.floor(surface.width) && p.geometry.viewport.height === Math.floor(surface.height)
      && (!snapshot || (Object.keys(snapshot.versions).every(k => p[k] === snapshot.versions[k])
        && Object.keys(snapshot.document.viewport).every(k => p.geometry.viewport[k] === snapshot.document.viewport[k])));
  });
}

async function accepted(page, step, visible = true) {
  if (visible) await currentPlot(page, 'curve', step); else await fresh(page);
  const p = await publication(page), s = await plotSnapshot(page);
  renderedGeometry(s.stats, p.geometry.curves[0].result.value, p.geometry.viewport, true);
  if (visible) await curveLabelGeometry(page, 'Поточна крива', p, true);
  else assert.equal(await page.locator('.plot-curve-label').count(), 0);
  return s;
}

async function translatedAccepted(page) {
  await fresh(page);
  const p = await publication(page), s = await plotSnapshot(page), v = p.geometry.viewport;
  const g = p.geometry.curves[0].result.value;
  assert.deepEqual(s.stats.curves.map(c => c.x.map((x, i) => [x, c.y[i]])), g.segments);
  assert.equal(s.stats.width, v.width); assert.equal(s.stats.height, v.height);
  assert.deepEqual(s.stats.plotting, []);
  // At 1e12 the Float64 ulp already exceeds the ordinary fixture's absolute
  // 1e-11 coordinate oracle. Check the same 1e-7 CSS-pixel projection accuracy
  // as renderedGeometry, for both board edges and every rendered vertex.
  for (const [actual, expected, span, size] of [
    [s.stats.box[0], v.xMin, v.xMax - v.xMin, v.width], [s.stats.box[2], v.xMax, v.xMax - v.xMin, v.width],
    [s.stats.box[1], v.yMax, v.yMax - v.yMin, v.height], [s.stats.box[3], v.yMin, v.yMax - v.yMin, v.height],
  ]) assert.ok(Math.abs((actual - expected) / span * size) < 1e-7);
  for (const c of s.stats.curves) {
    assert.equal(c.advanced, false); assert.equal(c.smoothing, false); assert.equal(c.degree, 1);
    assert.match(c.d, /^\s*M/); assert.ok(!/[CQST]/i.test(c.d));
    for (let i = 0; i < c.x.length; i++) {
      assert.ok(Math.abs(c.screen[i][0] - (c.x[i] - v.xMin) * v.width / (v.xMax - v.xMin)) < 1e-7);
      assert.ok(Math.abs(c.screen[i][1] - (v.yMax - c.y[i]) * v.height / (v.yMax - v.yMin)) < 1e-7);
    }
  }
  const label = page.locator('.plot-curve-label'); await label.waitFor();
  assert.equal(await label.textContent(), 'Поточна крива');
  assert.equal(await label.evaluate(el => {
    const a = el.getBoundingClientRect(), b = el.closest('.plot-surface').getBoundingClientRect();
    return el.childElementCount === 0 && a.x >= b.x && a.y >= b.y && a.right <= b.right && a.bottom <= b.bottom;
  }), true);
  return s;
}

test('h: продуктовий curve-fit control → session → справжній Worker → accepted geometry/labels', { timeout: 180000 }, async t => {
  const { artifacts, evidence, open, productOrigin, browser } = await createPlotHarness(t, 'fit-curve', [fitDiagnosticsPlugin()]);
  const lifecycle = await fitBrowserDiagnostics(browser, artifacts, t.name);
  async function observed(t, product = false) {
    // open() navigates immediately; reload once after installing the test-only
    // delivery observer, before starting any expression or fit.
    const page = await open(t, product ? productOrigin : undefined);
    fitDiagnosticDestination(page, artifacts, { lifecycle, test: t.name });
    await observeFitDelivery(page); await page.reload(); await page.locator('math-field').waitFor();
    return page;
  }

  await t.test('production: real MathLive/Tab/Enter/Space, focus, exact undo/redo and independent editor history', async t => {
    const page = await observed(t, true), field = page.locator('math-field');
    assert.ok(await fit(page).isDisabled());
    await field.click();
    await page.waitForFunction(() => document.querySelector('math-field').shadowRoot.activeElement?.matches('[part="keyboard-sink"]'));
    await page.keyboard.type('2x+1'); await fresh(page);
    await page.waitForFunction(() => document.querySelector('.plot-curve-fit button').getAttribute('aria-disabled') === 'false');
    assert.ok(await pointFit(page).isDisabled());
    await pointFit(page).focus(); await tabToControl(page,fit(page));
    assert.equal(await fit(page).evaluate(el => el === document.activeElement && el.matches(':focus-visible')), true);
    await page.evaluate(() => { window.__fitWire.hold = true; });
    await page.keyboard.press('Enter'); await status(page, 'pending');
    assert.ok(await fit(page).isDisabled());
    assert.equal(await fit(page).evaluate(el => el === document.activeElement), true);
    await page.keyboard.press('Space'); await page.keyboard.press('Enter');
    await diagnosed(page, 'held result before release', () => page.waitForFunction(() => window.__fitWire.held.length > 0));
    assert.equal((await fits(page)).length, 1);
    await tabToControl(page,pointFit(page),32,'Shift+Tab'); assert.equal(await pointFit(page).evaluate(el => el === document.activeElement), true);
    await tabToControl(page,fit(page));
    await page.evaluate(() => window.__fitWire.release()); await status(page, 'applied'); await fresh(page);
    assert.equal(await fit(page).evaluate(el => el === document.activeElement), true);
    const fitted = (await publication(page)).geometry.viewport;
    assert.ok(Math.abs(fitted.yMin + 21) < 1e-11 && Math.abs(fitted.yMax - 23) < 1e-11);
    assert.equal(fitted.xMin, -10); assert.equal(fitted.xMax, 10);
    await undo(page).click(); await fresh(page);
    assert.equal((await publication(page)).geometry.viewport.yMin, -10); assert.ok(await undo(page).isDisabled());
    await redo(page).click(); await fresh(page); assert.deepEqual((await publication(page)).geometry.viewport, fitted);
    await fit(page).focus(); await page.keyboard.press('Space'); await status(page, 'no-op');
    await field.click();
    await page.waitForFunction(() => document.querySelector('math-field').shadowRoot.activeElement?.matches('[part="keyboard-sink"]'));
    await page.keyboard.press('Control+a'); await page.keyboard.type('x'); await fresh(page);
    const source = await field.evaluate(f => f.value);
    await undo(page).click(); await fresh(page); assert.equal(await field.evaluate(f => f.value), source);
    await redo(page).click(); await fresh(page); assert.equal(await field.evaluate(f => f.value), source);
    assert.deepEqual((await publication(page)).geometry.viewport, fitted);
    await field.click();
    await page.waitForFunction(() => document.querySelector('math-field').shadowRoot.activeElement?.matches('[part="keyboard-sink"]'));
    await page.keyboard.press('Control+z'); await fresh(page);
    assert.notEqual(await field.evaluate(f => f.value), source);
    assert.deepEqual((await publication(page)).geometry.viewport, fitted);
    evidence.scenarios.push({ name: t.name, fitted });
  });

  for (const [source, value] of [
    ['10', 10], ['5+5', 10], ['100/10', 10], ['20-10', 10], ['\\operatorname{sigmoid}(0)*20', 10],
    ['-(5+5)', -10], ['20-30', -10], ['(2+3)*(4-2)', 10],
  ]) await t.test(`refinement: real button/Worker arithmetic constant ${source}`, async t => {
    const page = await observed(t); await create(page, source);
    const before = (await plotSnapshot(page)).snapshot;
    await diagnosed(page, `constant ${source}: click before fit`, () => fit(page).click());
    await diagnosed(page, `constant ${source}: terminal fit status`, () =>
      page.waitForFunction(() => ['applied', 'no-op', 'failed'].includes(document.querySelector('.plot-curve-fit').dataset.status)));
    assert.equal(await control(page).getAttribute('data-status'), 'applied', await control(page).textContent());
    const after = await accepted(page, `constant ${source}`), v = after.snapshot.document.viewport;
    assert.deepEqual(v, { xMin: -2, xMax: 2, yMin: value - 0.55, yMax: value + 0.55 });
    assert.deepEqual(after.snapshot.versions, { ...before.versions, viewportRevision: before.versions.viewportRevision + 1 });
    assert.deepEqual(after.snapshot.history, { undoDepth: 1, redoDepth: 0, transactionActive: false });
    const r = (await results(page)).at(-1);
    assert.equal(r.result.status, 'estimated'); assert.deepEqual(r.singleton, { basis: 'independent-of-x', value });
    assert.deepEqual(r.snapshot.accuracy, { absoluteTolerance: 1e-14, relativeTolerance: 0.001 });
    evidence.scenarios.push({ name: t.name, source, viewport: v });
  });

  await t.test('refinement: fallback font, readable scrollable transport notice, keyboard retry and stable extent', async t => {
    const page = await observed(t);
    // A wider installed fallback reproduces a wrapped control label without
    // changing the product font size, notice text or 360px viewport.
    await page.addStyleTag({ content: ':root { font-family: "DejaVu Sans", sans-serif; }' });
    for (const theme of ['light', 'dark']) for (const [width, height, size] of [
      [360, 800, 'narrow'], [1366, 768, 'desktop'], [960, 500, 'compact'],
    ]) {
      await chooseTheme(page,theme);
      await page.setViewportSize({ width, height });
      await create(page, '2x+1', { xMin: -2, xMax: 2, yMin: -10, yMax: 10 }); await accepted(page, 'fallback idle');
      const idleExtent = await extent(page);
      await startHeld(page); assert.deepEqual(await extent(page), idleExtent);
      const pending = await page.locator('.plot-notice').evaluate(el => ({ scroll: el.scrollHeight, client: el.clientHeight }));
      await fitScreenshot(page, { path: join(artifacts, `fit-curve-refinement-pending-${theme}-${size}.png`) });
      assert.ok(pending.scroll <= pending.client + 1, JSON.stringify(pending));
      await page.evaluate(() => window.__fitWire.release()); await status(page, 'applied'); await accepted(page, 'fallback applied');
      await page.evaluate(() => { window.__fitWire.transport = true; });
      await fit(page).click(); await status(page, 'failed');
      const notice = page.locator('.plot-curve-fit > p'), error = page.locator('.plot-fit-error');
      const transport = await notice.evaluate(el => ({ scroll: el.scrollHeight, client: el.clientHeight,
        width: el.clientWidth, scrollWidth: el.scrollWidth, height: el.getBoundingClientRect().height,
        overflow: getComputedStyle(el).overflowY }));
      assert.equal(transport.height, 40); assert.equal(transport.overflow, 'auto');
      assert.ok(transport.scrollWidth <= transport.width + 1, JSON.stringify(transport));
      assert.equal(await error.getAttribute('role'), 'status');
      assert.equal(await error.getAttribute('aria-live'), 'polite');
      assert.ok((await error.textContent()).trim().length > 0);
      assert.ok((await fit(page).getAttribute('aria-describedby')).split(' ').includes(await error.getAttribute('id')));
      const beforeScroll = (await plotSnapshot(page)).snapshot;
      // Long diagnostics may scroll inside the fixed notice. Reach their last
      // line with native input and prove that neither text nor plot is clipped.
      await notice.scrollIntoViewIfNeeded();
      const box = await notice.boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      if (transport.scroll > transport.client) {
        await page.mouse.wheel(0, transport.scroll);
        await page.waitForFunction(() => {
          const el = document.querySelector('.plot-curve-fit > p');
          return el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
        });
      }
      const readable = await error.evaluate(el => {
        const r = el.getBoundingClientRect(), host = el.closest('.plot-notice'), n = host.getBoundingClientRect();
        const css = getComputedStyle(el);
        return { contained: r.top >= n.top + host.clientTop && r.bottom <= n.top + host.clientTop + host.clientHeight
          && r.left >= n.left && r.right <= n.right,
          font: parseFloat(css.fontSize), line: parseFloat(css.lineHeight), overflow: el.scrollWidth <= el.clientWidth + 1 };
      });
      assert.ok(readable.contained && readable.overflow && readable.font >= 13 && readable.line >= readable.font, JSON.stringify(readable));
      assert.deepEqual((await plotSnapshot(page)).snapshot, beforeScroll);
      await fitScreenshot(page, { path: join(artifacts, `fit-curve-refinement-transport-${theme}-${size}.png`) });
      assert.deepEqual(await extent(page), idleExtent);
      await page.evaluate(() => { window.__fitWire.transport = false; });
      await fit(page).focus(); await page.keyboard.press('Tab');
      const retry = page.getByRole('button', { name: 'Відновити обчислення', exact: true });
      assert.equal(await retry.evaluate(el => {
        const r = el.getBoundingClientRect(), n = el.closest('.plot-notice').getBoundingClientRect();
        return el === document.activeElement && el.matches(':focus-visible') && !el.disabled
          && r.top >= n.top && r.bottom <= n.bottom && r.left >= n.left && r.right <= n.right
          && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === el;
      }), true);
      await page.keyboard.press('Enter');
      assert.equal(await fit(page).evaluate(el => el === document.activeElement), true);
      await diagnosed(page, `recovery availability ${theme}/${size}`, () => page.waitForFunction(() => document.querySelector('.plot-curve-fit button').getAttribute('aria-disabled') === 'false'));
      assert.deepEqual(await extent(page), idleExtent);
      evidence.scenarios.push({ name: t.name, theme, size, transport, readable, idleExtent });
    }
  });

  await t.test('automatic accuracy: independent normal/constant/singleton/tiny/large-offset examples and old-Y independence', async t => {
    const page = await observed(t);
    for (const [source, xMax, expected, tolerance, singleton] of [
      ['2x+1', 2, [-3.4, 5.4], 1e-11], ['x^2', 2, [-0.2, 4.2], 0.0045],
      ['2+1', 2, [2.45, 3.55], 0, 'independent-of-x'],
      ['\\sqrt{x}', 0, [-0.55, 0.55], 0, 'singleton-domain'],
      ['10^{-12}x^2', 2, [-0.2e-12, 4.2e-12], 1.6e-14],
      ['10^{12}+10^8x', 2, [1e12 - 2.2e8, 1e12 + 2.2e8], 0.02],
    ]) {
      const fitted = [];
      for (const [yMin, yMax] of [[100, 200], [-200, -100]]) {
        await create(page, source, { xMin: -2, xMax, yMin, yMax });
        const before = await plotSnapshot(page), oldExtent = await extent(page);
        await fit(page).click(); await status(page, 'applied');
        const after = source === '10^{12}+10^8x' ? await translatedAccepted(page)
          : await accepted(page, source, singleton !== 'singleton-domain');
        const v = after.snapshot.document.viewport;
        assert.equal(v.xMin, -2); assert.equal(v.xMax, xMax);
        assert.ok(Math.abs(v.yMin - expected[0]) <= tolerance && Math.abs(v.yMax - expected[1]) <= tolerance, JSON.stringify({ source, v, expected }));
        assert.deepEqual(after.snapshot.document, { ...before.snapshot.document, viewport: v });
        assert.deepEqual(after.snapshot.versions, { ...before.snapshot.versions, viewportRevision: before.snapshot.versions.viewportRevision + 1 });
        assert.deepEqual(after.snapshot.history, { undoDepth: 1, redoDepth: 0, transactionActive: false });
        assert.deepEqual(await extent(page), oldExtent);
        const request = (await fits(page)).at(-1), result = (await results(page)).at(-1);
        assert.deepEqual(request.snapshot.accuracy, { absoluteTolerance: 1e-14, relativeTolerance: 0.001 });
        assert.equal(result.result.status, 'estimated'); assert.equal(result.singleton?.basis, singleton);
        fitted.push(v);
      }
      assert.deepEqual(fitted[0], fitted[1], source);
      evidence.scenarios.push({ source, expected, tolerance, fitted: fitted[0] });
    }
  });

  await t.test('offscreen/partial/domain: independent analysis, current geometry, domain gaps and label', async t => {
    const page = await observed(t);
    await create(page); const offscreen = (await publication(page)).geometry.curves[0].result.value;
    assert.equal(offscreen.segments.length, 0); assert.ok(offscreen.gaps.some(g => g.reason === 'offscreen'));
    assert.equal(await page.locator('.plot-curve-label').count(), 0);
    await fit(page).click(); await status(page, 'applied'); await accepted(page, 'offscreen fitted');
    await create(page, '\\sqrt{x}');
    const phase = await page.locator('.plot-panel').getAttribute('data-phase');
    assert.ok(['partial', 'domain', 'ready'].includes(phase));
    assert.ok(await fit(page).isEnabled());
    await fit(page).click(); await status(page, 'applied'); await accepted(page, 'sqrt fitted');
    const g = (await publication(page)).geometry.curves[0].result.value;
    assert.ok(g.gaps.some(g => g.reason === 'domain' && g.xMin < 0));
    assert.ok(g.segments.flat().every(([x]) => x >= 0));
    const v = await bounds(page);
    assert.ok(Math.abs(v.yMin + Math.sqrt(2) * 0.05) < 1e-10);
    assert.ok(Math.abs(v.yMax - Math.sqrt(2) * 1.05) < 1e-10);
    // A genuine partial display can request independent analysis; its vertices
    // cannot authorize a partial fit near a pole.
    await create(page, '1/x', { xMin: -2, xMax: 2, yMin: -1, yMax: 1 });
    assert.equal(await page.locator('.plot-panel').getAttribute('data-phase'), 'partial');
    const before = (await plotSnapshot(page)).snapshot;
    await fit(page).click(); await status(page, 'failed');
    assert.deepEqual((await plotSnapshot(page)).snapshot, before);
    assert.match(await control(page).textContent(), /бюджету|скінченні межі/);
  });

  await t.test('failure diagnostics: actual empty/budget/unresolved/numeric and transport, stable extent, redo and explicit recovery', async t => {
    const page = await observed(t);
    for (const [source, viewport, message] of [
      ['\\sqrt{x}', { xMin: -2, xMax: -1, yMin: -1, yMax: 1 }, /немає визначених значень/],
      ['1/x', { xMin: -2, xMax: 2, yMin: -1, yMax: 1 }, /бюджету/],
      ['1/(x-1)', { xMin: 1, xMax: 1 + Number.EPSILON, yMin: -1, yMax: 1 }, /скінченні межі/],
      ['10^{12}+x', { xMin: -2, xMax: 2, yMin: -1, yMax: 1 }, /числовою точністю/],
    ]) {
      await create(page, source, viewport);
      await page.evaluate(() => { const s = window.__plot.store; s.dispatch({ type: 'set-point-label', label: { text: 'redo', visible: true } }); s.undo(); });
      const before = await plotSnapshot(page), oldExtent = await extent(page);
      await fit(page).click(); await status(page, 'failed');
      assert.match(await control(page).textContent(), message, source);
      assert.doesNotMatch(await control(page).textContent(), /необмежен/);
      assert.deepEqual((await plotSnapshot(page)).snapshot, before.snapshot); assert.equal(before.snapshot.history.redoDepth, 1);
      assert.deepEqual(await extent(page), oldExtent); assert.ok(await fit(page).isEnabled());
      evidence.scenarios.push({ source, message: await control(page).textContent(), outcome: (await results(page)).at(-1)?.result.status });
    }
    await create(page);
    await page.evaluate(() => { window.__fitWire.transport = true; });
    const before = (await plotSnapshot(page)).snapshot, oldExtent = await extent(page);
    await fit(page).click(); await status(page, 'failed');
    assert.match(await control(page).textContent(), /фоновий аналіз/);
    assert.deepEqual((await plotSnapshot(page)).snapshot, before); assert.deepEqual(await extent(page), oldExtent);
    await page.evaluate(() => { window.__fitWire.transport = false; });
    await page.getByRole('button', { name: 'Відновити обчислення', exact: true }).click();
    assert.equal(await fit(page).evaluate(el => el === document.activeElement), true, 'retry returns focus to the persistent fit control');
    await status(page, 'idle'); await page.waitForFunction(() => document.querySelector('.plot-curve-fit button').getAttribute('aria-disabled') === 'false');
    await fit(page).click(); await status(page, 'applied'); await accepted(page, 'recovered');
  });

  await t.test('no-op with redo, exact undo/redo, duplicate and no automatic fit/render loop', async t => {
    const page = await observed(t); await create(page);
    const initial = (await plotSnapshot(page)).snapshot;
    await fit(page).click(); await status(page, 'applied'); await accepted(page, 'fit history');
    const fitted = (await plotSnapshot(page)).snapshot;
    await undo(page).click(); await accepted(page, 'undo fit', false);
    assert.deepEqual((await plotSnapshot(page)).snapshot.document, initial.document);
    await redo(page).click(); await accepted(page, 'redo fit');
    assert.deepEqual((await plotSnapshot(page)).snapshot.document, fitted.document);
    await page.evaluate(() => { const s = window.__plot.store; s.dispatch({ type: 'set-point-label', label: { text: 'redo', visible: true } }); s.undo(); window.__saved = s.getSnapshot(); });
    const before = await plotSnapshot(page), p = await publication(page), count = (await fits(page)).length;
    await fit(page).click(); await status(page, 'no-op'); await frame(page);
    assert.equal(await page.evaluate(() => window.__saved === window.__plot.store.getSnapshot()), true);
    assert.deepEqual(await plotSnapshot(page), before); assert.deepEqual(await publication(page), p);
    assert.equal((await fits(page)).length, count + 1);
    await page.evaluate(() => window.__fitWire.duplicate()); await frame(page);
    assert.deepEqual(await plotSnapshot(page), before); assert.equal((await fits(page)).length, count + 1);
    assert.ok(await redo(page).isEnabled()); await redo(page).click();
    assert.equal((await plotSnapshot(page)).snapshot.document.items.find(i => i.kind === 'math').pointLabel.text, 'redo');
  });

  await t.test('pending leaves editor/pan/zoom/Home active; each cancels, stale/duplicate delivery cannot change newer target', async t => {
    const page = await observed(t);
    for (const action of ['editor', 'keyboard-pan', 'mouse-pan', 'zoom', 'Home', 'resize', 'hidden', 'transaction']) {
      await create(page); await startHeld(page);
      const old = await bounds(page);
      assert.ok(await page.getByRole('button', { name: 'Збільшити масштаб', exact: true }).isEnabled());
      assert.ok(await page.getByRole('button', { name: 'Початковий вид', exact: true }).isEnabled());
      if (action === 'editor') {
        await page.locator('math-field').click();
        await page.waitForFunction(() => document.querySelector('math-field').shadowRoot.activeElement?.matches('[part="keyboard-sink"]'));
        await page.keyboard.press('Control+a'); await page.keyboard.type('x');
      }
      if (action === 'keyboard-pan') { await page.locator('.plot-board').focus(); await page.keyboard.press('ArrowRight'); }
      if (action === 'mouse-pan') { const drag = await beginPan(page); await page.mouse.move(drag.x + 20, drag.y + 10); await page.mouse.up(); }
      if (action === 'zoom') await page.getByRole('button', { name: 'Збільшити масштаб', exact: true }).click();
      if (action === 'Home') await page.getByRole('button', { name: 'Початковий вид', exact: true }).click();
      if (action === 'resize') await page.setViewportSize({ width: page.viewportSize().width === 1366 ? 1280 : 1366, height: 768 });
      if (action === 'hidden') await page.getByLabel('Показувати графік', { exact: true }).uncheck();
      if (action === 'transaction') await page.evaluate(() => window.__plot.store.beginTransaction());
      await page.waitForFunction(() => document.querySelector('.plot-curve-fit').dataset.status !== 'pending');
      if (action === 'transaction') {
        assert.ok(await fit(page).isDisabled());
        await page.evaluate(() => window.__plot.store.cancelTransaction());
      }
      const after = (await plotSnapshot(page)).snapshot;
      await page.evaluate(() => { window.__fitWire.release(); window.__fitWire.duplicate(); }); await frame(page);
      assert.deepEqual((await plotSnapshot(page)).snapshot, after, action);
      assert.equal(await control(page).locator('[data-fit-message]').textContent(), '', action);
      assert.ok(await page.evaluate(() => window.__workerTraffic.filter(w => w.requests.some(r => r.type === 'fit-request')).at(-1).terminated), action);
      if (['zoom', 'Home', 'keyboard-pan', 'mouse-pan'].includes(action)) assert.notDeepEqual(after.document.viewport, old);
      evidence.scenarios.push({ action, viewport: after.document.viewport });
    }
  });

  await t.test('new target clears prior failure; execution-time stale button/duplicate activation is guarded by session', async t => {
    const page = await observed(t); await create(page, '\\sqrt{x}', { xMin: -2, xMax: -1, yMin: -1, yMax: 1 });
    await fit(page).click(); await status(page, 'failed');
    await input(page, '2x+1'); await finish(page);
    assert.equal(await control(page).locator('[data-fit-message]').textContent(), '');
    const count = (await fits(page)).length;
    await page.evaluate(() => {
      // Same task: React still presents the old enabled control.
      window.__plot.store.dispatch({ type: 'set-expression-visible', visible: false });
      document.querySelector('.plot-curve-fit button').click();
    }); await frame(page);
    assert.equal((await fits(page)).length, count);
    await create(page); await page.evaluate(() => {
      window.__fitWire.hold = true;
      const b = document.querySelector('.plot-curve-fit button'); b.click(); b.click(); b.click();
    }); await status(page, 'pending'); await diagnosed(page, 'held result before release', () => page.waitForFunction(() => window.__fitWire.held.length > 0));
    assert.equal((await fits(page)).length, count + 1);
    await page.evaluate(() => window.__fitWire.release()); await status(page, 'applied'); await accepted(page, 'guarded duplicate');
    assert.equal((await plotSnapshot(page)).snapshot.history.undoDepth, 1);
  });

  await t.test('availability for empty/invalid/hidden, and compact desktop keeps plane/controls inside panel', async t => {
    const page = await observed(t);
    assert.ok(await fit(page).isDisabled());
    assert.equal(await page.locator('.plot-notice [role="status"]').count(), 1, 'idle fit has no empty semantic status');
    await input(page, 'x+q'); await page.waitForFunction(() => document.querySelector('.plot-panel').dataset.phase === 'error');
    assert.ok(await fit(page).isDisabled()); await fit(page).focus(); await page.keyboard.press('Enter');
    assert.equal((await fits(page)).length, 0);
    await input(page, ''); await page.waitForFunction(() => document.querySelector('.plot-panel').dataset.phase === 'empty');
    assert.ok(await fit(page).isDisabled());
    await page.setViewportSize({ width: 960, height: 500 });
    await create(page, '2x+1', { xMin: -2, xMax: 2, yMin: -10, yMax: 10 }); await accepted(page, 'compact desktop');
    assert.equal(await page.locator('.panel-graphs .panel-content').evaluate(el => el.scrollHeight <= el.clientHeight + 1), true);
    await fit(page).click(); await status(page, 'applied'); await accepted(page, 'compact fitted');
    await page.getByLabel('Показувати графік', { exact: true }).uncheck(); assert.ok(await fit(page).isDisabled());
  });

  await t.test('read-only failed-wait diagnostic: original error, captured/current intent, held delivery and document unchanged', async t => {
    const page = await observed(t); await create(page); await startHeld(page);
    const before = await page.evaluate(() => {
      window.__diagnosticBefore = { snapshot: window.__plot.store.getSnapshot(), held: window.__fitWire.held.slice() };
      const { at, ...state } = window.__fitTrace.read(); return state;
    });
    const error = new Error('synthetic failed wait for read-only regression');
    let captured;
    await assert.rejects(preserveFitFailure(page, 'diagnostic regression', error, async (_path, json) => { captured = JSON.parse(json); }),
      observed => observed === error);
    assert.equal(captured.stage, 'diagnostic regression');
    assert.equal(captured.diagnostic.ui.fit, 'pending');
    const live = captured.diagnostic.sessions.findLast(session => !session.disposed);
    assert.equal(live.fit.pending.sameKey, true); assert.equal(live.fit.pending.samePublication, true);
    assert.equal(live.fit.lane.state.phase, 'waiting'); assert.equal(live.fit.lane.timerArmed, true);
    assert.equal(captured.diagnostic.held.length, 1);
    assert.equal(captured.diagnostic.held[0].requestId, live.fit.lane.active.request.requestId);
    assert.ok(captured.diagnostic.events.some(e => e.event === 'intent-captured'
      && e.data.publication.metadata.requestId === live.accepted.publication.metadata.requestId));
    const after = await page.evaluate(() => {
      const saved = window.__diagnosticBefore;
      if (saved.snapshot !== window.__plot.store.getSnapshot()
        || saved.held.length !== window.__fitWire.held.length
        || saved.held.some((delivery, i) => delivery !== window.__fitWire.held[i])) throw new Error('Diagnostic mutated document or deliveries');
      const { at, ...state } = window.__fitTrace.read(); return state;
    });
    assert.deepEqual(after, before);
    await page.evaluate(() => window.__fitWire.release()); await status(page, 'applied'); await accepted(page, 'after read-only diagnostic');
    assert.equal((await plotSnapshot(page)).snapshot.history.undoDepth, 1);
    evidence.scenarios.push({ kind: 'read-only-diagnostic', captured: live, held: captured.diagnostic.held });
  });

  await t.test('screenshot regression: pending panel capture keeps extent; controlled 1x1 transient cancels and rejects stale result', async t => {
    const page = await observed(t);
    const viewport = { width: 360, height: 800 };
    await page.setViewportSize(viewport);
    await chooseTheme(page,'dark');
    await create(page); await accepted(page, 'screenshot regression initial', false); await startHeld(page);
    const before = (await plotSnapshot(page)).snapshot, plane = await extent(page);
    const start = await page.evaluate(() => performance.now());
    await fitScreenshot(page, { path: join(artifacts, 'fit-curve-pending-regression.png') });
    const captured = await page.evaluate(start => {
      const trace = window.__fitTrace.read();
      return { session: trace.sessions.findLast(s => !s.disposed),
        events: trace.events.filter(e => e.at >= start), held: trace.held };
    }, start);
    assert.equal(captured.session.fit.state.status, 'pending');
    assert.equal(captured.held.length, 1);
    for (const event of captured.events) {
      if (event.event === 'session-resize') assert.deepEqual([event.data.next.width, event.data.next.height], plane);
      if (event.event === 'browser-resize') assert.deepEqual({ width: event.data.width, height: event.data.height }, viewport);
      assert.notEqual(event.event, 'command-cancel');
    }
    assert.deepEqual(await extent(page), plane); assert.deepEqual((await plotSnapshot(page)).snapshot, before);
    await page.evaluate(() => window.__fitWire.release()); await status(page, 'applied'); await accepted(page, 'panel screenshot released');
    assert.equal((await plotSnapshot(page)).snapshot.history.undoDepth, 1);

    // Reproduce Chromium's measured transient with real resize delivery. The
    // product must STILL cancel, even when the exact original extent returns.
    await create(page); await accepted(page, 'controlled transient initial', false); await startHeld(page);
    const unchanged = (await plotSnapshot(page)).snapshot;
    const intent = await page.evaluate(() => window.__fitTrace.read().sessions.findLast(s => !s.disposed).fit.pending.intentId);
    await page.setViewportSize({ width: 1, height: 1 });
    await diagnosed(page, 'controlled 1x1 cancellation', () => page.waitForFunction(() =>
      window.__fitTrace.read().sessions.findLast(s => !s.disposed).fit.state.status === 'cancelled'));
    await page.setViewportSize(viewport); await accepted(page, 'controlled transient restored', false);
    await page.evaluate(() => { window.__fitWire.release(); window.__fitWire.duplicate(); }); await frame(page);
    const restored = await page.evaluate(() => window.__fitTrace.read());
    const live = restored.sessions.findLast(s => !s.disposed);
    assert.deepEqual(live.fit.state, { status: 'cancelled', intentId: intent });
    assert.deepEqual((await plotSnapshot(page)).snapshot, unchanged);
    assert.deepEqual(await extent(page), plane); assert.equal(unchanged.history.undoDepth, 0);
    const invalidated = restored.events.findLast(e => e.event === 'session-resize' && e.data.next.width === 0);
    assert.deepEqual(invalidated.data.previous, { width: Math.floor(plane[0]), height: Math.floor(plane[1]) });
    assert.equal(invalidated.data.actual.width,0);assert.ok(invalidated.data.actual.height>=0);assert.deepEqual(invalidated.data.actual,invalidated.data.next);
    assert.equal(invalidated.data.session.fit.state.status, 'pending'); assert.ok(invalidated.data.stack);
    assert.ok(restored.events.some(e => e.event === 'interactive-clear' && e.data.reason === 'cancelled'));
    assert.equal(restored.events.some(e => e.event === 'fit-fail'), false);
    evidence.scenarios.push({ kind: 'screenshot-transient-regression', extent: plane,
      captureEvents: captured.events, invalidated: { ...invalidated, data: { ...invalidated.data, session: undefined } } });
  });

  await t.test('both themes/narrow: stable pending/error geometry, focus, contrast, current curve and point labels/screenshots', async t => {
    const page = await observed(t);
    for (const theme of ['light', 'dark']) for (const narrow of [false, true]) {
      await chooseTheme(page,theme);
      await page.setViewportSize(narrow ? { width: 360, height: 800 } : { width: 1366, height: 768 });
      await create(page, '2x+1', { xMin: -2, xMax: 2, yMin: -10, yMax: 10 });
      await accepted(page, `${theme}/${narrow} before fit`); await startHeld(page);
      const pendingExtent = await extent(page);
      await fit(page).focus(); assert.equal(await fit(page).evaluate(el => el === document.activeElement), true);
      assert.equal(await page.locator('.plot-notice').evaluate(el => el.scrollHeight <= el.clientHeight + 1), true);
      await fitScreenshot(page, { path: join(artifacts, `fit-curve-pending-${theme}-${narrow ? 'narrow' : 'desktop'}.png`) });
      await page.evaluate(() => window.__fitWire.release()); await status(page, 'applied'); await accepted(page, `${theme}/${narrow}`);
      assert.deepEqual(await extent(page), pendingExtent);
      const rect = await fit(page).boundingBox(); assert.ok(rect.x >= 0 && rect.x + rect.width <= page.viewportSize().width);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await fit(page).scrollIntoViewIfNeeded(); await fitScreenshot(page, { path: join(artifacts, `fit-curve-${theme}-${narrow ? 'narrow' : 'desktop'}.png`) });
      await create(page, '1/x', { xMin: -2, xMax: 2, yMin: -1, yMax: 1 });
      const beforeFailure = await accepted(page, 'failure current geometry'), failureExtent = await extent(page);
      await fit(page).click(); await status(page, 'failed');
      assert.deepEqual((await plotSnapshot(page)).snapshot, beforeFailure.snapshot);
      assert.deepEqual(await extent(page), failureExtent); await accepted(page, 'failure kept geometry');
      const contrast = await control(page).locator('[role="status"]').evaluate(el => {
        const luminance = color => color.match(/[\d.]+/g).slice(0, 3).map(n => Number(n) / 255)
          .map(n => n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4)
          .reduce((sum, n, i) => sum + n * [0.2126, 0.7152, 0.0722][i], 0);
        const a = luminance(getComputedStyle(el).color), b = luminance(getComputedStyle(el.closest('.panel')).backgroundColor);
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      });
      assert.ok(contrast >= 4.5);
      assert.equal(await page.locator('.plot-notice').evaluate(el => el.scrollHeight <= el.clientHeight + 1), true);
      await fitScreenshot(page, { path: join(artifacts, `fit-curve-error-${theme}-${narrow ? 'narrow' : 'desktop'}.png`) });
      await input(page, '(100,200)'); await currentPlot(page, 'point', 'point regression');
      assert.ok(await fit(page).isDisabled()); assert.ok(await pointFit(page).isEnabled());
      await pointFit(page).click(); await currentPlot(page, 'point', 'point fitted');
      const now = await plotSnapshot(page), p = await publication(page);
      renderedPoint(now.stats, p.geometry, [100, 200], true); await pointLabelGeometry(page, 'Поточна точка');
      assert.ok(Math.abs((now.snapshot.document.viewport.xMin + now.snapshot.document.viewport.xMax) / 2 - 100) < 1e-11);
      await fitScreenshot(page, { path: join(artifacts, `fit-curve-point-${theme}-${narrow ? 'narrow' : 'desktop'}.png`) });
    }
  });

  await t.test('StrictMode cleanup/remount: pending termination, listeners, no revival, fresh button subscription', async t => {
    const page = await observed(t);
    for (let n = 0; n < 3; n++) {
      await create(page); await startHeld(page);
      const before = (await plotSnapshot(page)).snapshot;
      await page.evaluate(() => window.__plot.unmount());
      await page.waitForFunction(() => window.__workerTraffic.every(w => w.terminated));
      await page.waitForFunction(() => window.__fitWire.records.every(r => r.listeners === 0));
      await page.evaluate(() => { window.__fitWire.release(); window.__fitWire.duplicate(); }); await frame(page);
      assert.deepEqual((await plotSnapshot(page)).snapshot, before);
      assert.equal((await plotSnapshot(page)).stats.active, 0);
      await page.evaluate(() => window.__plot.mount()); await page.locator('math-field').waitFor();
      await page.waitForFunction(() => document.querySelector('.plot-curve-fit button')?.getAttribute('aria-disabled') === 'false');
      await fit(page).click(); await status(page, 'applied'); await accepted(page, 'remounted fit');
    }
    await page.evaluate(() => window.__plot.unmount());
    await page.waitForFunction(() => window.__workerTraffic.every(w => w.terminated) && window.__fitWire.records.every(r => r.listeners === 0));
    await page.waitForFunction(() => window.__plot.stats().created === window.__plot.stats().freed);
    // The DOM-side terminate call and the DevTools Worker close event
    // arrive over different channels. Require the real close for each
    // worker still tracked by Playwright instead of comparing them in lockstep.
    await Promise.all(page.workers().map(async worker => {
      try { await once(worker, 'close', { signal: AbortSignal.timeout(5000) }); }
      catch (error) { throw new Error(`Worker did not close after unmount: ${worker.url()}`, { cause: error }); }
    }));
    assert.deepEqual(page.workers().map(worker => worker.url()), []);
    evidence.scenarios.push({ name: t.name, stats: (await plotSnapshot(page)).stats });
  });
});
