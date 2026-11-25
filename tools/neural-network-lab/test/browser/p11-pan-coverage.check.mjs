import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { createPlotHarness, currentPlot, publication } from './plot-helpers.mjs';
import { pngPixels } from './painted-frame.mjs';

const magenta = [216, 27, 96];
const phase = '.plot-panel';
const board = '.plot-board';

async function plottedLine(t, namespace, source, contextOptions) {
  const h = await createPlotHarness(t, namespace);
  const page = await h.open(t, undefined, true, contextOptions);
  await page.evaluate(source => {
    const store = window.__plot.store, document = store.getSnapshot().document;
    store.replaceDocument({
      ...document,
      viewport: { xMin: -10, xMax: 10, yMin: -10, yMax: 10 },
      items: document.items.map((item, i) => i ? item : {
        ...item, source, curveStyle: { ...item.curveStyle, color: '#d81b60', width: 5 },
      }),
    });
  }, source);
  await currentPlot(page, 'curve', 'exact viewport');
  return { h, page };
}

test('P11 desktop reserve paints newly exposed columns through pan, reverse and wheel', { timeout: 90000 }, async t => {
  const { h, page } = await plottedLine(t, 'p11-pan-coverage', 'y=1');
  const panel = page.locator(phase);
  const surface = page.locator(board);
  await surface.scrollIntoViewIfNeeded();
  const cdp = await page.context().newCDPSession(page);
  const { width, height } = (await publication(page)).geometry.viewport;
  const rect = await surface.boundingBox();
  const center = { x: rect.x + width / 2, y: rect.y + height / 2 };
  const read = () => page.evaluate(() => {
    const snapshot = window.__plot.store.getSnapshot();
    return { view: snapshot.document.viewport, history: snapshot.history };
  });
  const hold = () => page.evaluate(() => { window.__hold = true; });
  const release = () => page.evaluate(() => {
    window.__hold = false;
    window.__delayed.splice(0).forEach(deliver => deliver());
  });
  const expectViewport = (xMin, xMax) => page.waitForFunction(({ xMin, xMax }) => {
    const v = window.__plot.store.getSnapshot().document.viewport;
    return Math.abs(xMin - v.xMin) < .04 && Math.abs(xMax - v.xMax) < .04;
  }, { xMin, xMax });
  const exactExport = page.getByRole('button', { name: 'Завантажити графік SVG' });

  async function painted(name, waiting = true) {
    const { view } = await read();
    if (waiting) {
      assert.equal(await panel.getAttribute('data-phase'), 'waiting');
      assert.equal(await panel.getAttribute('data-geometry'), 'preview');
      assert.equal(await exactExport.isEnabled(), false, 'visual reserve is not an exportable frame');
    }
    const y = rect.y + (view.yMax - 1) / (view.yMax - view.yMin) * height;
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    const bytes = Buffer.from(data, 'base64');
    await writeFile(join(h.artifacts, `${name}.png`), bytes);
    const pixels = pngPixels(bytes), missing = [];
    for (let i = 6; i < width - 6; i++) {
      if (!pixels.matches({ x: Math.floor(rect.x) + i, y: y - 3, width: 1, height: 7 }, magenta, 10)) missing.push(i);
    }
    assert.equal(missing.length, 0,
      `${name}: y=1 should paint all ${width - 12} interior columns; lost ${missing.length}, first ${missing[0]}, last ${missing.at(-1)}`);
  }

  await painted('exact-initial', false);
  // Await the production reserve's readiness, not a sleep or relaxed paint assertion.
  await currentReserve(page);
  const initial = await read();
  await hold();
  await page.mouse.move(center.x, center.y);
  await page.mouse.down();
  await page.mouse.move(center.x + width / 4, center.y, { steps: 6 });
  await expectViewport(-15, 5);
  await page.locator(`${phase}[data-geometry="preview"]`).waitFor();
  await page.waitForFunction(() => window.__delayed.length > 0);
  await painted('pan-before-release');
  await page.mouse.move(center.x - width / 4, center.y, { steps: 8 });
  await expectViewport(-5, 15);
  await painted('pan-reversed-before-release');
  await page.mouse.up();
  assert.equal((await read()).history.undoDepth, initial.history.undoDepth + 1);
  await painted('pan-finished-before-exact');
  await release();
  await currentPlot(page, 'curve', 'after pan accepted');
  await painted('pan-exact-swap', false);
  assert.equal(await exactExport.isEnabled(), true);

  await currentReserve(page);
  const beforeWheel = await read();
  await hold();
  await page.mouse.move(center.x, center.y);
  await page.mouse.wheel(0, 300);
  await page.waitForFunction(() => {
    const v = window.__plot.store.getSnapshot().document.viewport;
    return Math.abs((v.xMax - v.xMin) / 20 - Math.SQRT2) < 1e-8;
  });
  await page.waitForFunction(() => window.__delayed.length > 0);
  await painted('wheel-before-exact');
  await page.waitForFunction(() => !window.__plot.store.getSnapshot().history.transactionActive);
  assert.equal((await read()).history.undoDepth, beforeWheel.history.undoDepth + 1);
  await painted('wheel-finished-before-exact');
  await release();
  await currentPlot(page, 'curve', 'after wheel accepted');
  await painted('wheel-exact-swap', false);

  // A new gesture after the exact swap is not constrained to the first reserve.
  const previous = (await read()).view;
  const shift = (previous.xMax - previous.xMin) * .35;
  await currentReserve(page, { ...previous, xMin: previous.xMin + shift, xMax: previous.xMax + shift });
  await hold();
  await page.mouse.move(center.x, center.y);
  await page.mouse.down();
  await page.mouse.move(center.x - width * .35, center.y, { steps: 8 });
  await expectViewport(previous.xMin + shift, previous.xMax + shift);
  assert.ok((await read()).view.xMax > 20, 'the gesture reveals columns outside the original ±20 reserve');
  await page.waitForFunction(() => window.__delayed.length > 0);
  await painted('pan-beyond-first-reserve');
  await page.mouse.up();
  await release();
  await currentPlot(page, 'curve', 'after reserve refill');
  await painted('refilled-exact-swap', false);

  // Shift along the x-axis changes only x bounds, without borrowing from the
  // page zoom or changing the rule for ordinary wheel bursts.
  const beforeAxis = (await read()).view;
  const axisY = rect.y + beforeAxis.yMax / (beforeAxis.yMax - beforeAxis.yMin) * height;
  const extra = (beforeAxis.xMax - beforeAxis.xMin) * (Math.SQRT2 - 1) / 2;
  await currentReserve(page, { ...beforeAxis, xMin: beforeAxis.xMin - extra, xMax: beforeAxis.xMax + extra });
  await hold();
  await page.mouse.move(center.x, axisY);
  await page.keyboard.down('Shift');
  await page.mouse.wheel(0, 300);
  await page.keyboard.up('Shift');
  await page.waitForFunction(v => {
    const current = window.__plot.store.getSnapshot().document.viewport;
    return Math.abs((current.xMax - current.xMin) / (v.xMax - v.xMin) - Math.SQRT2) < 1e-8;
  }, beforeAxis);
  const afterAxis = (await read()).view;
  assert.equal(afterAxis.yMin, beforeAxis.yMin);
  assert.equal(afterAxis.yMax, beforeAxis.yMax);
  await page.waitForFunction(() => window.__delayed.length > 0);
  await painted('shift-x-wheel-held');
  await release();
  await currentPlot(page, 'curve', 'after axis wheel accepted');
});

