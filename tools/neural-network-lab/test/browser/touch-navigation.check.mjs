import { chooseTheme } from './disclosures.mjs';
import { wheelDiagnosticsPlugin } from './wheel-diagnostics.mjs';
import { waitingPreview } from './plot-helpers.mjs';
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
    s.replaceDocument({ ...s.getSnapshot().document, viewport, items: (s.getSnapshot().document).items.map((item, index) => index===0 ? {...item, source: kind === 'point' ? '(8,-4)' : 'x-12', pointLabel: { text: 'Touch P', visible: true }, curveLabel: { text: 'Touch C', visible: true }} : item) });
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

// Independent affine arithmetic from client positions, not production helpers.
function pinched(v, r, p0, q0, p1, q1) {
  const s = Math.hypot(q0.x - p0.x, q0.y - p0.y) / Math.hypot(q1.x - p1.x, q1.y - p1.y);
  const u0 = ((p0.x + q0.x) / 2 - r.x) / r.width, u1 = ((p1.x + q1.x) / 2 - r.x) / r.width;
  const v0 = 1 - ((p0.y + q0.y) / 2 - r.y) / r.height, v1 = 1 - ((p1.y + q1.y) / 2 - r.y) / r.height;
  const sx = v.xMax - v.xMin, sy = v.yMax - v.yMin;
  const ax = v.xMin + u0 * sx, ay = v.yMin + v0 * sy;
  return { xMin: ax - u1 * sx * s, xMax: ax + (1 - u1) * sx * s,
    yMin: ay - v1 * sy * s, yMax: ay + (1 - v1) * sy * s };
}
async function touchTrace(page) { return page.evaluate(() => window.__touch.events); }
// Chromium's WebTouchEvent route ends the SUPPLIED contact on partial end.
// Assert trusted DOM IDs from observed downs, never equate CDP IDs to pointerId.
async function lift(page, touch, lifted, survivor, liftedDOM, survivorDOM) {
  const n = (await touchTrace(page)).length;
  await touch('touchEnd', [lifted]);
  const events = (await touchTrace(page)).slice(n);
  assert.deepEqual(events.filter(e => e.type === 'pointerup').map(e => e.id), [liftedDOM], JSON.stringify(events));
  assert.ok(events.filter(e => e.type === 'pointerup').every(e => e.trusted && e.board));
  assert.ok(!events.some(e => e.type === 'pointercancel' || e.type === 'pointerdown'));
  assert.equal(await page.evaluate(id => document.querySelector('.plot-board').hasPointerCapture(id), survivorDOM), true);
  const next = { ...survivor, x: survivor.x + 12 }, m = (await touchTrace(page)).length;
  await touch('touchMove', [next]);
  const moves = (await touchTrace(page)).slice(m).filter(e => e.type === 'pointermove');
  assert.ok(moves.some(e => e.id === survivorDOM && e.trusted && e.board && e.capture), JSON.stringify(moves));
  return next;
}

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

