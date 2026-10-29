import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { createPlotHarness, currentPlot, plotSnapshot, publication, renderedPoint,
  pointLabelGeometry, curveLabelGeometry, closeBounds } from './plot-helpers.mjs';
import { fitDiagnosticsPlugin, fitDiagnosticDestination, preserveFitFailure, fitScreenshot } from './fit-diagnostics.mjs';
import { observeFitDelivery } from './fit-delivery.mjs';

const V = { xMin: 2, xMax: 14, yMin: -12, yMax: 4 };
const frame = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
const history = (page, redo = false) => page.locator('.expression-visibility-controls').getByRole('button', {
  name: redo ? 'Повторити останню зміну документа' : 'Скасувати останню зміну документа', exact: true });
async function load(page, kind = 'point', viewport = V) {
  await page.evaluate(({ kind, viewport }) => {
    const s = window.__plot.store;
    s.replaceDocument({ ...s.getSnapshot().document, expressionSource: kind === 'point' ? '(8,-4)' : 'x-12', viewport,
      pointLabel: { text: 'Touch P', visible: true }, curveLabel: { text: 'Touch C', visible: true } });
  }, { kind, viewport });
  await currentPlot(page, kind, 'touch initial');
}
async function position(page) {
  await page.locator('.plot-board').scrollIntoViewIfNeeded(); await frame(page);
  const r = await page.locator('.plot-board').boundingBox();
  return { r, x: Math.floor(r.x + r.width / 2), y: Math.floor(r.y + r.height / 2) };
}
// Independent ordinary-range translation using CSS rect, no production helper.
function translated(v, r, dx, dy) {
  const x = dx * (v.xMax - v.xMin) / r.width, y = dy * (v.yMax - v.yMin) / r.height;
  return { xMin: v.xMin - x, xMax: v.xMax - x, yMin: v.yMin + y, yMax: v.yMax + y };
}
async function labels(page, kind) {
  if (kind === 'point') {
    renderedPoint((await plotSnapshot(page)).stats, (await publication(page)).geometry, [8, -4], true);
    await pointLabelGeometry(page, 'Touch P'); assert.equal(await page.locator('.plot-curve-label').count(), 0);
  } else {
    await curveLabelGeometry(page, 'Touch C', undefined, true); assert.equal(await page.locator('.plot-point-label').count(), 0);
  }
}
async function input(page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  return async (type, points = [], settle = true) => {
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
    if (settle) await frame(page);
  };
}
const point = (p, dx = 0, dy = 0, id = 1) => ({ x: p.x + dx, y: p.y + dy, id });
async function stableScroll(page) {
  await page.evaluate(() => new Promise((resolve, reject) => {
    let last = scrollY, same = 0, frames = 0;
    function check() {
      same = last === scrollY ? same + 1 : 0; last = scrollY;
      if (same >= 8) resolve();
      else if (++frames > 120) reject(new Error('native touch scroll did not settle'));
      else requestAnimationFrame(check);
    }
    requestAnimationFrame(check);
  }));
}

async function observeCompetition(page) {
  await page.evaluate(() => {
    window.__competition = { events: [], dropped: 0 };
    for (const type of ['wheel', 'pointerdown', 'pointerup']) document.addEventListener(type, e => {
      const host = document.querySelector('.plot-board');
      if (window.__competition.events.length >= 128) { window.__competition.dropped++; return; }
      window.__competition.events.push({ type, id: e.pointerId, pointerType: e.pointerType, trusted: e.isTrusted,
        prevented: e.defaultPrevented, board: e.composedPath().includes(host), at: performance.now(),
        transaction: window.__plot.store.getSnapshot().history.transactionActive });
    }, { passive: true });
  });
}
async function competitionState(page) {
  return page.evaluate(() => {
    const host = document.querySelector('.plot-board');
    const id = window.__touch.events.filter(e => e.type === 'pointerdown').at(-1)?.id;
    return { snapshot: window.__plot.store.getSnapshot(), marker: host.dataset.panning,
      touchCapture: id !== undefined && host.hasPointerCapture(id), mouseCapture: host.hasPointerCapture(1),
      captureCalls: window.__touch.captureCalls.slice(), requests: window.__workerTraffic.flatMap(w => w.requests).length,
      fit: window.__fitTrace.read().sessions.find(s => !s.disposed).fit };
  });
}
async function nativeCompetitionWheel(page, dy) {
  const n = await page.evaluate(() => window.__competition.events.length);
  await page.mouse.wheel(0, dy);
  await page.waitForFunction(n => window.__competition.events.length > n, n);
}