for (const browserWidth of [1366, 2300, 3840]) test(`P11 desktop coverage includes a vertical implicit line at ${browserWidth}px`, { timeout: 45000 }, async t => {
  const { h, page } = await plottedLine(t, `p11-pan-implicit-${browserWidth}`, 'x=1', { viewport: { width: browserWidth, height: 768 } });
  const surface = page.locator(board);
  await surface.scrollIntoViewIfNeeded();
  const cdp = await page.context().newCDPSession(page);
  const { width, height } = (await publication(page)).geometry.viewport;
  if (browserWidth === 3840) assert.ok(width > 1536, `wide spatial board: ${width}px`);
  const rect = await surface.boundingBox();
  const center = { x: rect.x + width / 2, y: rect.y + height / 2 };
  async function missingRows(name) {
    const { xMin, xMax } = await page.evaluate(() => window.__plot.store.getSnapshot().document.viewport);
    const x = rect.x + width * (1 - xMin) / (xMax - xMin);
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    const bytes = Buffer.from(data, 'base64');
    await writeFile(join(h.artifacts, `${name}.png`), bytes);
    const pixels = pngPixels(bytes);
    return Array.from({ length: height - 12 }, (_, i) => Math.floor(rect.y) + i + 6)
      .filter(y => !pixels.matches({ x: x - 3, y, width: 7, height: 1 }, magenta, 10)).length;
  }
  assert.equal(await missingRows('exact'), 0, 'the line is painted before the pan');
  await currentReserve(page);
  await page.evaluate(() => { window.__hold = true; });
  await page.mouse.move(center.x, center.y);
  await page.mouse.down();
  await page.mouse.move(center.x, center.y + height / 4, { steps: 6 });
  await page.waitForFunction(() => window.__plot.store.getSnapshot().document.viewport.yMax > 14.8);
  await page.waitForFunction(() => window.__delayed.length > 0);
  assert.equal(await page.locator(phase).getAttribute('data-geometry'), 'preview');
  const missing = await missingRows('pan-held');
  await page.mouse.up();
  await page.evaluate(() => {
    window.__hold = false;
    window.__delayed.splice(0).forEach(deliver => deliver());
  });
  await currentPlot(page, 'curve', 'implicit accepted after release');
  assert.equal(await missingRows('accepted-swap'), 0, 'exact renderer proves this was not a domain gap');
  assert.equal(missing, 0, `x=1: ordinary vertical pan left ${missing} newly exposed rows blank`);
  if (browserWidth === 3840) {
    const before = await page.evaluate(() => window.__plot.store.getSnapshot().document.viewport);
    const dy = (before.yMax - before.yMin) * (Math.SQRT2 - 1) / 2;
    await currentReserve(page, { ...before, yMin: before.yMin - dy, yMax: before.yMax + dy });
    await page.evaluate(() => { window.__hold = true; });
    await page.mouse.move(center.x, center.y);
    await page.mouse.wheel(0, 300);
    await page.waitForFunction(v => {
      const now = window.__plot.store.getSnapshot().document.viewport;
      return Math.abs((now.yMax - now.yMin) / (v.yMax - v.yMin) - Math.SQRT2) < 1e-8
        && window.__delayed.length > 0;
    }, before);
    assert.equal(await page.locator(phase).getAttribute('data-geometry'), 'preview');
    assert.equal(await missingRows('wide-wheel-held'), 0, 'wide wheel-out also reveals a fully painted line');
    await page.evaluate(() => {
      window.__hold = false;
      window.__delayed.splice(0).forEach(deliver => deliver());
    });
    await currentPlot(page, 'curve', 'wide wheel accepted');
  }
});