test('E2.9h.1/h.2: Chromium CDP touch pan/pinch/capture, cancellation and native page scroll/zoom', { timeout: 180000 }, async t => {
  const { artifacts, evidence, open } = await createPlotHarness(t, 'touch-navigation', [fitDiagnosticsPlugin({ readiness: true }), wheelDiagnosticsPlugin()]);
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
        wheelGuards: await page.evaluate(() => window.__wheelGuards), competition: await page.evaluate(() => window.__competition) });
    } catch (error) {
      // Read native ownership/default evidence before after-hooks close the page.
      try { evidence.scenarios.push({ name, failure: error.message,
        trace: await page.evaluate(() => window.__touch), wheelGuards: await page.evaluate(() => window.__wheelGuards), competition: await page.evaluate(() => window.__competition) }); }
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
    closeBounds(cancelled.document.viewport, V); assert.equal(cancelled.document.items.find(i => i.kind === 'math').source, '(8,-3)');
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
    await position(page);await page.evaluate(()=>scrollTo(0,0));await stableScroll(page);y = await page.evaluate(() => scrollY); const outside = { x: 2, y: 450, id: 1 };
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
    await waitingPreview(page, 'curve');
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
    await waitingPreview(page, 'point'); await touch('touchEnd');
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
    const p = await position(page); p.x-=p.r.width/4; // Start navigation on empty plane; the center is now an editable point.
    await page.mouse.move(p.x, p.y); await page.mouse.down();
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

  await scenario('h.2 trusted pinch in/out and equal-distance moving centroid: current point/curve/labels, one Undo/Redo', async (page, touch) => {
    for (const kind of ['point', 'curve']) for (const mode of ['in', 'out', 'pan']) {
      await load(page, kind); const p = await position(page);
      const a = point(p, -40, 0, 17), b = point(p, 40, 0, 83);
      const a1 = { ...a, x: a.x + (mode === 'pan' ? 24 : mode === 'in' ? 20 : -20), y: a.y - 6 };
      const b1 = { ...b, x: b.x + (mode === 'pan' ? 24 : mode === 'in' ? -20 : 20), y: b.y - 6 };
      const start = (await plotSnapshot(page)).snapshot, scroll = await page.evaluate(() => [scrollY, visualViewport.scale]);
      await touch('touchStart', [a, b]); assert.deepEqual((await plotSnapshot(page)).snapshot, start);
      await touch('touchMove', [a1, b1]); await touch('touchEnd');
      const expected = pinched(V, p.r, a, b, a1, b1);
      closeBounds((await plotSnapshot(page)).snapshot.document.viewport, expected);
      assert.deepEqual((await plotSnapshot(page)).snapshot.history, { undoDepth: 1, redoDepth: 0, transactionActive: false });
      assert.deepEqual(await page.evaluate(() => [scrollY, visualViewport.scale]), scroll);
      await currentPlot(page, kind, 'pinch accepted'); await labels(page, kind);
      await history(page).click(); await currentPlot(page, kind, 'pinch Undo'); closeBounds((await plotSnapshot(page)).snapshot.document.viewport, V);
      await labels(page, kind);
      const redo = (await plotSnapshot(page)).snapshot;
      await touch('touchStart', [a, b]); await touch('touchEnd'); assert.deepEqual((await plotSnapshot(page)).snapshot, redo);
      await touch('touchStart', [a, b]); await touch('touchMove', [a1, b1]); await touch('touchMove', [a, b]); await touch('touchEnd');
      assert.equal((await plotSnapshot(page)).snapshot.history.redoDepth, 1);
      await history(page, true).click(); await currentPlot(page, kind, 'pinch Redo'); await labels(page, kind);
      closeBounds((await plotSnapshot(page)).snapshot.document.viewport, expected);
    }
  });

  await scenario('h.2 CDP partial end semantics: either lifted DOM pointer, survivor continues outside and repeated 1↔2 rebases', async (page, touch) => {
    for (const first of [0, 1]) {
      await load(page); const p = await position(page), a = point(p, -30, 0, 17), b = point(p, 30, 0, 83);
      await touch('touchStart', [a]); const a1 = { ...a, x: a.x + 10, y: a.y - 5 };
      await touch('touchMove', [a1]); const pan = translated(V, p.r, 10, -5);
      closeBounds((await plotSnapshot(page)).snapshot.document.viewport, pan);
      await touch('touchStart', [a1, b]); closeBounds((await plotSnapshot(page)).snapshot.document.viewport, pan);
      const downs = (await touchTrace(page)).filter(e => e.type === 'pointerdown').slice(-2);
      assert.ok(downs.every(e => e.trusted && e.board && e.prevented)); assert.notEqual(downs[0].id, downs[1].id);
      const a2 = { ...a1, x: a1.x - 20 }, b2 = { ...b, x: b.x + 30, y: b.y - 10 };
      await touch('touchMove', [a2, b2]); const pinch = pinched(pan, p.r, a1, b, a2, b2);
      closeBounds((await plotSnapshot(page)).snapshot.document.viewport, pinch);
      const lifted = [a2, b2][first], survivor = [b2, a2][first];
      const next = await lift(page, touch, lifted, survivor, downs[first].id, downs[1 - first].id);
      const rest = translated(pinch, p.r, 12, 0); closeBounds((await plotSnapshot(page)).snapshot.document.viewport, rest);
      const outside = { ...next, x: Math.ceil(p.r.x + p.r.width + 20) };
      await touch('touchMove', [outside]);
      const outsideBounds = translated(rest, p.r, outside.x - next.x, 0);
      closeBounds((await plotSnapshot(page)).snapshot.document.viewport, outsideBounds);
      const moved = (await touchTrace(page)).filter(e => e.type === 'pointermove').at(-1);
      assert.ok(moved.trusted && moved.board && moved.capture && moved.outside, JSON.stringify(moved));
      // Reuse the CDP contact ID; Chromium supplies its own new DOM identity.
      const again = { ...lifted, x: p.x, y: p.y };
      await touch('touchStart', [outside, again]); closeBounds((await plotSnapshot(page)).snapshot.document.viewport, outsideBounds);
      const outside2 = { ...outside, x: outside.x + 12 }, again2 = { ...again, y: again.y + 5 };
      await touch('touchMove', [outside2, again2]);
      const final = pinched(outsideBounds, p.r, outside, again, outside2, again2);
      closeBounds((await plotSnapshot(page)).snapshot.document.viewport, final);
      const pairMoves = (await touchTrace(page)).filter(e => e.type === 'pointermove').slice(-2);
      assert.ok(pairMoves.every(e => e.trusted && e.board && e.capture)); assert.ok(pairMoves.some(e => e.outside));
      await touch('touchEnd'); assert.equal((await plotSnapshot(page)).snapshot.history.undoDepth, 1);
      await history(page).click(); await currentPlot(page, 'point', 'multi-segment Undo'); await labels(page, 'point');
      closeBounds((await plotSnapshot(page)).snapshot.document.viewport, V);
      await history(page, true).click(); await currentPlot(page, 'point', 'multi-segment Redo');
      closeBounds((await plotSnapshot(page)).snapshot.document.viewport, final);
    }
  });

  await scenario('h.2 pinch and surviving pan: lock/cancel/resize/third touch roll back the entire gesture with source', async (page, touch) => {
    for (const phase of ['pinch', 'remaining']) for (const reason of ['lock', 'cancel', 'resize', 'third']) {
      await load(page); const p = await position(page), a = point(p, -40, 0, 17), b = point(p, 40, 0, 83);
      await touch('touchStart', [a]); await touch('touchMove', [{ ...a, x: a.x + 10 }]);
      const a1 = { ...a, x: a.x + 10 }; await touch('touchStart', [a1, b]);
      const a2 = { ...a1, x: a1.x - 25 }, b2 = { ...b, x: b.x + 25 };
      await touch('touchMove', [a2, b2]); let active = [a2, b2];
      if (phase === 'remaining') {
        const downs = (await touchTrace(page)).filter(e => e.type === 'pointerdown').slice(-2);
        active = [await lift(page, touch, b2, a2, downs[1].id, downs[0].id)];
      }
      await page.evaluate(() => window.__plot.store.setExpressionSource('(8,-3)'));
      if (reason === 'lock') await page.evaluate(() => document.querySelector('.plot-lock').click());
      if (reason === 'cancel') await touch('touchCancel');
      if (reason === 'resize') await page.setViewportSize({ width: page.viewportSize().width === 1366 ? 1300 : 1366, height: 768 });
      if (reason === 'third') {
        // A third known contact, even if second was previously lifted: reach
        // two again, then add the cancelling third, all through browser input.
        if (active.length === 1) { active.push(b2); await touch('touchStart', active); }
        active.push(point(p, 0, 20, 99)); await touch('touchStart', active);
      }
      await page.waitForFunction(() => !window.__plot.store.getSnapshot().history.transactionActive);
      const cancelled = (await plotSnapshot(page)).snapshot;
      closeBounds(cancelled.document.viewport, V); assert.equal(cancelled.document.items.find(i => i.kind === 'math').source, '(8,-3)');
      assert.equal(cancelled.history.undoDepth, 0);
      if (reason === 'lock') await page.evaluate(() => document.querySelector('.plot-lock').click());
      if (reason !== 'cancel') { await touch('touchMove', active.map(q => ({ ...q, y: q.y + 10 }))); await touch('touchEnd'); }
      assert.deepEqual((await plotSnapshot(page)).snapshot.document, cancelled.document);
      await currentPlot(page, 'point', 'multi cancel source'); await pointLabelGeometry(page, 'Touch P');
    }
  });

  await scenario('h.2 held fit + delayed duplicate replies across pinch/rebase/rollback and accepted point/curve labels', async (page, touch) => {
    for (const kind of ['curve', 'point']) {
      await load(page, kind); const p = await position(page), a = point(p, -35, 0, 17), b = point(p, 35, 0, 83);
      if (kind === 'curve') {
        await page.waitForFunction(() => document.querySelector('.plot-curve-fit button').getAttribute('aria-disabled') === 'false');
        await page.evaluate(() => { window.__fitWire.hold = true; });
        await page.getByRole('button', { name: 'Підлаштувати Y до кривої на поточному X', exact: true }).click();
        await page.waitForFunction(() => window.__fitWire.held.length > 0);
      }
      const before = (await plotSnapshot(page)).snapshot;
      await touch('touchStart', [a, b]); assert.deepEqual((await plotSnapshot(page)).snapshot, before);
      if (kind === 'curve') assert.equal(await page.evaluate(() => window.__fitTrace.read().sessions.find(s => !s.disposed).fit.state.status), 'pending');
      await page.evaluate(() => { window.__hold = true; });
      const b1 = { ...b, x: b.x + 35 }; await touch('touchMove', [a, b1]);
      if (kind === 'curve') assert.equal(await page.evaluate(() => window.__fitTrace.read().sessions.find(s => !s.disposed).fit.state.status), 'cancelled');
      await waitingPreview(page, kind);
      const downs = (await touchTrace(page)).filter(e => e.type === 'pointerdown').slice(-2);
      const next = await lift(page, touch, b1, a, downs[1].id, downs[0].id);
      if (kind === 'curve') await touch('touchCancel'); else await touch('touchEnd');
      const after = (await plotSnapshot(page)).snapshot;
      if (kind === 'curve') { closeBounds(after.document.viewport, V); assert.deepEqual(after.history, before.history); }
      else closeBounds(after.document.viewport, translated(pinched(V, p.r, a, b, a, b1), p.r, next.x - a.x, 0));
      await page.waitForFunction(() => window.__delayed.length > 0);
      await page.evaluate(() => {
        window.__hold = false; const old = window.__delayed.splice(0); old.forEach(cb => cb()); old.forEach(cb => cb());
        window.__fitWire.release(); window.__fitWire.duplicate();
      });
      await currentPlot(page, kind, 'pinch delayed replies'); await labels(page, kind);
      assert.deepEqual((await plotSnapshot(page)).snapshot, after);
    }
  });

  await scenario('h.2 native mobile page zoom: graph pinch holds page; locked plane and outside host permit browser pinch', async (page, touch) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setDeviceMetricsOverride', { mobile: true, width: 390, height: 844, deviceScaleFactor: 1 });
    await load(page);
    async function spread(x, y) {
      await touch('touchStart', [{ x: x - 20, y, id: 17 }, { x: x + 20, y, id: 83 }]);
      for (let i = 1; i <= 6; i++) await touch('touchMove', [{ x: x - 20 - i * 10, y, id: 17 }, { x: x + 20 + i * 10, y, id: 83 }]);
      await touch('touchEnd');
    }
    for (const where of ['graph', 'locked', 'outside']) {
      await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 }); await frame(page);
      if (where === 'locked') { await page.evaluate(() => document.querySelector('.plot-lock').click()); await page.locator('.plot-board[data-locked="true"]').waitFor(); }
      if (where === 'outside') { await page.evaluate(() => document.querySelector('.plot-lock').click()); await page.locator('.plot-board[data-locked="false"]').waitFor(); }
      let center;
      if (where === 'outside') {
        const status = page.locator('.plot-notice [role="status"]'); await status.scrollIntoViewIfNeeded(); await frame(page);
        const r = await status.boundingBox(); center = { x: Math.floor(r.x + r.width / 2), y: Math.floor(r.y + r.height / 2) };
        assert.equal(await status.evaluate(el => getComputedStyle(el).touchAction), 'auto');
      } else center = await position(page);
      const before = (await plotSnapshot(page)).snapshot;
      const native = await page.evaluate(() => ({ scale: visualViewport.scale, scroll: scrollY, captures: window.__touch.captureCalls.length }));
      await spread(center.x, center.y);
      if (where === 'graph') {
        assert.equal(await page.evaluate(() => visualViewport.scale), native.scale);
        assert.equal(await page.evaluate(() => scrollY), native.scroll);
        assert.equal((await plotSnapshot(page)).snapshot.history.undoDepth, before.history.undoDepth + 1);
      } else {
        await page.waitForFunction(old => visualViewport.scale > old, native.scale);
        assert.deepEqual((await plotSnapshot(page)).snapshot, before);
        assert.equal(await page.evaluate(() => window.__touch.captureCalls.length), native.captures);
      }
      evidence.scenarios.push({ name: `mobile native pinch ${where}`, before: native,
        after: await page.evaluate(() => ({ scale: visualViewport.scale, scroll: scrollY })) });
    }
  });

  await scenario('accepted screenshots: both themes/desktop/narrow/labels; active dispose/remount and new touch', async (page, touch) => {
    for (const kind of ['point', 'curve']) for (const theme of ['light', 'dark']) for (const width of [1366, 390]) {
      await chooseTheme(page,theme);
      await page.setViewportSize({ width, height: width === 390 ? 844 : 768 }); await load(page, kind);
      const p = await position(page), a = point(p, -30, 0, 17), b = point(p, 30, 0, 83), b1 = { ...b, x: b.x + 20, y: b.y - 10 };
      await touch('touchStart', [a, b]); await touch('touchMove', [a, b1]); await touch('touchEnd');
      await currentPlot(page, kind, 'touch visual accepted'); await labels(page, kind);
      closeBounds((await plotSnapshot(page)).snapshot.document.viewport, pinched(V, p.r, a, b, a, b1));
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