test('E2.9h.1: Chromium CDP touch pan/capture, cancellation and native page scroll', { timeout: 180000 }, async t => {
  const { artifacts, evidence, open } = await createPlotHarness(t, 'touch-navigation', [fitDiagnosticsPlugin({ readiness: true })]);
  const scenario = (name, body) => t.test(name, async t => {
    const page = await open(t, undefined, true); fitDiagnosticDestination(page, artifacts);
    await observeFitDelivery(page); await page.reload(); await page.locator('math-field').waitFor();
    await page.evaluate(() => {
      window.__touch = { events: [], captureCalls: [], dropped: 0 };
      const native = Element.prototype.setPointerCapture;
      Element.prototype.setPointerCapture = function(id) {
        if (this.matches('.plot-board')) window.__touch.captureCalls.push(id);
        return native.call(this, id);
      };
      for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'gotpointercapture', 'lostpointercapture']) {
        document.addEventListener(type, e => {
          if (e.pointerType !== 'touch') return;
          const host = document.querySelector('.plot-board'), r = host?.getBoundingClientRect();
          if (window.__touch.events.length >= 512) { window.__touch.dropped++; return; }
          window.__touch.events.push({ type, id: e.pointerId, trusted: e.isTrusted, prevented: e.defaultPrevented,
            x: e.clientX, y: e.clientY, board: e.composedPath().includes(host), capture: host?.hasPointerCapture(e.pointerId),
            outside: r && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom),
            scroll: scrollY, transaction: window.__plot.store.getSnapshot().history.transactionActive });
        }, { passive: true });
      }
    });
    const touch = await input(page);
    try {
      await body(page, touch);
      const trace = await page.evaluate(() => window.__touch); assert.equal(trace.dropped, 0);
      evidence.scenarios.push({ name, snapshot: (await plotSnapshot(page)).snapshot, trace,
        competition: await page.evaluate(() => window.__competition) });
    } catch (error) {
      // Read native ownership/default evidence before after-hooks close the page.
      try { evidence.scenarios.push({ name, failure: error.message,
        trace: await page.evaluate(() => window.__touch), competition: await page.evaluate(() => window.__competition) }); }
      catch (readError) { evidence.scenarios.push({ name, failure: error.message, unavailable: readError.message }); }
      await preserveFitFailure(page, name, error);
    }
  });

  await scenario('trusted single-touch pan: delayed transaction, tap/roundtrip redo, one Undo/Redo and accepted point/curve/both labels', async (page, touch) => {
    for (const kind of ['point', 'curve']) {
      await load(page, kind); const p = await position(page), before = (await plotSnapshot(page)).snapshot;
      await touch('touchStart', [point(p)]);
      assert.deepEqual((await plotSnapshot(page)).snapshot, before);
      assert.ok(await page.evaluate(() => window.__touch.events.at(-1).capture));
      await touch('touchMove', [point(p, 25, -17)]); await touch('touchMove', [point(p, 45, -23)]); await touch('touchEnd');
      await currentPlot(page, kind, 'touch pan accepted'); const after = (await plotSnapshot(page)).snapshot;
      closeBounds(after.document.viewport, translated(V, p.r, 45, -23));
      assert.deepEqual(after.history, { undoDepth: 1, redoDepth: 0, transactionActive: false }); await labels(page, kind);
      const events = await page.evaluate(() => window.__touch.events);
      assert.ok(events.some(e => e.type === 'gotpointercapture' && e.trusted && e.board));
      assert.ok(events.filter(e => e.type === 'pointermove').every(e => e.trusted && e.board && e.capture));
      await history(page).click(); await currentPlot(page, kind, 'touch Undo'); await labels(page, kind);
      closeBounds((await plotSnapshot(page)).snapshot.document.viewport, V);
      const redo = (await plotSnapshot(page)).snapshot;
      await touch('touchStart', [point(p)]); await touch('touchEnd'); assert.deepEqual((await plotSnapshot(page)).snapshot, redo);
      await touch('touchStart', [point(p)]); await touch('touchMove', [point(p, 17, 9)]);
      await touch('touchMove', [point(p)]); await touch('touchEnd'); await currentPlot(page, kind, 'touch return');
      assert.equal((await plotSnapshot(page)).snapshot.history.redoDepth, 1);
      await history(page, true).click(); await currentPlot(page, kind, 'touch Redo'); await labels(page, kind);
      closeBounds((await plotSnapshot(page)).snapshot.document.viewport, after.document.viewport);
    }
  });

  await scenario('native capture outside host and touchCancel restore whole viewport/current source without Undo', async (page, touch) => {
    await load(page); const p = await position(page), before = (await plotSnapshot(page)).snapshot;
    const outside = { x: Math.ceil(p.r.x + p.r.width + 24), y: p.y, id: 1 };
    assert.ok(outside.x < page.viewportSize().width);
    await touch('touchStart', [point(p)]); await touch('touchMove', [outside]);
    const preview = (await plotSnapshot(page)).snapshot;
    closeBounds(preview.document.viewport, translated(V, p.r, outside.x - p.x, 0));
    const e = await page.evaluate(() => window.__touch.events.filter(e => e.type === 'pointermove').at(-1));
    assert.ok(e.trusted && e.board && e.capture && e.outside, JSON.stringify(e));
    await touch('touchEnd'); assert.equal((await plotSnapshot(page)).snapshot.history.undoDepth, 1);
    await history(page).click(); await currentPlot(page, 'point', 'outside Undo');
    await touch('touchStart', [point(p)]); await touch('touchMove', [point(p, 25, -15)]);
    await page.evaluate(() => window.__plot.store.setExpressionSource('(8,-3)'));
    await touch('touchCancel'); const cancelled = (await plotSnapshot(page)).snapshot;
    closeBounds(cancelled.document.viewport, V); assert.equal(cancelled.document.expressionSource, '(8,-3)');
    assert.deepEqual(cancelled.history, { ...before.history, redoDepth: 1 });
    assert.ok(await page.evaluate(() => window.__touch.events.some(e => e.type === 'pointercancel' && e.trusted)));
    await currentPlot(page, 'point', 'touch cancel current source');
    await pointLabelGeometry(page, 'Touch P');
  });

  await scenario('second contact outside cancels/drains, lock during pan fences tail; fresh contact after unlock/cancel works', async (page, touch) => {
    await load(page); const p = await position(page);
    await touch('touchStart', [point(p)]); await touch('touchMove', [point(p, 20, -10)]);
    const second = { x: Math.ceil(p.r.x + p.r.width + 20), y: p.y, id: 2 };
    await touch('touchStart', [point(p, 20, -10), second]);
    let s = (await plotSnapshot(page)).snapshot; closeBounds(s.document.viewport, V); assert.equal(s.history.transactionActive, false);
    assert.ok(await page.evaluate(() => new Set(window.__touch.events.filter(e => e.type === 'pointerdown').map(e => e.id)).size === 2));
    await touch('touchMove', [point(p, 55, -15), { ...second, y: second.y + 15 }]);
    assert.deepEqual((await plotSnapshot(page)).snapshot, s); await touch('touchEnd');
    await touch('touchStart', [point(p)]); await touch('touchMove', [point(p, 20, -10)]);
    assert.equal((await plotSnapshot(page)).snapshot.history.transactionActive, true);
    await page.evaluate(() => document.querySelector('.plot-lock').click());
    await page.locator('.plot-board[data-locked="true"]').waitFor();
    s = (await plotSnapshot(page)).snapshot; closeBounds(s.document.viewport, V); assert.equal(s.history.undoDepth, 0);
    await page.evaluate(() => document.querySelector('.plot-lock').click());
    await page.locator('.plot-board[data-locked="false"]').waitFor();
    await touch('touchMove', [point(p, 50, -20)]); await touch('touchEnd'); assert.deepEqual((await plotSnapshot(page)).snapshot, s);
    await touch('touchStart', [point(p)]); await touch('touchMove', [point(p, 30, -15)]); await touch('touchEnd');
    await currentPlot(page, 'point', 'new touch after cancellation'); await labels(page, 'point');
    assert.equal((await plotSnapshot(page)).snapshot.history.undoDepth, 1);
  });

  await scenario('native page scroll: unlocked pan holds page, locked plane/outside scroll, controls keep native action', async (page, touch) => {
    await page.setViewportSize({ width: 390, height: 844 }); await load(page);
    let p = await position(page), y = await page.evaluate(() => scrollY);
    const css = await page.evaluate(() => ['.plot-board', '.plot-renderer', '.plot-notice', '.plot-lock'].map(s => getComputedStyle(document.querySelector(s)).touchAction));
    assert.deepEqual(css, ['none', 'none', 'auto', 'auto']);
    await touch('touchStart', [point(p)]);
    for (let i = 1; i <= 6; i++) await touch('touchMove', [point(p, 0, -i * 12)]);
    await touch('touchEnd'); await stableScroll(page);
    assert.equal(await page.evaluate(() => scrollY), y); assert.equal((await plotSnapshot(page)).snapshot.history.undoDepth, 1);
    await page.evaluate(() => document.querySelector('.plot-lock').click()); await page.locator('.plot-board[data-locked="true"]').waitFor();
    p = await position(page); y = await page.evaluate(() => scrollY); const locked = (await plotSnapshot(page)).snapshot;
    const calls = await page.evaluate(() => window.__touch.captureCalls.length);
    assert.deepEqual(await page.evaluate(() => ['.plot-board', '.plot-renderer'].map(s => getComputedStyle(document.querySelector(s)).touchAction)), ['auto', 'auto']);
    await touch('touchStart', [point(p)]);
    for (let i = 1; i <= 6; i++) await touch('touchMove', [point(p, 0, -i * 12)]);
    await touch('touchEnd'); await page.waitForFunction(old => scrollY > old, y); await stableScroll(page);
    assert.deepEqual((await plotSnapshot(page)).snapshot, locked);
    assert.equal(await page.evaluate(() => window.__touch.captureCalls.length), calls, 'no explicit graph capture under lock (UA implicit capture is independent)');
    assert.ok(await page.evaluate(() => window.__touch.events.filter(e => e.type === 'pointerdown').at(-1).prevented === false));
    await page.evaluate(() => document.querySelector('.plot-lock').click()); await page.locator('.plot-board[data-locked="false"]').waitFor();
    // Outside strip belongs to the real page, independently of notice internal scroll.
    await position(page); y = await page.evaluate(() => scrollY); const outside = { x: 2, y: 450, id: 1 };
    const before = (await plotSnapshot(page)).snapshot;
    await touch('touchStart', [outside]);
    for (let i = 1; i <= 6; i++) await touch('touchMove', [{ ...outside, y: outside.y - i * 12 }]);
    await touch('touchEnd'); await page.waitForFunction(old => scrollY > old, y); await stableScroll(page);
    assert.deepEqual((await plotSnapshot(page)).snapshot, before);
    const lock = page.getByRole('button', { name: 'Блокування виду', exact: true }); await lock.scrollIntoViewIfNeeded();
    const r = await lock.boundingBox(); await touch('touchStart', [{ x: r.x + r.width / 2, y: r.y + r.height / 2, id: 1 }]); await touch('touchEnd');
    await page.locator('.plot-lock[aria-pressed="true"]').waitFor();
    await lock.focus(); await page.keyboard.press('Enter'); await page.locator('.plot-lock[aria-pressed="false"]').waitFor();
    assert.equal(await lock.evaluate(el => el.matches(':focus-visible')), true);
    p = await position(page); await touch('touchStart', [point(p)]); await touch('touchMove', [point(p, 15, -10)]); await touch('touchEnd');
    assert.equal((await plotSnapshot(page)).snapshot.history.undoDepth, before.history.undoDepth + 1);
  });

  await scenario('held fit and delayed/duplicate sampling cannot restore old bounds/geometry/labels after touch cancel', async (page, touch) => {
    await load(page, 'curve', { xMin: -2, xMax: 2, yMin: -50, yMax: 50 });
    await page.waitForFunction(() => document.querySelector('.plot-curve-fit button').getAttribute('aria-disabled') === 'false');
    await page.evaluate(() => { window.__fitWire.hold = true; });
    await page.getByRole('button', { name: 'Підлаштувати Y до кривої на поточному X', exact: true }).click();
    await page.waitForFunction(() => window.__fitWire.held.length > 0);
    const p = await position(page), before = (await plotSnapshot(page)).snapshot;
    await page.evaluate(() => { window.__hold = true; });
    await touch('touchStart', [point(p)]); assert.deepEqual((await plotSnapshot(page)).snapshot, before);
    await touch('touchMove', [point(p, 20, -10)]);
    assert.equal(await page.evaluate(() => window.__fitTrace.read().sessions.find(s => !s.disposed).fit.state.status), 'cancelled');
    assert.equal(await page.locator('.plot-curve-label').count(), 0);
    await touch('touchCancel'); const cancelled = (await plotSnapshot(page)).snapshot;
    closeBounds(cancelled.document.viewport, before.document.viewport); assert.deepEqual(cancelled.history, before.history);
    await page.waitForFunction(() => window.__delayed.length > 0);
    await page.evaluate(() => {
      window.__hold = false; const old = window.__delayed.splice(0); old.forEach(cb => cb()); old.forEach(cb => cb());
      window.__fitWire.release(); window.__fitWire.duplicate();
    });
    await currentPlot(page, 'curve', 'held touch cancelled'); await labels(page, 'curve');
    assert.deepEqual((await plotSnapshot(page)).snapshot, cancelled);
    await load(page, 'point'); const p2 = await position(page); await page.evaluate(() => { window.__hold = true; });
    await touch('touchStart', [point(p2)]); await touch('touchMove', [point(p2, 20, -10)]);
    assert.equal(await page.locator('.plot-point-label').count(), 0); await touch('touchEnd');
    await page.waitForFunction(() => window.__delayed.length > 0);
    await page.evaluate(() => { window.__hold = false; const old = window.__delayed.splice(0); old.forEach(cb => cb()); old.forEach(cb => cb()); });
    await currentPlot(page, 'point', 'held touch point accepted'); await labels(page, 'point');
  });

  await scenario('deferred touch → native wheel/mouse: trusted defaults, held fit, marker/capture; tap/commit/rollback and next inputs', async (page, touch) => {
    await observeCompetition(page);
    for (const terminal of ['tap', 'commit', 'cancel']) {
      await load(page, 'curve'); const p = await position(page); await page.mouse.move(p.x, p.y);
      await page.waitForFunction(() => document.querySelector('.plot-curve-fit button').getAttribute('aria-disabled') === 'false');
      await page.evaluate(() => { window.__fitWire.hold = true; });
      await page.getByRole('button', { name: 'Підлаштувати Y до кривої на поточному X', exact: true }).click();
      await page.waitForFunction(() => window.__fitWire.held.length > 0);
      // The fit-button click moves the native mouse. Return it to the plane so
      // rejection is exercised on the controllers, not an unrelated target.
      await page.mouse.move(p.x, p.y);
      const before = (await plotSnapshot(page)).snapshot;
      await touch('touchStart', [point(p)]);
      const reserved = await competitionState(page);
      assert.deepEqual(reserved.snapshot, before); assert.equal(reserved.snapshot.history.transactionActive, false);
      assert.equal(reserved.marker, 'true'); assert.equal(reserved.touchCapture, true); assert.equal(reserved.mouseCapture, false);
      assert.equal(reserved.fit.state.status, 'pending'); assert.ok(reserved.fit.pending);
      await nativeCompetitionWheel(page, -100);
      assert.deepEqual(await competitionState(page), reserved);
      await page.mouse.down();
      assert.deepEqual(await competitionState(page), reserved);
      await page.mouse.up();
      assert.deepEqual(await competitionState(page), reserved);
      const rejected = await page.evaluate(() => window.__competition.events.slice(-3));
      assert.deepEqual(rejected.map(e => e.type), ['wheel', 'pointerdown', 'pointerup']);
      assert.ok(rejected.every(e => e.trusted && e.board && !e.prevented && !e.transaction), JSON.stringify(rejected));
      assert.ok(rejected.filter(e => e.type !== 'wheel').every(e => e.id === 1 && e.pointerType === 'mouse'));
      if (terminal !== 'tap') await touch('touchMove', [point(p, 20, -10)]);
      await touch(terminal === 'cancel' ? 'touchCancel' : 'touchEnd');
      const after = (await plotSnapshot(page)).snapshot;
      if (terminal === 'tap') {
        assert.deepEqual(after, before);
        assert.equal((await competitionState(page)).fit.pending.intentId, reserved.fit.pending.intentId);
      } else {
        closeBounds(after.document.viewport, terminal === 'commit' ? translated(V, p.r, 20, -10) : V);
        assert.deepEqual(after.history, { undoDepth: terminal === 'commit' ? 1 : 0, redoDepth: 0, transactionActive: false });
        assert.equal((await competitionState(page)).fit.state.status, 'cancelled');
      }
      await page.evaluate(() => { window.__fitWire.release(); window.__fitWire.duplicate(); });
      await page.waitForFunction(() => window.__fitTrace.read().sessions.find(s => !s.disposed).fit.state.status !== 'pending');
      await currentPlot(page, 'curve', 'fit after competing input');
      if (terminal !== 'tap') assert.deepEqual((await plotSnapshot(page)).snapshot, after);
      const depth = (await plotSnapshot(page)).snapshot.history.undoDepth;
      const next = await position(page); await page.mouse.move(next.x, next.y); await page.mouse.down();
      assert.equal((await competitionState(page)).mouseCapture, true);
      await page.mouse.move(next.x + 15, next.y + 5); await page.mouse.up();
      await currentPlot(page, 'curve', 'mouse after touch terminal');
      assert.equal((await plotSnapshot(page)).snapshot.history.undoDepth, depth + 1);
      await nativeCompetitionWheel(page, -100);
      assert.equal(await page.evaluate(() => window.__competition.events.at(-1).prevented), true);
      await page.waitForFunction(() => !window.__plot.store.getSnapshot().history.transactionActive);
      await currentPlot(page, 'curve', 'wheel after touch terminal');
      assert.equal((await plotSnapshot(page)).snapshot.history.undoDepth, depth + 2);
    }
  });

  await scenario('native reverse mouse/wheel → touch and foreign-transaction page-scroll control', async (page, touch) => {
    await observeCompetition(page); await load(page);
    const p = await position(page); await page.mouse.move(p.x, p.y); await page.mouse.down();
    const mouse = await competitionState(page); assert.equal(mouse.mouseCapture, true); assert.equal(mouse.marker, 'true');
    await touch('touchStart', [point(p)]); await touch('touchEnd');
    await nativeCompetitionWheel(page, -100);
    assert.deepEqual(await competitionState(page), mouse);
    assert.equal(await page.evaluate(() => window.__competition.events.at(-1).prevented), false);
    await page.mouse.move(p.x + 15, p.y + 5); await page.mouse.up();
    await currentPlot(page, 'point', 'mouse survives competing touch');
    assert.equal((await plotSnapshot(page)).snapshot.history.undoDepth, 1);
    // Deliver the competing down directly after native wheel, without a rAF
    // wait that would consume part of the existing 180 ms idle boundary.
    const revision = (await plotSnapshot(page)).snapshot.versions.viewportRevision;
    await nativeCompetitionWheel(page, -100);
    // Baseline includes this owner's own rAF preview and sampling submission.
    // Otherwise its later request could be misattributed to the rejected down.
    await page.waitForFunction(revision => {
      const s = window.__plot.store.getSnapshot();
      const request = window.__workerTraffic.flatMap(w => w.requests).filter(m => m.type === 'evaluate').at(-1);
      return s.versions.viewportRevision > revision && request?.viewportRevision === s.versions.viewportRevision;
    }, revision);
    const wheel = await competitionState(page); assert.equal(wheel.snapshot.history.transactionActive, true);
    await touch('touchStart', [point(p)], false); await page.mouse.down();
    const during = await competitionState(page);
    assert.deepEqual(during, wheel);
    const downs = await page.evaluate(() => window.__competition.events.slice(-2));
    assert.ok(downs.every(e => e.type === 'pointerdown' && e.trusted && !e.prevented), JSON.stringify(downs));
    await touch('touchEnd', [], false); await page.mouse.up();
    await page.waitForFunction(() => !window.__plot.store.getSnapshot().history.transactionActive);
    assert.equal((await plotSnapshot(page)).snapshot.history.undoDepth, 2);
    await touch('touchStart', [point(p)]); await touch('touchMove', [point(p, 15, -10)]); await touch('touchEnd');
    assert.equal((await plotSnapshot(page)).snapshot.history.undoDepth, 3);
    await page.setViewportSize({ width: 390, height: 844 }); await load(page); const control = await position(page);
    await page.mouse.move(control.x, control.y);
    await page.evaluate(() => window.__plot.store.beginTransaction());
    const foreign = (await plotSnapshot(page)).snapshot, scroll = await page.evaluate(() => scrollY);
    await nativeCompetitionWheel(page, 100);
    const event = await page.evaluate(() => window.__competition.events.at(-1));
    assert.ok(event.trusted && !event.prevented && event.board, JSON.stringify(event));
    await page.waitForFunction(y => scrollY > y, scroll); await stableScroll(page);
    assert.deepEqual((await plotSnapshot(page)).snapshot, foreign);
    evidence.scenarios.push({ name: 'foreign-transaction native scroll control', before: scroll,
      after: await page.evaluate(() => scrollY), event });
    await page.evaluate(() => window.__plot.store.cancelTransaction());
  });

  await scenario('accepted screenshots: both themes/desktop/narrow/labels; active dispose/remount and new touch', async (page, touch) => {
    for (const kind of ['point', 'curve']) for (const theme of ['light', 'dark']) for (const width of [1366, 390]) {
      await page.getByRole('combobox', { name: 'Тема', exact: true }).selectOption(theme);
      await page.setViewportSize({ width, height: width === 390 ? 844 : 768 }); await load(page, kind);
      const p = await position(page); await touch('touchStart', [point(p)]); await touch('touchMove', [point(p, 20, -15)]); await touch('touchEnd');
      await currentPlot(page, kind, 'touch visual accepted'); await labels(page, kind);
      closeBounds((await plotSnapshot(page)).snapshot.document.viewport, translated(V, p.r, 20, -15));
      await fitScreenshot(page, { path: join(artifacts, `${kind}-${theme}-${width}.png`) });
    }
    const before = (await plotSnapshot(page)).snapshot, p = await position(page);
    await touch('touchStart', [point(p)]); await touch('touchMove', [point(p, 20, -10)]);
    await page.evaluate(() => window.__plot.unmount());
    assert.deepEqual((await plotSnapshot(page)).snapshot.document, before.document); assert.equal((await plotSnapshot(page)).stats.active, 0);
    await touch('touchEnd'); await page.evaluate(() => window.__plot.mount()); await currentPlot(page, 'curve', 'touch remount');
    const next = await position(page); await touch('touchStart', [point(next)]); await touch('touchMove', [point(next, 15, -10)]); await touch('touchEnd');
    await currentPlot(page, 'curve', 'new touch owner'); await labels(page, 'curve');
    assert.equal((await plotSnapshot(page)).snapshot.history.undoDepth, before.history.undoDepth + 1);
  });
});