for (const [name, source, point, gap] of [
  ['reciprocal', 'y=1/x', [-13, -1 / 13], [0, 0]],
  ['implicit-circle', '(x+9)^2+y^2=9', [-12, 0], [-9, 0]],
]) test(`P11 ${name} reaches the newly exposed strip without bridging`, { timeout: 45000 }, async t => {
  const { h, page } = await plottedLine(t, `p11-pan-${name}`, source);
  const surface = page.locator(board);
  await surface.scrollIntoViewIfNeeded();
  const rect = await surface.boundingBox(), cdp = await page.context().newCDPSession(page);
  const { width, height } = (await publication(page)).geometry.viewport;
  const target = { xMin: -15, xMax: 5, yMin: -10, yMax: 10 };
  await currentReserve(page, target);
  await page.evaluate(() => { window.__hold = true; });
  await page.mouse.move(rect.x + width / 2, rect.y + height / 2);
  await page.mouse.down();
  await page.mouse.move(rect.x + width * .75, rect.y + height / 2, { steps: 6 });
  await page.waitForFunction(() => window.__plot.store.getSnapshot().document.viewport.xMin < -14.8
    && window.__delayed.length > 0);
  assert.equal(await page.locator(phase).getAttribute('data-geometry'), 'preview');
  async function observe(frame) {
    const v = await page.evaluate(() => window.__plot.store.getSnapshot().document.viewport);
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    const bytes = Buffer.from(data, 'base64');
    await writeFile(join(h.artifacts, `${frame}.png`), bytes);
    const pixels = pngPixels(bytes);
    return [point, gap].map(([x, y]) => pixels.matches({
      x: rect.x + (x - v.xMin) / (v.xMax - v.xMin) * width - 4,
      y: rect.y + (v.yMax - y) / (v.yMax - v.yMin) * height - 5, width: 9, height: 11,
    }, magenta, 10));
  }
  const waiting = await observe('held-exact');
  await page.mouse.up();
  await page.evaluate(() => {
    window.__hold = false;
    window.__delayed.splice(0).forEach(deliver => deliver());
  });
  await currentPlot(page, 'curve', 'accepted after pan');
  const exact = await observe('accepted-swap');
  assert.ok(exact[0] > 0 && exact[1] === 0, `non-vacuous exact oracle: ${exact}`);
  assert.ok(waiting[0] > 0, `${source}: the in-domain stroke must paint ${point} before exact swap`);
  assert.equal(waiting[1], 0, `${source}: preview must not draw through ${gap}`);
});

test('P11 mixed inequality reserves both boundary kinds and only fills its region', { timeout: 45000 }, async t => {
  const { page } = await plottedLine(t, 'p11-pan-inequality', 'x\\ge-13\\land y>0');
  const surface = page.locator(board);
  await surface.scrollIntoViewIfNeeded();
  const r = await surface.boundingBox();
  await currentReserve(page, { xMin: -15, xMax: 5, yMin: -10, yMax: 10 });
  await page.evaluate(() => { window.__hold = true; });
  await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
  await page.mouse.down();
  await page.mouse.move(r.x + r.width * .75, r.y + r.height / 2, { steps: 6 });
  await page.waitForFunction(() => window.__plot.store.getSnapshot().document.viewport.xMin < -14.8
    && window.__delayed.length > 0);
  assert.match(await page.locator(phase).getAttribute('data-preview-origin') ?? '', /^reserve\//);
  async function observe() {
    return page.evaluate(() => {
      const v = window.__plot.store.getSnapshot().document.viewport;
      const { width, height } = window.__plot.stats();
      const paths = [...document.querySelectorAll('.plot-renderer path[data-item-id]')];
      const painted = (path, values) => {
        const { x, y } = path.ownerSVGElement.getBoundingClientRect();
        return values.map(([x0, y0]) => {
          const p = new DOMPoint(x + (x0 - v.xMin) / (v.xMax - v.xMin) * width,
            y + (v.yMax - y0) / (v.yMax - v.yMin) * height);
          return path.isPointInFill(p.matrixTransform(path.getScreenCTM().inverse()));
        });
      };
      const masks = paths.filter(path => {
        const s = getComputedStyle(path);
        return s.fill !== 'none' && Number(s.fillOpacity) > 0;
      });
      const boundaries = window.__plot.stats().curves.filter(c => c.x.length >= 2);
      return {
        fills: [[-12.25, 2.25], [-14.25, 2.25], [-12.25, -2.25]].map((p) =>
          masks.some(path => painted(path, [p])[0])),
        inclusive: boundaries.some(c => c.dash === 'none' && c.x.some((x, i) => Math.abs(x + 13) < 1e-8 && c.y[i] > 1)),
        strict: boundaries.some(c => c.dash !== 'none' && c.y.some((y, i) => Math.abs(y) < 1e-8 && c.x[i] >= -13)),
      };
    });
  }
  const expected = { fills: [true, false, false], inclusive: true, strict: true };
  assert.deepEqual(await observe(), expected);
  await page.mouse.up();
  await page.evaluate(() => {
    window.__hold = false;
    window.__delayed.splice(0).forEach(deliver => deliver());
  });
  await currentPlot(page, 'curve', 'mixed region accepted');
  assert.deepEqual(await observe(), expected);
});

test('P11 reserve uses physical width in a dependent nonlinear formula', { timeout: 45000 }, async t => {
  const { h, page } = await plottedLine(t, 'p11-pan-width-symbol', 'y=x^2/100+width/200');
  const surface = page.locator(board);
  await surface.scrollIntoViewIfNeeded();
  const cdp = await page.context().newCDPSession(page);
  const { width, height } = (await publication(page)).geometry.viewport;
  const rect = await surface.boundingBox();
  async function checkCurve(name) {
    const v = await page.evaluate(() => window.__plot.store.getSnapshot().document.viewport);
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    const bytes = Buffer.from(data, 'base64');
    await writeFile(join(h.artifacts, `${name}.png`), bytes);
    const pixels = pngPixels(bytes);
    for (const u of [.04, .1, .17, .23, .38, .56, .75, .92]) {
      const x = v.xMin + u * (v.xMax - v.xMin), y = x * x / 100 + width / 200;
      const sx = rect.x + u * width, sy = rect.y + (v.yMax - y) / (v.yMax - v.yMin) * height;
      assert.ok(pixels.matches({ x: sx - 2, y: sy - 3, width: 5, height: 7 }, magenta, 10) > 0,
        `${name}: reserve must paint f(${x})=${y} using physical ${width}px`);
    }
  }
  await checkCurve('exact');
  await currentReserve(page);
  await page.evaluate(() => { window.__hold = true; });
  const x = rect.x + width / 2, y = rect.y + height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + width / 4, y, { steps: 6 });
  await page.waitForFunction(() => window.__plot.store.getSnapshot().document.viewport.xMin < -14.8);
  await page.waitForFunction(() => window.__delayed.length > 0);
  assert.equal(await page.locator(phase).getAttribute('data-geometry'), 'preview');
  await checkCurve('held-exact');
  await page.mouse.up();
  await page.evaluate(() => {
    window.__hold = false;
    window.__delayed.splice(0).forEach(deliver => deliver());
  });
  await currentPlot(page, 'curve', 'width dependent accepted');
  await checkCurve('accepted-swap');
});

test('P11 reserve cannot survive source ABA or republish from delayed exact deliveries', { timeout: 45000 }, async t => {
  const { page } = await plottedLine(t, 'p11-pan-reserve-fence', 'y=1');
  const panel = page.locator(phase);
  await currentReserve(page);
  await page.evaluate(() => {
    window.__hold = true;
    window.__plot.store.dispatch({ type: 'set-viewport', viewport: { xMin: -15, xMax: 5, yMin: -10, yMax: 10 } });
  });
  await page.waitForFunction(() => window.__delayed.length > 0);
  assert.equal(await panel.getAttribute('data-geometry'), 'preview');
  await page.evaluate(() => {
    window.__savedReplies = window.__delayed.splice(0);
    window.__plot.store.setExpressionSource('y=-2');
    window.__plot.store.setExpressionSource('y=1');
    if (window.__plot.stats().curves.length) throw new Error('source ABA retained last visual geometry');
    window.__savedReplies.forEach(deliver => { deliver(); deliver(); });
  });
  await panel.and(page.locator('[data-geometry="empty"]')).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Завантажити графік SVG' }).isEnabled(), false);
  await page.waitForFunction(() => window.__delayed.length > 0);
  await page.evaluate(() => {
    window.__hold = false;
    window.__delayed.splice(0).forEach(deliver => deliver());
  });
  await currentPlot(page, 'curve', 'new source revision accepted');
  const pending = await page.evaluate(() => {
    window.__savedReplies.forEach(deliver => deliver());
    const store = window.__plot.store;
    return { viewport: store.getSnapshot().document.viewport, phase: document.querySelector('.plot-panel').dataset.geometry };
  });
  assert.deepEqual(pending, { viewport: { xMin: -15, xMax: 5, yMin: -10, yMax: 10 }, phase: 'accepted' });
});

test('P11 no-movement click cannot permanently cancel the visual reserve', { timeout: 45000 }, async t => {
  const h = await createPlotHarness(t, 'p11-reserve-noop-click');
  const page = await h.open(t, undefined, true);
  await page.addInitScript(() => {
    const BaseWorker = window.Worker;
    window.__reserveHeld = [];
    window.__holdReserve = true;
    window.Worker = class extends BaseWorker {
      addEventListener(type, listener, options) {
        if (type !== 'message') return super.addEventListener(type, listener, options);
        // Observe the native message and hold only the consumer. Keep the
        // production Worker, its budgets and the UI input paths unchanged.
        this.holdWrappers ??= new Map();
        const wrapped = event => {
          const deliver = () => typeof listener === 'function' ? listener.call(this, event) : listener.handleEvent(event);
          if (window.__holdReserve && event.data.type === 'reserve-result') window.__reserveHeld.push(deliver);
          else deliver();
        };
        this.holdWrappers.set(listener, wrapped);
        return super.addEventListener(type, wrapped, options);
      }
      removeEventListener(type, listener, options) {
        if (type !== 'message') return super.removeEventListener(type, listener, options);
        const wrapped = this.holdWrappers?.get(listener) ?? listener;
        this.holdWrappers?.delete(listener);
        return super.removeEventListener(type, wrapped, options);
      }
    };
  });
  await page.reload();
  await page.evaluate(() => {
    const store = window.__plot.store, doc = store.getSnapshot().document;
    store.replaceDocument({ ...doc, viewport: { xMin: -10, xMax: 10, yMin: -10, yMax: 10 },
      items: doc.items.map((item, i) => i ? item : { ...item, source: 'y=1' }) });
  });
  await currentPlot(page, 'curve', 'before no-movement click');
  await page.waitForFunction(() => window.__reserveHeld.length > 0);
  const surface = page.locator(board);
  await surface.scrollIntoViewIfNeeded();
  const rect = await surface.boundingBox(), { width, height } = (await publication(page)).geometry.viewport;
  const before = await page.evaluate(() => {
    const { document, history, versions } = window.__plot.store.getSnapshot();
    return { viewport: document.viewport, undoDepth: history.undoDepth, versions };
  });
  const cx = rect.x + width / 2, cy = rect.y + height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  assert.equal(await page.evaluate(() => window.__plot.store.getSnapshot().history.transactionActive), true);
  await page.mouse.up();
  assert.deepEqual(await page.evaluate(() => {
    const { document, history, versions } = window.__plot.store.getSnapshot();
    return { viewport: document.viewport, undoDepth: history.undoDepth, versions };
  }), before, 'plain click adds no viewport revision or Undo');
  const afterClick = await page.evaluate(() => {
    window.__holdReserve = false;
    window.__reserveHeld.splice(0).forEach(deliver => deliver());
    const jobs = window.__workerTraffic.filter(w => w.requests.some(r => r.type === 'reserve'));
    return jobs.length;
  });
  await page.waitForFunction(count => {
    const jobs = window.__workerTraffic.filter(w => w.requests.some(r => r.type === 'reserve'));
    return jobs.length >= count && jobs.every(w => w.terminated);
  }, afterClick);
  await page.evaluate(() => { window.__hold = true; });
  await page.mouse.down();
  await page.mouse.move(cx + width / 4, cy, { steps: 6 });
  await page.waitForFunction(() => window.__plot.store.getSnapshot().document.viewport.xMin < -14.8
    && window.__delayed.length > 0);
  assert.match(await page.locator(phase).getAttribute('data-preview-origin') ?? '', /^reserve\//);
  const min = await page.evaluate(() => Math.min(...window.__plot.stats().curves.flatMap(curve => curve.x)));
  assert.ok(min < -14.8, 'the next pan reaches into the previously unseen strip');
  await page.mouse.up();
  await page.evaluate(() => {
    window.__hold = false;
    window.__delayed.splice(0).forEach(deliver => deliver());
  });
  await currentPlot(page, 'curve', 'after no-movement click and pan');
});

test('P11 reserve preserves the linked sigmoid and its current input', { timeout: 45000 }, async t => {
  const h = await createPlotHarness(t, 'p11-pan-linked');
  const page = await h.open(t, undefined, true);
  const fixture = JSON.parse(await readFile(new URL('../fixtures/persistence/p11-portable-lesson.nnlab.json', import.meta.url)));
  await page.getByLabel('Файл .nnlab.json', { exact: true }).setInputFiles({ name: 'p11-lesson.nnlab.json',
    mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(fixture)) });
  await page.getByText('Демонстрацію відкрито.', { exact: true }).first().waitFor();
  await page.locator(`${phase}[data-geometry="accepted"]`).waitFor();
  await currentReserve(page);
  const before = await page.evaluate(() => {
    const { document } = window.__plot.store.getSnapshot();
    return { view: document.viewport, linked: document.items.find(row => row.binding).id,
      network: document.network, sample: document.items.find(row => row.id === 'c2-random').randomSamples };
  });
  const surface = page.locator(board);
  await surface.scrollIntoViewIfNeeded();
  const { width, height, x, y } = await surface.boundingBox();
  await page.evaluate(() => { window.__hold = true; });
  await page.mouse.move(x + width / 2, y + height * .6);
  await page.mouse.down();
  await page.mouse.move(x + width / 4, y + height * .6, { steps: 6 });
  await page.waitForFunction(xMax => window.__plot.store.getSnapshot().document.viewport.xMax > xMax + 2, before.view.xMax);
  await page.waitForFunction(() => window.__delayed.length > 0);
  assert.equal(await page.locator(phase).getAttribute('data-geometry'), 'preview');
  const after = await page.evaluate(id => {
    const { document } = window.__plot.store.getSnapshot(), { curves, points } = window.__plot.stats();
    return { network: document.network, view: document.viewport, segments: curves.filter(curve => curve.itemId === id),
      point: points.find(point => point.itemId === `${id}:current`)?.coordinates,
      line: curves.filter(curve => curve.itemId === 'c2-line'),
      sample: document.items.find(row => row.id === 'c2-random').randomSamples };
  }, before.linked);
  const sigmoid = n => 1 / (1 + Math.exp(-n));
  const expected = x => sigmoid(5 * x - 5) - sigmoid(5 * x - 15);
  assert.deepEqual(after.network, before.network, 'pan does not change the model or input');
  assert.deepEqual(after.sample, before.sample, 'reserve never realizes another sample');
  const values = before.sample[0].values, mean = values.reduce((a, b) => a + b, 0) / values.length;
  assert.ok(after.line.flatMap(row => row.x).some(x => x > before.view.xMax + 1), 'the sample-dependent line also extends beyond exact');
  for (const line of after.line) for (let i = 0; i < line.x.length; i++) {
    assert.ok(Math.abs(line.y[i] - (line.x[i] + mean)) < 1e-8, 'the reserve uses the persisted sample mean');
  }
  assert.equal(after.point?.[0], 2);
  assert.ok(Math.abs(after.point[1] - expected(2)) < 1e-10);
  assert.ok(after.segments.length > 0);
  assert.ok(Math.max(...after.segments.flatMap(curve => curve.x)) > before.view.xMax + 2,
    'linked preview reaches newly exposed world coordinates');
  for (const segment of after.segments) {
    for (let i = 0; i < segment.x.length; i++) {
      // Include interpolated clipping endpoints. Apply bounds independently
      // in current CSS pixels; full numerical vertices should be closer still.
      const errorPx = Math.abs(segment.y[i] - expected(segment.x[i])) * height / (after.view.yMax - after.view.yMin);
      assert.ok(errorPx <= .5, `linked preview at x=${segment.x[i]} deviates by ${errorPx}px`);
    }
  }
  await page.mouse.up();
  await page.evaluate(() => {
    window.__hold = false;
    window.__delayed.splice(0).forEach(deliver => deliver());
  });
  await page.locator(`${phase}[data-geometry="accepted"]`).waitFor();
});

for (const computed of [false, true]) test(`P11 small ${computed ? 'computed' : 'authored'} table keeps reserve for a dependent line`, { timeout: 45000 }, async t => {
  const h = await createPlotHarness(t, `p11-pan-table-${computed ? 'computed' : 'authored'}`);
  const page = await h.open(t, undefined, true);
  const paste = (where, text) => where.evaluate((field, text) => {
    const data = new DataTransfer();
    data.setData('text/plain', text);
    field.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }));
  }, text);
  await paste(page.locator('math-field').first(), '-1\t2\n0\t3\n2\t4');
  const table = page.locator('.data-table-editor');
  await table.waitFor();
  if (computed) {
    await table.getByLabel('Формула', { exact: true }).nth(1).check();
    const column = table.getByLabel('Формула y_1', { exact: true });
    await column.fill('[2,3,4]');
    await column.press('Enter');
  }
  await page.getByRole('button', { name: 'Додати вираз', exact: true }).click();
  await paste(page.locator('math-field').last(), 'y=mean(y_1)');
  const line = await page.evaluate(() => {
    const store = window.__plot.store, doc = store.getSnapshot().document;
    const row = doc.items.find(i => i.kind === 'math' && i.source.includes('mean'));
    if (!row) throw new Error('authored line not present');
    store.replaceDocument({ ...doc, items: doc.items.map(i => i === row
      ? { ...i, curveStyle: { ...i.curveStyle, color: '#d81b60', width: 5 } } : i) });
    return row.id;
  });
  await page.waitForFunction(id => document.querySelector('.plot-panel').dataset.geometry === 'accepted'
    && window.__plot.stats().curves.some(c => c.itemId === id), line);
  const tableBefore = await page.evaluate(() => window.__plot.store.getSnapshot().document.items.find(i => i.kind === 'table'));
  const surface = page.locator(board);
  await surface.scrollIntoViewIfNeeded();
  const r = await surface.boundingBox(), cdp = await page.context().newCDPSession(page);
  const { width, height } = (await publication(page)).geometry.viewport;
  await currentReserve(page, { xMin: -15, xMax: 5, yMin: -10, yMax: 10 }, line);
  await page.evaluate(() => { window.__hold = true; });
  await page.mouse.move(r.x + width / 2, r.y + height / 2);
  await page.mouse.down();
  await page.mouse.move(r.x + width * .75, r.y + height / 2, { steps: 6 });
  await page.waitForFunction(() => window.__plot.store.getSnapshot().document.viewport.xMin < -14.8
    && window.__delayed.length > 0);
  assert.equal(await page.locator(phase).getAttribute('data-geometry'), 'preview');
  const frame = await page.evaluate(id => {
    const { document: doc } = window.__plot.store.getSnapshot();
    return { table: doc.items.find(i => i.kind === 'table'), v: doc.viewport,
      curves: window.__plot.stats().curves.filter(c => c.itemId === id) };
  }, line);
  assert.deepEqual(frame.table, tableBefore, 'reserve cannot modify or materialize the table');
  assert.ok(frame.curves.some(c => c.x.some(x => x < -14.8) && c.y.every(y => Math.abs(y - 3) < 1e-10)));
  const sx = r.x + (-13 - frame.v.xMin) / (frame.v.xMax - frame.v.xMin) * width;
  const sy = r.y + (frame.v.yMax - 3) / (frame.v.yMax - frame.v.yMin) * height;
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  assert.ok(pngPixels(Buffer.from(data, 'base64')).matches({ x: sx - 3, y: sy - 3, width: 7, height: 7 }, magenta, 10) > 0);
  await page.mouse.up();
  await page.evaluate(() => {
    window.__hold = false;
    window.__delayed.splice(0).forEach(deliver => deliver());
  });
  await page.locator(`${phase}[data-geometry="accepted"]`).waitFor();
});

test('P11 bounded live point does not remove reserve for its dependent function', { timeout: 45000 }, async t => {
  const { page } = await plottedLine(t, 'p11-pan-live-point', 'y=x^2-1');
  await page.getByText('Дослідити криву', { exact: true }).click();
  await page.getByRole('button', { name: 'Знайти нулі', exact: true }).click();
  await page.getByRole('button', { name: 'Зберегти живу точку 2', exact: true }).click();
  const authored = await page.evaluate(() => {
    const s = window.__plot.store, d = s.getSnapshot().document, live = d.items.find(i => i.featureBinding);
    const [letter, index] = live.featureBinding.symbol.split('_');
    const label = index ? `${letter}_{${index}}` : letter;
    const id = 'reserve-dependent-live-line';
    const source = `y=distance(${label},(0,0))`;
    s.replaceDocument({ ...d, items: [...d.items, { ...d.items[0], id, source,
      curveStyle: { ...d.items[0].curveStyle, color: '#148840', width: 5 } }] });
    return { id, live: live.id };
  });
  await page.waitForFunction(id => document.querySelector('.plot-panel').dataset.geometry === 'accepted'
    && window.__plot.stats().curves.some(c => c.itemId === id), authored.id);
  const livePoint = (await publication(page)).result.value.rows.find(row => row.id === authored.live).result;
  assert.ok(livePoint.ok && livePoint.value.kind === 'point', JSON.stringify(livePoint));
  assert.ok(Math.abs(livePoint.value.coordinates[0] - 1) < 1e-7 && Math.abs(livePoint.value.coordinates[1]) < 1e-7, JSON.stringify(livePoint));
  const surface = page.locator(board);
  await surface.scrollIntoViewIfNeeded();
  const r = await surface.boundingBox(), cdp = await page.context().newCDPSession(page);
  const { width, height } = (await publication(page)).geometry.viewport;
  await currentReserve(page, { xMin: -15, xMax: 5, yMin: -10, yMax: 10 }, authored.id);
  await page.evaluate(() => { window.__hold = true; });
  await page.mouse.move(r.x + width / 2, r.y + height / 2);
  await page.mouse.down();
  await page.mouse.move(r.x + width * .75, r.y + height / 2, { steps: 6 });
  await page.waitForFunction(() => window.__plot.store.getSnapshot().document.viewport.xMin < -14.8
    && window.__delayed.length > 0);
  assert.equal(await page.locator(phase).getAttribute('data-geometry'), 'preview');
  const v = await page.evaluate(() => window.__plot.store.getSnapshot().document.viewport);
  const sx = r.x + (-13 - v.xMin) / (v.xMax - v.xMin) * width;
  const sy = r.y + (v.yMax - 1) / (v.yMax - v.yMin) * height;
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  assert.ok(pngPixels(Buffer.from(data, 'base64')).matches({ x: sx - 3, y: sy - 3, width: 7, height: 7 }, [20, 136, 64], 10) > 0);
  await page.mouse.up();
  await page.evaluate(() => {
    window.__hold = false;
    window.__delayed.splice(0).forEach(deliver => deliver());
  });
  await page.locator(`${phase}[data-geometry="accepted"]`).waitFor();
});

test('P11 list family paints both keyed colors in the newly exposed strip', { timeout: 45000 }, async t => {
  const h = await createPlotHarness(t, 'p11-pan-family');
  const page = await h.open(t, undefined, true);
  await page.evaluate(() => {
    const s = window.__plot.store, doc = s.getSnapshot().document;
    s.replaceDocument({ ...doc, items: doc.items.map((item, i) => i ? item : { ...item, source: 'y=x/10+[1,2]',
      presentation: { curveColor: 'rgb([216,20],[27,136],[96,64])', curveWidth: '5' } }) });
  });
  await currentPlot(page, 'curve', 'exact list family');
  const surface = page.locator(board);
  await surface.scrollIntoViewIfNeeded();
  const r = await surface.boundingBox(), cdp = await page.context().newCDPSession(page);
  const { width, height } = (await publication(page)).geometry.viewport;
  async function frame() {
    const v = await page.evaluate(() => window.__plot.store.getSnapshot().document.viewport);
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    const px = pngPixels(Buffer.from(data, 'base64'));
    const keys = await page.locator(`${board} path[data-element-key]`).evaluateAll(nodes =>
      nodes.map(node => node.getAttribute('data-element-key')).sort());
    assert.equal(keys.length, 2);
    assert.notEqual(keys[0], keys[1]);
    const at = [-.3, .7].map((y, i) => px.matches({
      x: r.x + (-13 - v.xMin) / (v.xMax - v.xMin) * width - 4,
      y: r.y + (v.yMax - y) / (v.yMax - v.yMin) * height - 5, width: 9, height: 11,
    }, [magenta, [20, 136, 64]][i], 10));
    return { keys, at };
  }
  await currentReserve(page, { xMin: -15, xMax: 5, yMin: -10, yMax: 10 });
  await page.evaluate(() => { window.__hold = true; });
  await page.mouse.move(r.x + width / 2, r.y + r.height / 2);
  await page.mouse.down();
  await page.mouse.move(r.x + width * .75, r.y + r.height / 2, { steps: 6 });
  await page.waitForFunction(() => window.__plot.store.getSnapshot().document.viewport.xMin < -14.8 && window.__delayed.length);
  const waiting = await frame();
  await page.mouse.up();
  await page.evaluate(() => {
    window.__hold = false;
    window.__delayed.splice(0).forEach(deliver => deliver());
  });
  await currentPlot(page, 'curve', 'exact list family after pan');
  const exact = await frame();
  assert.deepEqual(waiting.keys, exact.keys);
  assert.ok(exact.at.every(count => count > 0), 'both independent strokes in exact');
  assert.ok(waiting.at.every(count => count > 0), 'both independent strokes before exact swap');
});

// Wait for real Worker output, not an exact publication that says nothing
// about outside coverage. Later checks exercise the renderer, not this trace.
async function currentReserve(page, target = null, row = null) {
  await page.waitForFunction(({ target, row }) => {
    const current = target ?? window.__plot.store.getSnapshot().document.viewport;
    const candidates = window.__workerTraffic.flatMap(w => w.responses).filter(response =>
      response.type === 'reserve-result' && response.geometry?.curves.some(candidate => row === null || candidate.id === row));
    return candidates.some(({ geometry: { viewport: v } }) =>
      v.xMin <= current.xMin && v.xMax >= current.xMax && v.yMin <= current.yMin && v.yMax >= current.yMax);
  }, { target, row }, { timeout: 7000 });
}
