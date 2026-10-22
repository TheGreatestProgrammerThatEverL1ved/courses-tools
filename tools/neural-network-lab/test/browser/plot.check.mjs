import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { build } from 'vite';
import { chromium } from 'playwright';
import config from '../../vite.config.ts';
import { createToolServer } from '../../../../server.mjs';
import { observeWorkers } from './worker-observer.mjs';
import { peakCases, peakError } from '../fixtures/sampling-peaks.ts';
import { powerCases, powerError } from '../fixtures/sampling-power.ts';

const artifacts = resolve(process.env.NNLAB_ARTIFACTS || '/tmp/nnlab-e28a/browser');
async function input(page, source) {
  await page.locator('math-field').evaluate((field, source) => { field.setValue(source); field.dispatchEvent(new InputEvent('input', { bubbles: true })); }, source);
}
async function finish(page) {
  await page.waitForFunction(() => ['ready', 'partial', 'domain', 'error'].includes(document.querySelector('.plot-panel')?.dataset.phase));
}
async function publication(page) {
  return page.evaluate(() => window.__workerTraffic.flatMap(w => w.responses).filter(m => m.type === 'result' && m.geometry).at(-1));
}
// setViewportSize can resolve before responsive layout/ResizeObserver/rAF.
// Read the independent panel extent, not just the board's own old rectangle.
function plotLayoutReady({ width, height, desktop, kind = 'point' }) {
  if (innerWidth !== width || innerHeight !== height || !window.__plot.layoutCurrent()) return false;
  const workspace = document.querySelector('.workspace'), panel = document.querySelector('.plot-panel');
  if (getComputedStyle(workspace).display !== (desktop ? 'grid' : 'flex')
    || !(kind === 'point' ? panel.dataset.phase === 'ready' : ['ready', 'partial'].includes(panel.dataset.phase))) return false;
  const rect = panel.getBoundingClientRect(), notice = panel.querySelector('.plot-notice').getBoundingClientRect();
  const stats = window.__plot.stats(), snapshot = window.__plot.store.getSnapshot();
  const requests = window.__workerTraffic.flatMap(w => w.requests).filter(m => m.type === 'evaluate');
  const request = requests.at(-1);
  const result = window.__workerTraffic.flatMap(w => w.responses).filter(m => m.type === 'result' && m.geometry).at(-1);
  const v = result?.geometry.viewport;
  return stats.width === Math.floor(rect.width) && stats.height === Math.floor(rect.height - notice.height)
    && v?.width === stats.width && v.height === stats.height
    && ['xMin', 'xMax', 'yMin', 'yMax'].every(key => v[key] === snapshot.document.viewport[key])
    && request?.requestId === result.requestId && request.sessionId === result.sessionId
    && Object.keys(snapshot.versions).every(key => result[key] === snapshot.versions[key])
    && result.geometry.curves[0]?.source === snapshot.document.expressionSource
    && (kind === 'point' ? stats.points.length === 1 && stats.curves.length === 0 : stats.curves.length > 0 && stats.points.length === 0);
}
function renderedGeometry(stats, g, v, panned = false) {
  assert.deepEqual(stats.curves.map(c => c.x.map((x, i) => [x, c.y[i]])), g.segments);
  assert.deepEqual(stats.plotting, []);
  assert.equal(stats.width, v.width); assert.equal(stats.height, v.height);
  if (panned) closeBounds({ xMin: stats.box[0], yMax: stats.box[1], xMax: stats.box[2], yMin: stats.box[3] }, v);
  else assert.deepEqual(stats.box.map(n => Math.round(n * 1e9) / 1e9), [v.xMin, v.yMax, v.xMax, v.yMin]);
  for (const c of stats.curves) {
    assert.equal(c.advanced, false); assert.equal(c.smoothing, false);
    assert.equal(c.degree, 1);
    assert.match(c.d, /^\s*M/); assert.ok(!/[CQST]/i.test(c.d));
    for (let i = 0; i < c.x.length; i++) {
      assert.ok(Math.abs(c.screen[i][0] - (c.x[i] - v.xMin) * v.width / (v.xMax - v.xMin)) < 1e-7);
      assert.ok(Math.abs(c.screen[i][1] - (v.yMax - c.y[i]) * v.height / (v.yMax - v.yMin)) < 1e-7);
    }
  }
}

function renderedPoint(stats, geometry, expected, panned = false) {
  const value = geometry.curves[0].result;
  assert.deepEqual(value, { ok: true, value: { kind: 'point', coordinates: expected } });
  assert.equal(stats.curves.length, 0); assert.equal(stats.points.length, 1, JSON.stringify(stats));
  const marker = stats.points[0], v = geometry.viewport;
  assert.deepEqual(marker.coordinates, expected);
  const screen = [(expected[0] - v.xMin) * v.width / (v.xMax - v.xMin), (v.yMax - expected[1]) * v.height / (v.yMax - v.yMin)];
  for (let i = 0; i < 2; i++) assert.ok(Math.abs(marker.screen[i] - screen[i]) < 1e-7);
  assert.ok(Math.abs(marker.cx - screen[0]) < 0.01); assert.ok(Math.abs(marker.cy - screen[1]) < 0.01);
  assert.equal(marker.visible, 'visible'); assert.ok(marker.radius >= marker.size);
  assert.deepEqual(stats.plotting, []);
  assert.equal(stats.width, v.width); assert.equal(stats.height, v.height);
  if (panned) closeBounds({ xMin: stats.box[0], yMax: stats.box[1], xMax: stats.box[2], yMin: stats.box[3] }, v);
  else assert.deepEqual(stats.box.map(n => Math.round(n * 1e9) / 1e9), [v.xMin, v.yMax, v.xMax, v.yMin]);
}

function pointStyle(stats, style, color) {
  assert.equal(stats.points.length, 1); const p = stats.points[0];
  assert.equal(p.stroke, color); assert.equal(p.fill, color); assert.equal(p.size, style.size);
  assert.equal(p.width, 2); assert.equal(p.opacity, style.opacity);
  assert.equal(p.fillOpacity, style.marker === 'open' ? 0 : style.opacity);
  assert.equal(p.attributes.stroke, style.color === 'theme' ? 'var(--color-focus)' : style.color);
  assert.equal(p.attributes.fill, p.attributes.stroke);
  assert.equal(Number(p.attributes['stroke-opacity']), style.opacity);
  assert.equal(Number(p.attributes['fill-opacity']), style.marker === 'open' ? 0 : style.opacity);
  // JSXGraph 1.13.3 adds 1 px to the configured size for a circle.
  assert.equal(Number(p.attributes.rx), style.size + 1); assert.equal(Number(p.attributes.ry), style.size + 1);
}
async function settledPointStyle(page, color) {
  await page.waitForFunction(color => {
    const p = window.__plot.stats().points[0], s = window.__plot.store.getSnapshot().document.pointStyle;
    return p?.stroke === color && p.fill === color && p.size === s.size && p.radius === s.size + 1
      && p.opacity === s.opacity && p.fillOpacity === (s.marker === 'open' ? 0 : s.opacity);
  }, color);
}

async function plotSnapshot(page) {
  return page.evaluate(() => ({
    stats: window.__plot.stats(), snapshot: window.__plot.store.getSnapshot(),
    requests: window.__workerTraffic.flatMap(w => w.requests).filter(m => m.type === 'evaluate').length,
  }));
}
async function pointLabelGeometry(page, text) {
  const label = page.locator('.plot-point-label');
  await label.waitFor();
  assert.equal(await label.textContent(), text);
  const result = await label.evaluate(el => {
    const rect = el.getBoundingClientRect(), surface = el.closest('.plot-surface').getBoundingClientRect();
    const marker = window.__plot.stats().points[0], style = getComputedStyle(el);
    return { x: rect.x - surface.x, y: rect.y - surface.y, w: rect.width, h: rect.height,
      sw: surface.width, sh: surface.height, marker, children: el.childElementCount,
      color: style.color, background: style.backgroundColor, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight };
  });
  const { x, y, w, h, sw, sh, marker } = result, [sx, sy] = marker.screen, gap = marker.size + 8;
  assert.equal(result.children, 0, 'literal text node, no HTML elements');
  assert.ok(x >= 0 && y >= 0 && x + w <= sw + 1 && y + h <= sh + 1, JSON.stringify(result));
  assert.ok(Math.abs((sx > sw / 2 ? sx - x - w : x - sx) - gap) < 1, JSON.stringify(result));
  assert.ok(Math.abs((sy > sh / 2 ? sy - y - h : y - sy) - gap) < 1, JSON.stringify(result));
  assert.ok(result.scrollHeight <= result.clientHeight + 1, 'all label lines fit');
  const luminance = color => color.match(/[\d.]+/g).slice(0, 3).map(n => Number(n) / 255)
    .map(n => n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4)
    .reduce((sum, n, i) => sum + n * [0.2126, 0.7152, 0.0722][i], 0);
  const a = luminance(result.color), b = luminance(result.background);
  assert.ok((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 4.5);
  return result;
}

// Independent parametric slab clipping oracle on ordinary browser fixtures.
// Production clips endpoints against half-planes; this instead intersects t intervals.
function firstVisibleChord(segments, v) {
  for (const segment of segments) for (let i = 1; i < segment.length; i++) {
    const a = segment[i - 1], b = segment[i]; let lo = 0, hi = 1;
    for (const [axis, min, max] of [[0, v.xMin, v.xMax], [1, v.yMin, v.yMax]]) {
      const delta = b[axis] - a[axis];
      if (!delta) { if (a[axis] < min || a[axis] > max) hi = -1; }
      else {
        const t0 = (min - a[axis]) / delta, t1 = (max - a[axis]) / delta;
        lo = Math.max(lo, Math.min(t0, t1)); hi = Math.min(hi, Math.max(t0, t1));
      }
    }
    if (hi <= lo || (a[0] === b[0] && a[1] === b[1])) continue;
    const t = (lo + hi) / 2, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
    return [(x - v.xMin) / (v.xMax - v.xMin) * v.width, (v.yMax - y) / (v.yMax - v.yMin) * v.height];
  }
}
async function curveLabelGeometry(page, text, acceptedPublication, panned = false) {
  const label = page.locator('.plot-curve-label'); await label.waitFor();
  assert.equal(await label.count(), 1); assert.equal(await label.textContent(), text);
  const accepted = acceptedPublication ?? await publication(page), v = accepted.geometry.viewport, g = accepted.geometry.curves[0].result.value;
  const anchor = firstVisibleChord(g.segments, v); assert.ok(anchor);
  const result = await label.evaluate(el => {
    const r = el.getBoundingClientRect(), s = el.closest('.plot-surface').getBoundingClientRect(), css = getComputedStyle(el);
    return { x: r.x - s.x, y: r.y - s.y, w: r.width, h: r.height, sw: s.width, sh: s.height,
      children: el.childElementCount, color: css.color, background: css.backgroundColor,
      scrollHeight: el.scrollHeight, clientHeight: el.clientHeight };
  });
  const { x, y, w, h, sw, sh } = result, [sx, sy] = anchor;
  assert.equal(result.children, 0, 'literal text node');
  assert.ok(x >= 0 && y >= 0 && x + w <= sw + 1 && y + h <= sh + 1, JSON.stringify(result));
  assert.ok(Math.abs((sx > v.width / 2 ? sx - x - w : x - sx) - 8) < 1, JSON.stringify({ result, anchor }));
  assert.ok(Math.abs((sy > v.height / 2 ? sy - y - h : y - sy) - 8) < 1, JSON.stringify({ result, anchor }));
  assert.ok(result.scrollHeight <= result.clientHeight + 1);
  const luminance = color => color.match(/[\d.]+/g).slice(0, 3).map(n => Number(n) / 255)
    .map(n => n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4)
    .reduce((sum, n, i) => sum + n * [0.2126, 0.7152, 0.0722][i], 0);
  const a = luminance(result.color), b = luminance(result.background);
  assert.ok((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 4.5);
  renderedGeometry((await plotSnapshot(page)).stats, g, v, panned);
  return { ...result, anchor };
}

function curveStyle(stats, style, color) {
  assert.ok(stats.curves.length > 0);
  for (const curve of stats.curves) {
    assert.equal(curve.stroke, color); assert.equal(curve.width, style.width); assert.equal(curve.opacity, style.opacity);
    assert.equal(curve.attributes.stroke, style.color === 'theme' ? 'var(--color-focus)' : style.color);
    assert.equal(parseFloat(curve.attributes['stroke-width']), style.width);
    assert.equal(Number(curve.attributes['stroke-opacity']), style.opacity);
    const dash = style.line === 'solid' ? [] : (style.line === 'dashed' ? [10, 10] : [0, 5]).map(n => n * style.width / 2);
    assert.deepEqual(curve.dash === 'none' ? [] : curve.dash.split(/[ ,]+/).map(parseFloat), dash);
    assert.deepEqual(curve.attributes['stroke-dasharray']?.split(/[ ,]+/).map(Number) ?? [], dash);
    assert.equal(curve.cap, style.line === 'dotted' ? 'round' : 'butt');
  }
}
async function themeColor(page) {
  return page.evaluate(() => {
    const e = document.createElement('span'); e.style.color = 'var(--color-focus)'; document.body.append(e);
    const color = getComputedStyle(e).color; e.remove(); return color;
  });
}
async function settledCurveStyle(page, color) {
  const style = await page.evaluate(() => window.__plot.store.getSnapshot().document.curveStyle);
  // JSXGraph transitions stroke/opacity. Wait for their final computed values,
  // rather than asserting on an intermediate animation frame.
  await page.waitForFunction(({ style, color }) => window.__plot.stats().curves.length > 0
    && window.__plot.stats().curves.every(c => c.stroke === color && c.width === style.width && c.opacity === style.opacity), { style, color });
}

// Real browser mouse coordinates, independent of the production pan helper.
async function beginPan(page) {
  const rect = await page.locator('.plot-board').boundingBox();
  const x = Math.round(rect.x + rect.width / 2), y = Math.round(rect.y + rect.height / 2);
  await page.mouse.move(x, y); await page.mouse.down();
  return { x, y, rect };
}
function panBounds(v, dx, dy) {
  const sx = dx * (v.xMax - v.xMin) / v.width, sy = dy * (v.yMax - v.yMin) / v.height;
  return { xMin: v.xMin - sx, xMax: v.xMax - sx, yMin: v.yMin + sy, yMax: v.yMax + sy };
}
function closeBounds(actual, expected) {
  for (const key of ['xMin', 'xMax', 'yMin', 'yMax']) assert.ok(Math.abs(actual[key] - expected[key]) < 1e-11, `${key}: ${actual[key]} ≠ ${expected[key]}`);
}
async function mousePan(page, dx, dy) {
  const start = await beginPan(page);
  await page.mouse.move(start.x + dx, start.y + dy, { steps: 6 }); await page.mouse.up();
}
async function currentPlot(page, kind) {
  const { width, height } = page.viewportSize();
  await page.waitForFunction(plotLayoutReady, { width, height, desktop: width >= 960, kind });
}
async function planeFocus(page) {
  const host = page.getByRole('application', { name: 'Координатна площина графіка', exact: true });
  // The existing panel link focuses the section; Tab reaches its first control.
  await page.getByRole('navigation', { name: 'Перейти до панелі' }).getByRole('link', { name: 'Графіки', exact: true }).click();
  await page.keyboard.press('Tab');
  assert.equal(await host.evaluate(h => h === document.activeElement), true);
  assert.equal(await host.evaluate(h => h.matches(':focus-visible') && parseFloat(getComputedStyle(h).outlineWidth) >= 3), true);
  return host;
}

test('E2.7c: продуктовий renderer, числові координати та lifecycle', { timeout: 180000 }, async t => {
  const temporary = await mkdtemp(join(tmpdir(), 'nnlab-plot-'));
  let server, production, browser;
  const evidence = { scenarios: [], node: process.version };
  t.after(async () => {
    await mkdir(artifacts, { recursive: true }); await writeFile(join(artifacts, 'plot-browser.json'), JSON.stringify(evidence, null, 2));
    await browser?.close();
    for (const s of [server, production]) { s?.closeAllConnections(); if (s?.listening) await new Promise(resolve => s.close(resolve)); }
    await rm(temporary, { recursive: true, force: true });
  });
  await build({ ...config, configFile: false, root: resolve(import.meta.dirname, 'plot-fixture'), logLevel: 'warn',
    build: { ...config.build, outDir: join(temporary, 'fixture/dist'), emptyOutDir: true } });
  server = await createToolServer({ tool: 'fixture', toolsDirectory: temporary }); server.listen(0, '127.0.0.1'); await once(server, 'listening');
  production = await createToolServer({ tool: 'neural-network-lab' }); production.listen(0, '127.0.0.1'); await once(production, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  const productOrigin = `http://127.0.0.1:${production.address().port}`;
  browser = await chromium.launch({ executablePath: process.env.NNLAB_CHROMIUM || '/opt/google/chrome/chrome', headless: true, timeout: 15000 });
  evidence.chrome = browser.version();
  async function open(t, url = origin, delay = false) {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 } }); page.setDefaultTimeout(15000);
    const errors = []; page.on('pageerror', e => errors.push({ message: e.message, stack: e.stack, url: page.url() }));
    t.after(async () => { assert.deepEqual(errors, []); await page.close(); });
    await observeWorkers(page);
    if (delay) await page.addInitScript(() => {
      window.__delayed = []; window.__hold = false;
      const Native = window.Worker;
      window.Worker = class extends Native {
        addEventListener(type, listener, options) {
          if (type !== 'message') return super.addEventListener(type, listener, options);
          this.bound ??= new Map();
          const wrapped = event => {
            const deliver = () => typeof listener === 'function' ? listener.call(this, event) : listener.handleEvent(event);
            if (window.__hold && event.data.type === 'result') window.__delayed.push(deliver); else deliver();
          };
          this.bound.set(listener, wrapped); super.addEventListener(type, wrapped, options);
        }
        removeEventListener(type, listener, options) { super.removeEventListener(type, this.bound?.get(listener) ?? listener, options); this.bound?.delete(listener); }
      };
    });
    await page.goto(url); await page.locator('math-field').waitFor();
    return page;
  }
  await t.test('production: keyboard → snapshot → module Worker → видима крива; CSP без unsafe-eval', async t => {
    const page = await browser.newPage(); page.setDefaultTimeout(15000); t.after(() => page.close());
    const errors = [], violations = [];
    page.on('pageerror', e => errors.push({ message: e.message, stack: e.stack, url: page.url() }));
    await page.addInitScript(() => { window.__csp = []; document.addEventListener('securitypolicyviolation', e => window.__csp.push(e.violatedDirective)); });
    await page.route('**/*', async route => {
      const response = await route.fetch();
      await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; worker-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self'" } });
    });
    await observeWorkers(page); await page.goto(productOrigin);
    await page.locator('math-field').click(); await page.waitForTimeout(100); await page.keyboard.type('x^2'); await finish(page);
    const pub = await publication(page); assert.ok(pub.geometry.curves[0].result.ok);
    assert.equal(await page.locator('.plot-panel').getAttribute('data-phase'), 'ready');
    assert.ok(pub.geometry.curves[0].result.value.segments.length > 0);
    assert.ok(await page.locator('.plot-board svg path').count() > 2);
    assert.ok(page.workers().some(w => /compute\.worker/.test(w.url())));
    assert.deepEqual(await page.evaluate(() => window.__csp), violations); assert.deepEqual(errors, []);
    await mkdir(artifacts, { recursive: true }); await page.screenshot({ path: join(artifacts, 'plot-production.png'), fullPage: true });
    evidence.scenarios.push({ name: t.name, source: pub.geometry.curves[0].source, stats: pub.geometry.curves[0].result.value.stats, csp: violations });
    const requests = await page.evaluate(() => window.__workerTraffic.flatMap(w => w.requests).filter(m => m.type === 'evaluate').length);
    await page.getByText('Вигляд кривої', { exact: true }).click();
    await page.getByRole('spinbutton', { name: 'Товщина лінії (px)' }).fill('4');
    await page.getByRole('combobox', { name: 'Стиль лінії' }).selectOption('dashed');
    const paths = page.locator('.plot-board svg path[stroke-dasharray="20,20"]');
    assert.equal(await paths.count(), pub.geometry.curves[0].result.value.segments.length);
    await page.waitForFunction(() => [...document.querySelectorAll('.plot-board svg path[stroke-dasharray="20,20"]')]
      .every(path => parseFloat(getComputedStyle(path).strokeWidth) === 4));
    for (const path of await paths.all()) assert.equal(await path.evaluate(p => parseFloat(getComputedStyle(p).strokeWidth)), 4);
    assert.equal(await page.evaluate(() => window.__workerTraffic.flatMap(w => w.requests).filter(m => m.type === 'evaluate').length), requests);
    await page.locator('math-field').click();
    // MathLive 0.110.0 transfers focus to its keyboard sink asynchronously.
    await page.waitForFunction(() => document.querySelector('math-field').shadowRoot.activeElement?.matches('[part="keyboard-sink"]'));
    await page.keyboard.press('Control+a'); await page.keyboard.type('(2,4)'); await finish(page);
    assert.match(await page.locator('math-field').evaluate(f => f.value), /2.*[,].*4/);
    await page.waitForFunction(() => {
      const result = window.__workerTraffic.flatMap(w => w.responses).filter(m => m.type === 'result' && m.geometry).at(-1);
      return result?.geometry.curves[0].source === document.querySelector('math-field').value;
    });
    const point = await publication(page);
    assert.deepEqual(point.geometry.curves[0].result, { ok: true, value: { kind: 'point', coordinates: [2, 4] } });
    assert.equal(await page.locator('.plot-panel').getAttribute('data-phase'), 'ready');
    const marker = page.locator('.plot-board svg ellipse:visible'); assert.equal(await marker.count(), 1);
    const markerScreen = await marker.evaluate(el => [Number(el.getAttribute('cx')), Number(el.getAttribute('cy'))]);
    const v = point.geometry.viewport;
    assert.ok(Math.abs(markerScreen[0] - 12 * v.width / 20) < 0.01);
    assert.ok(Math.abs(markerScreen[1] - 6 * v.height / 20) < 0.01);
    assert.deepEqual(await page.evaluate(() => window.__csp), []); assert.deepEqual(errors, []);
    const pointRequests = await page.evaluate(() => window.__workerTraffic.flatMap(w => w.requests).filter(m => m.type === 'evaluate').length);
    const markerNode = await marker.elementHandle();
    await page.getByText('Вигляд точки', { exact: true }).click();
    const pointControls = page.locator('.point-style-controls');
    await pointControls.getByRole('spinbutton', { name: 'Розмір точки (px)' }).fill('8');
    await pointControls.getByRole('combobox', { name: 'Маркер точки' }).selectOption('open');
    await page.waitForFunction(() => {
      const p = [...document.querySelectorAll('.plot-board svg ellipse')].find(e => getComputedStyle(e).visibility === 'visible');
      return Number(p?.getAttribute('rx')) === 9 && Number(getComputedStyle(p).fillOpacity) === 0;
    });
    assert.equal(await markerNode.evaluate(e => e.isConnected), true);
    assert.deepEqual(await marker.evaluate(el => [Number(el.getAttribute('cx')), Number(el.getAttribute('cy'))]), markerScreen);
    assert.equal(await page.evaluate(() => window.__workerTraffic.flatMap(w => w.requests).filter(m => m.type === 'evaluate').length), pointRequests);
    assert.deepEqual(await page.evaluate(() => window.__csp), []); assert.deepEqual(errors, []);
    evidence.scenarios.push({ name: 'production keyboard point/CSP', source: point.geometry.curves[0].source, coordinates: [2, 4], markerScreen });
  });

  await t.test('E2.8a: MathLive → Worker → marker, незалежні mathematical/screen координати й cleanup переходів', async t => {
    const page = await open(t);
    for (const [source, expected] of [['(2,4)', [2, 4]], ['(-1,0)', [-1, 0]], ['(1+1,sigmoid(0))', [2, 0.5]]]) {
      await input(page, source); await finish(page);
      const pub = await publication(page), stats = await page.evaluate(() => window.__plot.stats());
      assert.equal(await page.locator('.plot-panel').getAttribute('data-phase'), 'ready');
      assert.equal(pub.geometry.curves[0].source, await page.locator('math-field').evaluate(f => f.value));
      assert.equal((await page.evaluate(() => window.__plot.store.getSnapshot().document)).expressionSource, pub.geometry.curves[0].source);
      assert.equal(await page.locator('math-field').count(), 1); renderedPoint(stats, pub.geometry, expected);
      evidence.scenarios.push({ name: source, geometry: pub.geometry, marker: stats.points[0] });
    }
    for (const source of ['x^2', '(2,4)', '(2,)', '(q,4)', '(2,1/0)', '(2,10^{400})', '(2,4)', '2x+1']) {
      await input(page, source); await finish(page);
      const pub = await publication(page), stats = await page.evaluate(() => window.__plot.stats());
      if (source === '(2,4)') renderedPoint(stats, pub.geometry, [2, 4]);
      else if (source.includes(',')) {
        assert.equal(await page.locator('.plot-panel').getAttribute('data-phase'), 'error');
        assert.equal(stats.points.length, 0); assert.equal(stats.curves.length, 0);
        assert.ok((await page.locator('.plot-notice').innerText()).length > 0);
      } else { assert.equal(stats.points.length, 0); assert.ok(stats.curves.length > 0); }
    }
    // Offscreen values stay mathematical values; they are never clamped to an edge.
    await input(page, '(200,400)'); await finish(page);
    const off = await publication(page);
    assert.deepEqual(off.geometry.curves[0].result.value.coordinates, [200, 400]);
    assert.deepEqual((await page.evaluate(() => window.__plot.stats())).points[0].coordinates, [200, 400]);
    assert.match(await page.locator('.plot-notice').innerText(), /поза видимою/);
  });

  await t.test('E2.8a: resize, дві теми desktop/narrow та remount зберігають source і координати точки', async t => {
    const page = await open(t); await input(page, '(2,4)'); await finish(page);
    for (const [name, width, height, desktop] of [['desktop', 1366, 768, true], ['narrow', 390, 844, false], ['desktop-return', 1366, 768, true]]) {
      const target = { width, height, desktop };
      if (name !== 'desktop') {
        // Deterministically exercise the stale ready state before each resize:
        // it must not satisfy readiness for the next viewport.
        assert.equal(await page.evaluate(plotLayoutReady, target), false);
      }
      await page.setViewportSize({ width, height });
      await page.waitForFunction(plotLayoutReady, target);
      const before = await page.evaluate(() => ({
        source: window.__plot.store.getSnapshot().document.expressionSource,
        requests: window.__workerTraffic.flatMap(w => w.requests).filter(m => m.type === 'evaluate').length,
        created: window.__plot.stats().created,
      }));
      const resized = await publication(page);
      renderedPoint(await page.evaluate(() => window.__plot.stats()), resized.geometry, [2, 4]);
      for (const theme of ['light', 'dark']) {
        await page.getByRole('combobox', { name: 'Тема' }).selectOption(theme);
        await page.waitForFunction(() => {
          const e = document.createElement('span'); e.style.color = 'var(--color-focus)'; document.body.append(e);
          const color = getComputedStyle(e).color; e.remove();
          return window.__plot.stats().points[0]?.fill === color;
        });
        const pub = await publication(page), stats = await page.evaluate(() => window.__plot.stats());
        renderedPoint(stats, pub.geometry, [2, 4]);
        assert.equal(stats.points[0].fill, await page.evaluate(() => { const e = document.createElement('span'); e.style.color = 'var(--color-focus)'; document.body.append(e); const color = getComputedStyle(e).color; e.remove(); return color; }));
        assert.equal(stats.created, before.created);
        assert.equal(await page.evaluate(() => window.__workerTraffic.flatMap(w => w.requests).filter(m => m.type === 'evaluate').length), before.requests);
        assert.equal(await page.evaluate(() => window.__plot.store.getSnapshot().document.expressionSource), before.source);
        assert.equal(await page.locator('math-field').evaluate(f => f.value), before.source);
        assert.deepEqual(pub, resized);
        assert.equal(await page.evaluate(plotLayoutReady, target), true);
        await page.locator('#graphs-panel').scrollIntoViewIfNeeded();
        await page.screenshot({ path: join(artifacts, `point-${name}-${theme}.png`), fullPage: true });
        evidence.scenarios.push({ name: `point-${name}-${theme}`, source: before.source, requests: before.requests, created: before.created, marker: stats.points[0], viewport: pub.geometry.viewport });
      }
    }
    for (let n = 0; n < 3; n++) {
      await page.evaluate(() => window.__plot.unmount());
      await page.waitForFunction(() => window.__plot.stats().active === 0 && window.__workerTraffic.every(w => w.terminated));
      assert.equal(await page.locator('.plot-board svg').count(), 0);
      await page.evaluate(() => window.__plot.mount());
      // A new board first reports its unmeasured extent. Wait for the accepted
      // current computation, rather than treating that transient error as done.
      await page.locator('.plot-panel[data-phase="ready"]').waitFor();
      assert.equal((await page.evaluate(() => window.__plot.stats())).active, 1);
      renderedPoint(await page.evaluate(() => window.__plot.stats()), (await publication(page)).geometry, [2, 4]);
    }
  });

  await t.test('E2.8d: keyboard, всі SVG-сегменти/точка, opacity=0/offscreen і toggle без Worker traffic', async t => {
    const page = await open(t);
    const toggle = page.getByRole('checkbox', { name: 'Показувати графік', exact: true });
    for (const source of ['1/x', '(2,4)', '(200,400)']) {
      await input(page, source); await finish(page);
      const baseline = await plotSnapshot(page), pub = await publication(page);
      const traffic = await page.evaluate(() => window.__workerTraffic.map(w => w.requests));
      await page.evaluate(() => {
        window.__geometryNodes = [...document.querySelectorAll('.plot-board svg path, .plot-board svg ellipse')];
      });
      const original = source === '1/x' ? baseline.stats.curves : baseline.stats.points;
      if (source === '1/x') {
        assert.ok(original.length >= 2); renderedGeometry(baseline.stats, pub.geometry.curves[0].result.value, pub.geometry.viewport);
        for (const c of original) assert.ok(c.x.at(-1) < 0 || c.x[0] > 0);
      } else renderedPoint(baseline.stats, pub.geometry, source === '(2,4)' ? [2, 4] : [200, 400]);
      for (const visible of [false, true, false, true]) {
        await toggle.focus(); await page.keyboard.press('Space');
        await page.waitForFunction(visible => document.querySelector('.plot-panel').dataset.visible === String(visible), visible);
        assert.equal(await toggle.isChecked(), visible);
        assert.equal(await toggle.evaluate(el => el === document.activeElement && el.matches(':focus-visible')), true);
        assert.ok(await toggle.evaluate(el => parseFloat(getComputedStyle(el).outlineWidth)) >= 2);
        const now = await plotSnapshot(page), items = source === '1/x' ? now.stats.curves : now.stats.points;
        assert.deepEqual(items, original.map(item => ({ ...item, visible: visible ? 'visible' : 'hidden' })));
        assert.deepEqual(now.snapshot.document, { ...baseline.snapshot.document, expressionVisible: visible });
        assert.deepEqual(now.snapshot.versions, baseline.snapshot.versions); assert.equal(now.stats.created, baseline.stats.created);
        assert.deepEqual(await publication(page), pub);
        assert.deepEqual(await page.evaluate(() => window.__workerTraffic.map(w => w.requests)), traffic);
        assert.equal(await page.evaluate(() => window.__geometryNodes.every(node => node.isConnected)), true);
        assert.equal((await page.locator('.plot-notice').innerText()).includes('Графік приховано.'), !visible);
      }
      // Opacity is independent: showing an opacity-zero object must preserve zero.
      await page.evaluate(() => {
        const s = window.__plot.store, d = s.getSnapshot().document;
        s.dispatch({ type: 'set-curve-style', style: { ...d.curveStyle, opacity: 0 } });
        s.dispatch({ type: 'set-point-style', style: { ...d.pointStyle, opacity: 0 } });
      });
      await toggle.uncheck(); await toggle.check();
      const now = await plotSnapshot(page), items = source === '1/x' ? now.stats.curves : now.stats.points;
      assert.ok(items.every(item => item.opacity === 0 && item.visible === 'visible'));
      assert.equal(now.requests, baseline.requests); assert.deepEqual(await publication(page), pub);
      if (source === '(200,400)') assert.match(await page.locator('.plot-notice').innerText(), /Точка поза видимою областю/);
    }
  });

  await t.test('E2.8d: hidden source/viewport/styles, pending/stale та invalid→valid з visibility/style undo', async t => {
    const page = await open(t, origin, true), toggle = page.getByRole('checkbox', { name: 'Показувати графік', exact: true });
    await input(page, '(2,4)'); await finish(page); await toggle.uncheck();
    await page.evaluate(() => { window.__hold = true; }); await input(page, '(3,5)');
    await page.waitForFunction(() => window.__delayed.length > 0);
    await input(page, '1/x');
    await page.evaluate(() => {
      const s = window.__plot.store, d = s.getSnapshot().document;
      s.dispatch({ type: 'set-viewport', viewport: { ...d.viewport, xMax: 8 } });
      s.dispatch({ type: 'set-curve-style', style: { color: '#336699', width: 5, opacity: 0.6, line: 'dotted' } });
      s.dispatch({ type: 'set-point-style', style: { color: '#c74440', size: 9, opacity: 0.4, marker: 'open' } });
    });
    const pending = await plotSnapshot(page);
    await toggle.check();
    const visibility = page.locator('.expression-visibility-controls');
    await visibility.getByRole('button', { name: 'Скасувати останню зміну документа', exact: true }).click();
    await visibility.getByRole('button', { name: 'Повторити останню зміну документа', exact: true }).click();
    await page.evaluate(() => { window.__plot.store.undo(); window.__plot.store.undo(); window.__plot.store.redo(); window.__plot.store.redo(); });
    let now = await plotSnapshot(page);
    assert.equal(await page.locator('.plot-panel').getAttribute('data-phase'), 'waiting');
    assert.equal(now.stats.points.length + now.stats.curves.length, 0);
    assert.deepEqual(now.snapshot.versions, pending.snapshot.versions);
    await toggle.uncheck();
    // Deliver the old point and any older viewport result through the real scheduler.
    await page.evaluate(() => { window.__hold = false; window.__delayed.splice(0).forEach(deliver => deliver()); });
    await finish(page);
    now = await plotSnapshot(page); const pub = await publication(page);
    assert.equal(pub.geometry.curves[0].source, '1/x'); assert.equal(pub.geometry.viewport.xMax, 8);
    renderedGeometry(now.stats, pub.geometry.curves[0].result.value, pub.geometry.viewport);
    assert.ok(now.stats.curves.every(c => c.visible === 'hidden'));
    const requests = now.requests;
    await toggle.check(); now = await plotSnapshot(page); assert.equal(now.requests, requests);
    curveStyle(now.stats, now.snapshot.document.curveStyle, 'rgb(51, 102, 153)');
    assert.ok(now.stats.curves.every(c => c.visible === 'visible'));
    await toggle.uncheck(); await input(page, '(2,)'); await finish(page);
    const error = await page.locator('.plot-notice').innerText(), errorRequests = (await plotSnapshot(page)).requests;
    assert.match(error, /Графік приховано/); assert.equal(await page.locator('.plot-panel').getAttribute('data-phase'), 'error');
    await toggle.check(); await page.evaluate(() => { window.__plot.store.undo(); window.__plot.store.redo(); });
    now = await plotSnapshot(page); assert.equal(now.stats.points.length + now.stats.curves.length, 0);
    assert.equal(now.requests, errorRequests); assert.equal(await page.locator('.plot-notice').innerText(), error.replace('Графік приховано. ', ''));
    await toggle.uncheck(); await input(page, '(4,6)'); await finish(page);
    now = await plotSnapshot(page); assert.deepEqual(now.stats.points[0].coordinates, [4, 6]); assert.equal(now.stats.points[0].visible, 'hidden');
    pointStyle(now.stats, now.snapshot.document.pointStyle, 'rgb(199, 68, 64)');
    const hiddenRequests = now.requests; await toggle.check(); now = await plotSnapshot(page);
    renderedPoint(now.stats, (await publication(page)).geometry, [4, 6]); assert.equal(now.requests, hiddenRequests);
    evidence.scenarios.push({ name: 'visibility-hidden-transitions', snapshot: now.snapshot, stats: now.stats, requests: now.requests });
  });

  await t.test('E2.8d: дві теми, narrow/resize/remount, hidden styles і числовий transaction UI', async t => {
    const page = await open(t), toggle = page.getByRole('checkbox', { name: 'Показувати графік', exact: true });
    for (const [kind, source] of [['curve', '1/x'], ['point', '(2,4)']]) {
      await input(page, source); await finish(page); await toggle.uncheck();
      for (const [name, width, height, desktop] of [['desktop', 1366, 768, true], ['narrow', 390, 844, false], ['desktop-return', 1366, 768, true]]) {
        await page.setViewportSize({ width, height }); await page.waitForFunction(plotLayoutReady, { width, height, desktop, kind });
        for (const theme of ['light', 'dark']) {
          await page.getByRole('combobox', { name: 'Тема' }).selectOption(theme);
          const baseline = await plotSnapshot(page);
          assert.equal(baseline.snapshot.document.expressionVisible, false);
          const items = kind === 'curve' ? baseline.stats.curves : baseline.stats.points;
          assert.ok(items.length > 0 && items.every(item => item.visible === 'hidden'));
          await toggle.focus(); await page.keyboard.press('Space');
          let now = await plotSnapshot(page); assert.equal(now.requests, baseline.requests);
          assert.ok((kind === 'curve' ? now.stats.curves : now.stats.points).every(item => item.visible === 'visible'));
          await page.keyboard.press('Space');
          assert.equal(await toggle.evaluate(el => el === document.activeElement && el.matches(':focus-visible')), true);
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
          await toggle.scrollIntoViewIfNeeded();
          await page.screenshot({ path: join(artifacts, `visibility-${kind}-${name}-${theme}.png`), fullPage: true });
          evidence.scenarios.push({ name: `visibility-${kind}-${name}-${theme}`, snapshot: now.snapshot, requests: now.requests });
        }
      }
      // Style edits while hidden are applied to the same accepted geometry.
      await page.evaluate(() => {
        const s = window.__plot.store, d = s.getSnapshot().document;
        s.dispatch({ type: 'set-curve-style', style: { ...d.curveStyle, width: 6, opacity: 0.5 } });
        s.dispatch({ type: 'set-point-style', style: { ...d.pointStyle, size: 8, marker: 'open' } });
      });
      const before = await plotSnapshot(page);
      await page.evaluate(() => window.__plot.unmount());
      await page.waitForFunction(() => window.__plot.stats().active === 0 && window.__workerTraffic.every(w => w.terminated));
      assert.equal(await page.locator('.plot-board svg').count(), 0);
      await page.evaluate(() => window.__plot.mount()); await page.locator('math-field').waitFor();
      await page.waitForFunction(plotLayoutReady, { width: 1366, height: 768, desktop: true, kind });
      let now = await plotSnapshot(page); assert.equal(now.stats.active, 1);
      assert.deepEqual(now.snapshot.document, before.snapshot.document);
      assert.ok((kind === 'curve' ? now.stats.curves : now.stats.points).every(item => item.visible === 'hidden'));
      const requests = now.requests; await toggle.check(); now = await plotSnapshot(page); assert.equal(now.requests, requests);
      if (kind === 'point') { renderedPoint(now.stats, (await publication(page)).geometry, [2, 4]); pointStyle(now.stats, now.snapshot.document.pointStyle, await themeColor(page)); }
      else curveStyle(now.stats, now.snapshot.document.curveStyle, await themeColor(page));
    }
    await page.evaluate(() => window.__plot.store.beginTransaction()); assert.equal(await toggle.isDisabled(), true);
    assert.equal(await page.locator('.expression-visibility-controls button:enabled').count(), 0);
    await page.evaluate(() => window.__plot.store.cancelTransaction()); assert.equal(await toggle.isEnabled(), true);
  });

  await t.test('E2.8d refinement: спільні назви й хронологія visibility → style → undo/redo через controls', async t => {
    const page = await open(t);
    const undoName = 'Скасувати останню зміну документа', redoName = 'Повторити останню зміну документа';
    for (const [layout, width, height, desktop] of [['desktop', 1366, 768, true], ['narrow', 390, 844, false]]) {
      await page.setViewportSize({ width, height });
      for (const theme of ['light', 'dark']) {
        await page.getByRole('combobox', { name: 'Тема' }).selectOption(theme);
        // Start each scenario with empty document history; source is still owned by MathLive.
        await page.evaluate(() => window.__plot.store.replaceDocument({ ...window.__plot.store.getSnapshot().document,
          expressionSource: 'x', expressionVisible: true,
          curveStyle: { color: 'theme', width: 2, opacity: 1, line: 'solid' },
          pointStyle: { color: 'theme', size: 4, opacity: 1, marker: 'filled' } }));
        await finish(page);
        const field = page.locator('math-field');
        await field.focus(); await page.keyboard.press('Control+A');
        await field.evaluate(element => {
          const clipboardData = new DataTransfer(); clipboardData.setData('text/plain', 'x^2');
          element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
        });
        await page.waitForFunction(plotLayoutReady, { width, height, desktop, kind: 'curve' });
        for (const selector of ['.curve-style-controls', '.point-style-controls']) {
          const details = page.locator(selector);
          if (!await details.evaluate(el => el.open)) await details.locator('summary').press('Enter');
        }
        const visibility = page.locator('.expression-visibility-controls'), curve = page.locator('.curve-style-controls'), point = page.locator('.point-style-controls');
        const scopes = [visibility, curve, point];
        for (const [index, controls] of scopes.entries()) {
          for (const [name, text] of [[undoName, index === 0 ? '↶' : 'Скасувати'], [redoName, index === 0 ? '↷' : 'Повторити']]) {
            const button = controls.getByRole('button', { name, exact: true });
            assert.equal(await button.getAttribute('aria-label'), name); assert.equal(await button.getAttribute('title'), name);
            assert.equal(await button.innerText(), text); assert.equal(await button.isDisabled(), true);
          }
        }
        const baseline = await plotSnapshot(page), accepted = await publication(page);
        const source = await field.evaluate(f => f.value), mathHistory = await field.evaluate(f => ({ undo: f.canUndo(), redo: f.canRedo() }));
        assert.equal(mathHistory.undo, true);
        const traffic = await page.evaluate(() => window.__workerTraffic.flatMap(w => w.requests));
        const toggle = page.getByRole('checkbox', { name: 'Показувати графік', exact: true });
        async function state(visible, thickness, size = 4) {
          await page.waitForFunction(({ visible, thickness, size }) => {
            const d = window.__plot.store.getSnapshot().document, stats = window.__plot.stats();
            return d.expressionVisible === visible && d.curveStyle.width === thickness && d.pointStyle.size === size
              // JSXGraph defers painting hidden objects; inspect the accepted board style too.
              && stats.curves.length > 0 && stats.curves.every(c => c.configuredWidth === thickness
                && (!visible || c.width === thickness) && c.visible === (visible ? 'visible' : 'hidden'));
          }, { visible, thickness, size });
          const now = await plotSnapshot(page);
          assert.deepEqual(now.snapshot.document, { ...baseline.snapshot.document, expressionVisible: visible,
            curveStyle: { ...baseline.snapshot.document.curveStyle, width: thickness }, pointStyle: { ...baseline.snapshot.document.pointStyle, size } });
          assert.deepEqual(now.snapshot.versions, baseline.snapshot.versions); assert.equal(await field.evaluate(f => f.value), source);
          assert.equal(await curve.getByRole('spinbutton', { name: 'Товщина лінії (px)' }).inputValue(), String(thickness));
          assert.equal(await point.getByRole('spinbutton', { name: 'Розмір точки (px)' }).inputValue(), String(size));
          assert.deepEqual(await field.evaluate(f => ({ undo: f.canUndo(), redo: f.canRedo() })), mathHistory);
          assert.deepEqual(await page.evaluate(() => window.__workerTraffic.flatMap(w => w.requests)), traffic);
          assert.deepEqual(await publication(page), accepted);
          assert.deepEqual(now.stats.curves.map(c => ({ id: c.id, x: c.x, y: c.y })), baseline.stats.curves.map(c => ({ id: c.id, x: c.x, y: c.y })));
          for (const controls of scopes) {
            assert.equal(await controls.getByRole('button', { name: undoName, exact: true }).isDisabled(), now.snapshot.history.undoDepth === 0);
            assert.equal(await controls.getByRole('button', { name: redoName, exact: true }).isDisabled(), now.snapshot.history.redoDepth === 0);
          }
        }
        await toggle.uncheck(); await state(false, 2);
        await curve.getByRole('spinbutton', { name: 'Товщина лінії (px)' }).fill('6'); await state(false, 6);
        const undo = visibility.getByRole('button', { name: undoName, exact: true });
        await undo.press('Enter'); await state(false, 2);
        assert.equal(await undo.evaluate(el => el === document.activeElement && el.matches(':focus-visible')), true);
        assert.ok(await undo.evaluate(el => parseFloat(getComputedStyle(el).outlineWidth)) >= 2);
        await point.getByRole('button', { name: redoName, exact: true }).press('Enter'); await state(false, 6);
        await curve.getByRole('button', { name: undoName, exact: true }).press('Enter'); await state(false, 2);
        await point.getByRole('button', { name: undoName, exact: true }).press('Enter'); await state(true, 2);
        await visibility.getByRole('button', { name: redoName, exact: true }).press('Enter'); await state(false, 2);
        await curve.getByRole('button', { name: redoName, exact: true }).press('Enter'); await state(false, 6);
        await point.getByRole('spinbutton', { name: 'Розмір точки (px)' }).fill('9'); await state(false, 6, 9);
        await visibility.getByRole('button', { name: undoName, exact: true }).press('Enter'); await state(false, 6, 4);
        await curve.getByRole('button', { name: redoName, exact: true }).press('Enter'); await state(false, 6, 9);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        for (const controls of scopes) assert.equal(await controls.evaluate(el => el.scrollWidth > el.clientWidth), false);
        await visibility.getByRole('button', { name: undoName, exact: true }).focus();
        await page.screenshot({ path: join(artifacts, `document-history-${layout}-${theme}.png`), fullPage: true });
        evidence.scenarios.push({ name: `document-history-${layout}-${theme}`, snapshot: (await plotSnapshot(page)).snapshot, requests: traffic });
      }
    }
  });

  await t.test('E2.8d: production keyboard/focus, document undo/redo зберігає MathLive source/undo', async t => {
    const page = await open(t, productOrigin), field = page.locator('math-field');
    await field.focus(); await page.keyboard.type('x'); await finish(page);
    await field.focus(); await page.keyboard.press('Control+A');
    await field.evaluate(element => {
      const clipboardData = new DataTransfer(); clipboardData.setData('text/plain', '(2,4)');
      element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
    });
    await finish(page);
    const source = await field.evaluate(f => f.value), undo = await field.evaluate(f => ({ undo: f.canUndo(), redo: f.canRedo() }));
    assert.equal(undo.undo, true);
    await page.keyboard.press('Tab'); await page.waitForFunction(() => document.activeElement?.classList.contains('keypad-toggle'));
    await page.keyboard.press('Tab'); const toggle = page.getByRole('checkbox', { name: 'Показувати графік', exact: true });
    assert.equal(await toggle.evaluate(el => el === document.activeElement), true); await page.keyboard.press('Space');
    await page.locator('.plot-panel[data-visible="false"]').waitFor();
    assert.match(await page.locator('.plot-notice').innerText(), /Графік приховано/);
    await page.keyboard.press('Tab'); const controls = page.locator('.expression-visibility-controls');
    assert.equal(await controls.getByRole('button', { name: 'Скасувати останню зміну документа', exact: true }).evaluate(el => el === document.activeElement), true);
    await page.keyboard.press('Enter'); await page.locator('.plot-panel[data-visible="true"]').waitFor();
    await controls.getByRole('button', { name: 'Повторити останню зміну документа', exact: true }).press('Enter');
    await page.locator('.plot-panel[data-visible="false"]').waitFor();
    assert.equal(await field.evaluate(f => f.value), source);
    assert.deepEqual(await field.evaluate(f => ({ undo: f.canUndo(), redo: f.canRedo() })), undo);
    await field.focus(); await page.keyboard.press('Control+Z'); await finish(page); assert.equal(await field.evaluate(f => f.value), 'x');
    await page.keyboard.press('Control+Y'); await finish(page); assert.equal(await field.evaluate(f => f.value), source);
    assert.equal(await toggle.isChecked(), false); await toggle.check();
    await page.waitForFunction(() => document.querySelector('.plot-panel').dataset.visible === 'true'
      && [...document.querySelectorAll('.numeric-plot-point')].some(el => getComputedStyle(el).visibility === 'visible'));
  });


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
      await page.evaluate(kind => window.__plot.store.replaceDocument({ ...window.__plot.store.getSnapshot().document,
        expressionSource: kind === 'point' ? '(3,0)' : 'x+1', viewport: { xMin: -4, xMax: 12, yMin: -6, yMax: 10 },
        pointLabel: { text: 'Keys P', visible: true }, curveLabel: { text: 'Keys C', visible: true } }), kind);
      await currentPlot(page, kind); await planeFocus(page);
      const states = [(await plotSnapshot(page)).snapshot.document.viewport];
      const cases = [['ArrowLeft', -10, 0], ['ArrowRight', 10, 0], ['ArrowUp', 0, -10], ['ArrowDown', 0, 10],
        ['Shift+ArrowLeft', -40, 0], ['Shift+ArrowRight', 40, 0], ['Shift+ArrowUp', 0, -40], ['Shift+ArrowDown', 0, 40]];
      async function check() {
        await currentPlot(page, kind);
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
        await page.keyboard.press(key); await check();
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
        await page.keyboard.down('ArrowRight'); await check();
        closeBounds((await plotSnapshot(page)).snapshot.document.viewport, panBounds(v, 10, 0));
        states.push((await plotSnapshot(page)).snapshot.document.viewport);
      }
      await page.keyboard.up('ArrowRight');
      assert.deepEqual(await page.evaluate(() => window.__keyRepeats), [false, true, true]);
      assert.equal((await plotSnapshot(page)).snapshot.history.undoDepth, states.length - 1);
      const history = page.locator('.expression-visibility-controls');
      for (let n = states.length - 2; n >= 0; n--) {
        await history.getByRole('button', { name: 'Скасувати останню зміну документа', exact: true }).click(); await check();
        closeBounds((await plotSnapshot(page)).snapshot.document.viewport, states[n]);
      }
      for (let n = 1; n < states.length; n++) {
        await history.getByRole('button', { name: 'Повторити останню зміну документа', exact: true }).click(); await check();
        closeBounds((await plotSnapshot(page)).snapshot.document.viewport, states[n]);
      }
    }
  });

  await t.test('E2.9c.2: editor/controls/splitters/inspector isolation, modifiers, mouse/numeric guard and atomic numerical diagnostic', async t => {
    const page = await open(t); await input(page, '(2,4)'); await currentPlot(page, 'point');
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
    for (const locator of [page.getByRole('button', { name: 'Початковий вид', exact: true }), page.getByRole('combobox', { name: 'Тема', exact: true }),
      page.getByRole('separator', { name: 'Функції', exact: true }), page.getByRole('separator', { name: 'Графіки', exact: true }), page.getByRole('separator', { name: 'Нейромережа', exact: true })]) {
      await locator.focus(); await unchanged(() => page.keyboard.press('ArrowLeft')); await unchanged(() => page.keyboard.press('Shift+ArrowRight'));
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
    await currentPlot(page, 'point'); await planeFocus(page);
    await page.evaluate(() => window.__plot.store.beginTransaction());
    await unchanged(() => page.keyboard.press('ArrowLeft')); await unchanged(() => page.keyboard.press('Shift+ArrowDown'));
    await page.evaluate(() => window.__plot.store.cancelTransaction());
    await planeFocus(page); const drag = await beginPan(page);
    await page.mouse.move(drag.x + 20, drag.y + 15);
    await page.waitForFunction(() => window.__plot.store.getSnapshot().document.viewport.xMin !== -10);
    await unchanged(() => page.keyboard.press('ArrowRight'));
    await page.keyboard.press('Escape'); await page.mouse.up();
    await page.evaluate(() => window.__plot.store.replaceDocument({ ...window.__plot.store.getSnapshot().document,
      expressionSource: '', viewport: { xMin: -10, xMax: 10, yMin: 1.6e308, yMax: Number.MAX_VALUE } }));
    await planeFocus(page);
    await unchanged(() => page.keyboard.press('Shift+ArrowDown'));
    await page.locator('.plot-pan-error').waitFor(); assert.match(await page.locator('.plot-pan-error').textContent(), /Не вдалося зсунути графік/);
    await page.evaluate(() => window.__plot.store.replaceDocument({ ...window.__plot.store.getSnapshot().document,
      expressionSource: '(2,4)', viewport: { xMin: -10, xMax: 10, yMin: -10, yMax: 10 } }));
    await currentPlot(page, 'point'); await page.keyboard.press('ArrowLeft'); await currentPlot(page, 'point');
    assert.equal(await page.locator('.plot-pan-error').count(), 0);
  });

  await t.test('E2.9c.2: pending/burst repeat uses latest bounds, stale duplicate response cannot restore geometry or either label', async t => {
    const page = await open(t, origin, true);
    for (const kind of ['point', 'curve']) {
      await page.evaluate(kind => window.__plot.store.replaceDocument({ ...window.__plot.store.getSnapshot().document,
        expressionSource: kind === 'point' ? '(2,4)' : 'x', viewport: { xMin: -10, xMax: 10, yMin: -10, yMax: 10 },
        pointLabel: { text: 'Latest keys P', visible: true }, curveLabel: { text: 'Latest keys C', visible: true } }), kind);
      await currentPlot(page, kind); await planeFocus(page);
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
      await currentPlot(page, kind);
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
      await page.getByRole('combobox', { name: 'Тема', exact: true }).selectOption(theme);
      for (const kind of ['point', 'curve']) {
        await page.evaluate(kind => window.__plot.store.replaceDocument({ ...window.__plot.store.getSnapshot().document,
          expressionSource: kind === 'point' ? '(2,4)' : 'x', viewport: { xMin: -10, xMax: 10, yMin: -10, yMax: 10 },
          pointLabel: { text: 'Keyboard P', visible: true }, curveLabel: { text: 'Keyboard C', visible: true } }), kind);
        for (const [layout, width, height] of [['desktop', 1366, 768], ['narrow', 390, 844], ['return', 1366, 768]]) {
          await page.setViewportSize({ width, height }); await currentPlot(page, kind); await planeFocus(page);
          const before = await plotSnapshot(page), v = (await publication(page)).geometry.viewport;
          await page.keyboard.press('Shift+ArrowDown'); await currentPlot(page, kind);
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
      await page.evaluate(() => window.__plot.mount()); await currentPlot(page, 'curve'); await planeFocus(page);
      await page.keyboard.press('ArrowLeft'); await currentPlot(page, 'curve');
      assert.equal((await plotSnapshot(page)).snapshot.history.undoDepth, before.history.undoDepth + 1);
      assert.equal((await plotSnapshot(page)).stats.active, 1);
    }
    evidence.scenarios.push({ name: t.name, snapshot: (await plotSnapshot(page)).snapshot });
  });

  await t.test('E2.9c.1: production real mouse drag, document undo/redo and independent MathLive source/history', async t => {
    const page = await open(t, productOrigin), field = page.locator('math-field');
    await field.click();
    await page.waitForFunction(() => document.querySelector('math-field').shadowRoot.activeElement?.matches('[part="keyboard-sink"]'));
    await page.keyboard.type('x'); await finish(page);
    const before = (await publication(page)).geometry.viewport;
    const drag = await beginPan(page); await page.mouse.move(drag.x + 60, drag.y + 40);
    // pointerdown preserves editor focus; MathLive can still edit during pan.
    await page.keyboard.press('End'); await page.keyboard.type('+1');
    const during = await field.evaluate(f => f.value);
    await page.mouse.up(); await finish(page); assert.equal(await field.evaluate(f => f.value), during);
    const after = (await publication(page)).geometry.viewport;
    closeBounds(after, panBounds(before, 60, 40));
    await field.click();
    await page.waitForFunction(() => document.querySelector('math-field').shadowRoot.activeElement?.matches('[part="keyboard-sink"]'));
    await page.keyboard.press('End'); await page.keyboard.type('+1'); await finish(page);
    const source = await field.evaluate(f => f.value), controls = page.locator('.expression-visibility-controls');
    await controls.getByRole('button', { name: 'Скасувати останню зміну документа', exact: true }).click(); await finish(page);
    closeBounds((await publication(page)).geometry.viewport, before); assert.equal(await field.evaluate(f => f.value), source);
    assert.ok(await controls.getByRole('button', { name: 'Скасувати останню зміну документа', exact: true }).isDisabled());
    await controls.getByRole('button', { name: 'Повторити останню зміну документа', exact: true }).click(); await finish(page);
    closeBounds((await publication(page)).geometry.viewport, after); assert.equal(await field.evaluate(f => f.value), source);
    await field.click();
    await page.waitForFunction(() => document.querySelector('math-field').shadowRoot.activeElement?.matches('[part="keyboard-sink"]'));
    await page.keyboard.press('Control+z'); await finish(page);
    assert.notEqual(await field.evaluate(f => f.value), source); closeBounds((await publication(page)).geometry.viewport, after);
  });

  await t.test('E2.9c.1: real horizontal/vertical/diagonal point/curve drag, labels, single undo/redo, click/return preserve redo and controls', async t => {
    const page = await open(t);
    for (const kind of ['point', 'curve']) {
      await page.evaluate(kind => window.__plot.store.replaceDocument({ ...window.__plot.store.getSnapshot().document,
        expressionSource: kind === 'point' ? '(3,0)' : 'x', viewport: { xMin: -4, xMax: 12, yMin: -6, yMax: 10 },
        pointLabel: { text: 'Pan P', visible: true }, curveLabel: { text: 'Pan C', visible: true } }), kind);
      await finish(page);
      for (const [dx, dy] of [[40, 0], [0, -30], [50, 35]]) {
        const before = await plotSnapshot(page), v = (await publication(page)).geometry.viewport;
        const expected = panBounds(v, dx, dy);
        await mousePan(page, dx, dy); await finish(page);
        let now = await plotSnapshot(page), pub = await publication(page);
        closeBounds(now.snapshot.document.viewport, expected);
        assert.deepEqual(now.snapshot.document, { ...before.snapshot.document, viewport: now.snapshot.document.viewport });
        assert.deepEqual(now.snapshot.history, { undoDepth: before.snapshot.history.undoDepth + 1, redoDepth: 0, transactionActive: false });
        assert.equal(now.snapshot.versions.mathRevision, before.snapshot.versions.mathRevision);
        assert.equal(now.snapshot.versions.inputRevision, before.snapshot.versions.inputRevision);
        if (kind === 'point') {
          renderedPoint(now.stats, pub.geometry, [3, 0], true); await pointLabelGeometry(page, 'Pan P');
          const previousScreen = before.stats.points[0].screen, screen = now.stats.points[0].screen;
          assert.ok(Math.abs(screen[0] - previousScreen[0] - dx) < 1e-7);
          assert.ok(Math.abs(screen[1] - previousScreen[1] - dy) < 1e-7);
        } else {
          const g = pub.geometry.curves[0].result.value; renderedGeometry(now.stats, g, pub.geometry.viewport, true);
          for (const segment of g.segments) for (const [x, y] of segment) assert.ok(Math.abs(y - x) < 1e-10);
          await curveLabelGeometry(page, 'Pan C', undefined, true);
        }
        const controls = page.locator('.expression-visibility-controls');
        await controls.getByRole('button', { name: 'Скасувати останню зміну документа', exact: true }).click(); await finish(page);
        closeBounds((await plotSnapshot(page)).snapshot.document.viewport, before.snapshot.document.viewport);
        const redoBefore = await plotSnapshot(page);
        await mousePan(page, 0, 0);
        const start = await beginPan(page);
        await page.mouse.move(start.x + 25, start.y + 20); await page.mouse.move(start.x, start.y); await page.mouse.up(); await finish(page);
        now = await plotSnapshot(page); closeBounds(now.snapshot.document.viewport, before.snapshot.document.viewport);
        assert.deepEqual(now.snapshot.history, redoBefore.snapshot.history);
        await controls.getByRole('button', { name: 'Повторити останню зміну документа', exact: true }).click(); await finish(page);
        closeBounds((await plotSnapshot(page)).snapshot.document.viewport, expected);
      }
    }
    // Only the coordinate plane starts pan. Right/middle mouse and controls do not.
    const before = await plotSnapshot(page), rect = await page.locator('.plot-board').boundingBox();
    for (const button of ['right', 'middle']) {
      await page.mouse.move(rect.x + 30, rect.y + 30); await page.mouse.down({ button });
      await page.mouse.move(rect.x + 60, rect.y + 60); await page.mouse.up({ button });
    }
    assert.deepEqual((await plotSnapshot(page)).snapshot, before.snapshot);
    await page.getByRole('button', { name: 'Початковий вид', exact: true }).click(); await finish(page);
    assert.equal(await page.locator('.plot-board[data-panning]').count(), 0);
    const start = await beginPan(page); await page.mouse.move(start.x + 20, start.y + 20);
    assert.ok(await page.getByRole('button', { name: 'Початковий вид', exact: true }).isDisabled());
    assert.ok(await page.locator('.expression-visibility-controls input').isDisabled());
    await page.keyboard.press('Escape'); await page.mouse.up();
    assert.ok(await page.getByRole('button', { name: 'Початковий вид', exact: true }).isEnabled());
    await page.evaluate(() => window.__plot.store.replaceDocument({ ...window.__plot.store.getSnapshot().document,
      expressionSource: '', viewport: { xMin: -10, xMax: 10, yMin: 0, yMax: 1 } }));
    await page.locator('.plot-board').evaluate(host => host.addEventListener('pointerdown', e => { window.__panPointer = e.pointerId; }, { once: true }));
    const invalidBefore = (await plotSnapshot(page)).snapshot;
    const invalidStart = await beginPan(page);
    await page.evaluate(({ x, y }) => window.dispatchEvent(new PointerEvent('pointermove', {
      pointerId: window.__panPointer, pointerType: 'mouse', buttons: 1, clientX: x + 30, clientY: y + 1e20,
    })), invalidStart);
    const alert = page.locator('.plot-pan-error'); await alert.waitFor(); assert.match(await alert.textContent(), /Не вдалося зсунути графік/);
    assert.deepEqual((await plotSnapshot(page)).snapshot.document, invalidBefore.document);
    await page.keyboard.press('Escape'); await page.mouse.up();
    assert.deepEqual((await plotSnapshot(page)).snapshot.history, invalidBefore.history);
  });

  await t.test('E2.9c.1: pending/burst mouse navigation, final pointerup, delayed duplicate response fences geometry and both labels', async t => {
    const page = await open(t, origin, true);
    for (const kind of ['point', 'curve']) {
      await page.evaluate(kind => window.__plot.store.replaceDocument({ ...window.__plot.store.getSnapshot().document,
        expressionSource: kind === 'point' ? '(2,4)' : 'x', viewport: { xMin: -10, xMax: 10, yMin: -10, yMax: 10 },
        pointLabel: { text: 'Burst P', visible: true }, curveLabel: { text: 'Burst C', visible: true } }), kind);
      await finish(page);
      await page.evaluate(() => { window.__hold = true; window.__plot.store.setExpressionSource('x+1'); });
      await page.waitForFunction(() => window.__delayed.length > 0);
      await page.evaluate(() => { window.__oldPan = window.__delayed.slice(); });
      // Restore the tested source while its computations remain pending.
      await page.evaluate(kind => window.__plot.store.setExpressionSource(kind === 'point' ? '(2,4)' : 'x'), kind);
      const before = await plotSnapshot(page);
      await page.locator('.plot-board').evaluate(host => {
        host.addEventListener('pointerdown', e => { window.__panPointer = e.pointerId; }, { once: true });
      });
      const start = await beginPan(page);
      const burst = await page.evaluate(({ x, y }) => {
        const store = window.__plot.store, rev = store.getSnapshot().versions.viewportRevision;
        for (let i = 1; i <= 100; i++) window.dispatchEvent(new PointerEvent('pointermove', {
          pointerId: window.__panPointer, pointerType: 'mouse', buttons: 1, clientX: x + i / 2, clientY: y + i / 4,
        }));
        const unchanged = store.getSnapshot().versions.viewportRevision === rev;
        // Final coordinates deliberately differ from the latest move, before rAF.
        window.dispatchEvent(new PointerEvent('pointerup', { pointerId: window.__panPointer, pointerType: 'mouse', button: 0, clientX: x + 60, clientY: y + 40 }));
        return { unchanged, revision: store.getSnapshot().versions.viewportRevision - rev };
      }, start);
      assert.deepEqual(burst, { unchanged: true, revision: 1 }); await page.mouse.up();
      assert.equal(await page.locator('.plot-point-label, .plot-curve-label').count(), 0);
      assert.deepEqual((await plotSnapshot(page)).stats.points, []); assert.deepEqual((await plotSnapshot(page)).stats.curves, []);
      await page.evaluate(() => { window.__hold = false; window.__delayed.splice(0).forEach(deliver => deliver()); });
      await finish(page);
      const latest = await publication(page), now = await plotSnapshot(page);
      closeBounds(now.snapshot.document.viewport, panBounds({ ...before.snapshot.document.viewport, width: before.stats.width, height: before.stats.height }, 60, 40));
      assert.equal(now.snapshot.history.undoDepth, before.snapshot.history.undoDepth + 1);
      assert.ok(now.requests <= before.requests + 2, 'one latest pan submit, existing pending source may already be submitted');
      if (kind === 'point') { renderedPoint(now.stats, latest.geometry, [2, 4], true); await pointLabelGeometry(page, 'Burst P'); }
      else { renderedGeometry(now.stats, latest.geometry.curves[0].result.value, latest.geometry.viewport, true); await curveLabelGeometry(page, 'Burst C', latest, true); }
      await page.evaluate(() => window.__oldPan.forEach(deliver => deliver()));
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.deepEqual((await plotSnapshot(page)).stats, now.stats);
      if (kind === 'point') await pointLabelGeometry(page, 'Burst P'); else await curveLabelGeometry(page, 'Burst C', latest, true);
    }
  });

  await t.test('E2.9c.1: real capture Escape/cancel/lost/resize/unmount/replace cleanup and foreign transaction protection', async t => {
    const page = await open(t);
    await input(page, '(2,4)'); await finish(page);
    for (const reason of ['Escape', 'pointercancel', 'lost', 'resize', 'splitter', 'unmount', 'replace', 'external']) {
      t.diagnostic(`pan lifecycle: ${reason}`);
      await page.waitForFunction(plotLayoutReady, { width: 1366, height: 768, desktop: true, kind: (await page.locator('math-field').evaluate(f => f.value)).includes('x') ? 'curve' : 'point' });
      await page.locator('.plot-board').evaluate(host => host.addEventListener('pointerdown', e => { window.__panPointer = e.pointerId; }, { once: true }));
      const before = await plotSnapshot(page), start = await beginPan(page);
      await page.mouse.move(start.x + 30, start.y + 20);
      await page.waitForFunction(v => window.__plot.store.getSnapshot().document.viewport.xMin !== v.xMin, before.snapshot.document.viewport);
      assert.equal(await page.locator('.plot-board').evaluate((h) => h.hasPointerCapture(window.__panPointer)), true);
      if (reason === 'Escape') {
        await page.mouse.move(start.rect.x - 40, start.rect.y - 20);
        assert.equal(await page.locator('.plot-board').evaluate(h => h.hasPointerCapture(window.__panPointer)), true);
        await page.keyboard.press('Escape');
      }
      else if (reason === 'pointercancel') await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: window.__panPointer })));
      else if (reason === 'lost') {
        await page.locator('.plot-board').evaluate(h => h.releasePointerCapture(window.__panPointer));
        await page.mouse.move(start.x + 31, start.y + 20);
      } else if (reason === 'resize') await page.setViewportSize({ width: 1280, height: 800 });
      else if (reason === 'splitter') await page.evaluate(() => window.__plot.store.setWorkspaceLayout({ ...window.__plot.store.getSnapshot().workspace, columns: [0.35, 0.3, 0.35] }));
      else if (reason === 'unmount') await page.evaluate(() => window.__plot.unmount());
      else if (reason === 'replace') await page.evaluate(() => window.__plot.store.replaceDocument({ ...window.__plot.store.getSnapshot().document, expressionSource: 'x+1', viewport: { xMin: -4, xMax: 12, yMin: -6, yMax: 10 } }));
      else await page.evaluate(() => window.__plot.store.cancelTransaction());
      await page.waitForFunction(() => !window.__plot.store.getSnapshot().history.transactionActive);
      const after = (await plotSnapshot(page)).snapshot;
      if (reason !== 'replace') {
        assert.deepEqual(after.document, before.snapshot.document, reason); assert.deepEqual(after.history, before.snapshot.history, reason);
      }
      await page.evaluate(() => window.__plot.store.beginTransaction());
      const foreign = (await plotSnapshot(page)).snapshot;
      await page.mouse.move(start.x + 80, start.y + 50); await page.mouse.up(); await page.keyboard.press('Escape');
      assert.deepEqual((await plotSnapshot(page)).snapshot, foreign, reason);
      await page.evaluate(() => window.__plot.store.cancelTransaction());
      if (reason === 'unmount') await page.evaluate(() => window.__plot.mount());
      await finish(page);
      await page.setViewportSize({ width: 1366, height: 768 }); await finish(page);
    }
    await page.evaluate(() => window.__plot.store.beginTransaction());
    const locked = (await plotSnapshot(page)).snapshot;
    await mousePan(page, 60, 40);
    assert.deepEqual((await plotSnapshot(page)).snapshot, locked);
    await page.evaluate(() => window.__plot.store.cancelTransaction());
  });

  await t.test('E2.9c.1: both themes, desktop/narrow/resize return, point/curve screenshots and lifecycle', async t => {
    const page = await open(t);
    for (const theme of ['light', 'dark']) {
      await page.getByRole('combobox', { name: 'Тема', exact: true }).selectOption(theme);
      for (const kind of ['point', 'curve']) {
        await page.evaluate(kind => window.__plot.store.replaceDocument({ ...window.__plot.store.getSnapshot().document,
          expressionSource: kind === 'point' ? '(2,4)' : 'x', viewport: { xMin: -10, xMax: 10, yMin: -10, yMax: 10 },
          pointLabel: { text: 'Pan P', visible: true }, curveLabel: { text: 'Pan C', visible: true } }), kind);
        for (const [layout, width, height] of [['desktop', 1366, 768], ['narrow', 390, 844], ['return', 1366, 768]]) {
          await page.setViewportSize({ width, height });
          await page.waitForFunction(plotLayoutReady, { width, height, desktop: layout !== 'narrow', kind });
          await page.locator('.plot-board').scrollIntoViewIfNeeded();
          const before = await plotSnapshot(page), v = (await publication(page)).geometry.viewport;
          await mousePan(page, 20, 15); await finish(page);
          const now = await plotSnapshot(page), pub = await publication(page);
          closeBounds(now.snapshot.document.viewport, panBounds(v, 20, 15));
          assert.equal(now.snapshot.history.undoDepth, before.snapshot.history.undoDepth + 1);
          if (kind === 'point') { renderedPoint(now.stats, pub.geometry, [2, 4], true); await pointLabelGeometry(page, 'Pan P'); }
          else { renderedGeometry(now.stats, pub.geometry.curves[0].result.value, pub.geometry.viewport, true); await curveLabelGeometry(page, 'Pan C', undefined, true); }
          await page.screenshot({ path: join(artifacts, `pan-${kind}-${layout}-${theme}.png`), fullPage: true });
        }
      }
    }
    await page.evaluate(() => window.__plot.unmount());
    const stats = await page.evaluate(() => window.__plot.stats()); assert.equal(stats.active, 0); assert.equal(stats.created, stats.freed);
    assert.equal(await page.evaluate(() => window.__workerTraffic.filter(w => !w.terminated).length), 0);
  });

  await t.test('E2.9b: production Home/zoom/history зберігає source і власне MathLive undo', async t => {
    const page = await open(t, productOrigin), field = page.locator('math-field');
    const home = page.getByRole('button', { name: 'Початковий вид', exact: true });
    await field.click();
    await page.waitForFunction(() => document.querySelector('math-field').shadowRoot.activeElement?.matches('[part="keyboard-sink"]'));
    await page.keyboard.type('x'); await finish(page);
    await page.getByRole('button', { name: 'Збільшити масштаб', exact: true }).click(); await finish(page);
    await home.focus(); await home.press('Enter'); await finish(page);
    assert.equal((await publication(page)).geometry.viewport.xMin, -10);
    await field.click();
    await page.waitForFunction(() => document.querySelector('math-field').shadowRoot.activeElement?.matches('[part="keyboard-sink"]'));
    await page.keyboard.press('End'); await page.keyboard.type('+1'); await finish(page);
    const source = await field.evaluate(f => f.value);
    const history = page.locator('.expression-visibility-controls');
    await history.getByRole('button', { name: 'Скасувати останню зміну документа', exact: true }).click(); await finish(page);
    assert.equal((await publication(page)).geometry.viewport.xMax, 5); assert.equal(await field.evaluate(f => f.value), source);
    await history.getByRole('button', { name: 'Повторити останню зміну документа', exact: true }).click(); await finish(page);
    assert.equal((await publication(page)).geometry.viewport.xMax, 10); assert.equal(await field.evaluate(f => f.value), source);
    await field.click();
    await page.waitForFunction(() => document.querySelector('math-field').shadowRoot.activeElement?.matches('[part="keyboard-sink"]'));
    await page.keyboard.press('Control+z'); await finish(page);
    assert.notEqual(await field.evaluate(f => f.value), source);
    assert.equal((await publication(page)).geometry.viewport.xMax, 10);
  });

  await t.test('E2.9b: стандартні bounds замість mount snapshot; атомарна history, point/curve labels та no-op з redo без Worker', async t => {
    const page = await open(t), defaults = { xMin: -10, xMax: 10, yMin: -10, yMax: 10 };
    const home = page.getByRole('button', { name: 'Початковий вид', exact: true });
    const plus = page.getByRole('button', { name: 'Збільшити масштаб', exact: true });
    const history = page.locator('.expression-visibility-controls');
    const undo = history.getByRole('button', { name: 'Скасувати останню зміну документа', exact: true });
    const redo = history.getByRole('button', { name: 'Повторити останню зміну документа', exact: true });
    for (const kind of ['point', 'curve']) {
      await page.evaluate(() => {
        const s = window.__plot.store;
        s.replaceDocument({ ...s.getSnapshot().document, expressionSource: '', viewport: { xMin: -6, xMax: 10, yMin: -4, yMax: 12 },
          pointLabel: { text: 'Home P', visible: true }, curveLabel: { text: 'Home C', visible: true },
          pointStyle: { color: '#123456', size: 7, opacity: 0.7, marker: 'open' },
          curveStyle: { color: '#654321', width: 4, opacity: 0.7, line: 'dashed' } });
        window.__plot.unmount(); window.__plot.mount();
      });
      await input(page, kind === 'point' ? '(3,5)' : 'x+1'); await finish(page);
      const before = await plotSnapshot(page);
      async function check(bounds) {
        await finish(page);
        const now = await plotSnapshot(page), pub = await publication(page), v = pub.geometry.viewport;
        assert.deepEqual(now.snapshot.document.viewport, bounds);
        assert.deepEqual([v.xMin, v.xMax, v.yMin, v.yMax], [bounds.xMin, bounds.xMax, bounds.yMin, bounds.yMax]);
        for (const key of Object.keys(now.snapshot.versions)) assert.equal(pub[key], now.snapshot.versions[key]);
        if (kind === 'point') { renderedPoint(now.stats, pub.geometry, [3, 5]); await pointLabelGeometry(page, 'Home P'); }
        else {
          renderedGeometry(now.stats, pub.geometry.curves[0].result.value, v);
          for (const segment of pub.geometry.curves[0].result.value.segments) for (const [x, y] of segment) assert.ok(Math.abs(y - x - 1) < 1e-10);
          await curveLabelGeometry(page, 'Home C');
        }
        return now;
      }
      await home.click(); let now = await check(defaults);
      assert.deepEqual(now.snapshot.document, { ...before.snapshot.document, viewport: defaults });
      assert.deepEqual(now.snapshot.versions, { ...before.snapshot.versions, viewportRevision: before.snapshot.versions.viewportRevision + 1 });
      assert.equal(now.snapshot.history.undoDepth, before.snapshot.history.undoDepth + 1);
      await undo.click(); await check(before.snapshot.document.viewport);
      await redo.click(); await check(defaults);
      await plus.click(); await check({ xMin: -5, xMax: 5, yMin: -5, yMax: 5 });
      await undo.click(); await check(defaults);
      const noOp = await plotSnapshot(page);
      assert.equal(noOp.snapshot.history.redoDepth, 1);
      assert.equal(await page.evaluate(() => {
        const s = window.__plot.store, before = s.getSnapshot();
        for (let i = 0; i < 3; i++) document.querySelector('[aria-label="Початковий вид"]').click();
        return s.getSnapshot() === before;
      }), true);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      now = await plotSnapshot(page);
      assert.deepEqual(now.snapshot, noOp.snapshot); assert.equal(now.requests, noOp.requests); assert.deepEqual(now.stats, noOp.stats);
      await redo.click(); await check({ xMin: -5, xMax: 5, yMin: -5, yMax: 5 });
      evidence.scenarios.push({ name: `home-history-noop-${kind}`, snapshot: now.snapshot, requests: now.requests });
    }
  });

  await t.test('E2.9b: Home pending/burst і hidden — latest-only та delayed/duplicate fences обох підписів', async t => {
    const page = await open(t, origin, true);
    const home = page.getByRole('button', { name: 'Початковий вид', exact: true });
    for (const kind of ['point', 'curve']) {
      await page.evaluate(() => {
        const s = window.__plot.store;
        s.replaceDocument({ ...s.getSnapshot().document, expressionSource: '', expressionVisible: true,
          viewport: { xMin: -6, xMax: 10, yMin: -4, yMax: 12 },
          pointLabel: { text: 'Latest P', visible: true }, curveLabel: { text: 'Latest C', visible: true } });
      });
      await input(page, kind === 'point' ? '(2,4)' : 'x^2'); await finish(page);
      await page.evaluate(() => { window.__hold = true; });
      await page.getByRole('button', { name: 'Збільшити масштаб', exact: true }).click();
      await page.waitForFunction(() => window.__delayed.length > 0);
      const before = await plotSnapshot(page);
      await page.evaluate(() => {
        window.__oldHome = window.__delayed.slice();
        const home = document.querySelector('[aria-label="Початковий вид"]');
        home.click(); home.click(); home.click();
      });
      let now = await plotSnapshot(page);
      assert.deepEqual(now.snapshot.document.viewport, { xMin: -10, xMax: 10, yMin: -10, yMax: 10 });
      assert.deepEqual(now.snapshot.versions, { ...before.snapshot.versions, viewportRevision: before.snapshot.versions.viewportRevision + 1 });
      assert.equal(now.snapshot.history.undoDepth, before.snapshot.history.undoDepth + 1);
      assert.equal(await page.locator('.plot-panel').getAttribute('data-phase'), 'waiting');
      assert.equal(now.stats.curves.length + now.stats.points.length, 0);
      assert.equal(await page.locator('.plot-point-label, .plot-curve-label').count(), 0);
      await page.evaluate(() => { window.__hold = false; window.__delayed.splice(0).forEach(deliver => deliver()); });
      await finish(page); now = await plotSnapshot(page);
      const pub = await publication(page);
      assert.equal(pub.viewportRevision, now.snapshot.versions.viewportRevision);
      assert.equal(pub.geometry.viewport.xMax, 10);
      if (kind === 'point') { renderedPoint(now.stats, pub.geometry, [2, 4]); await pointLabelGeometry(page, 'Latest P'); }
      else { renderedGeometry(now.stats, pub.geometry.curves[0].result.value, pub.geometry.viewport); await curveLabelGeometry(page, 'Latest C'); }
      assert.equal(now.requests, before.requests + 1, 'one latest Home request for repeated presses');
      await page.evaluate(() => window.__oldHome.forEach(deliver => deliver()));
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.deepEqual((await plotSnapshot(page)).stats, now.stats);
      assert.deepEqual((await plotSnapshot(page)).snapshot, now.snapshot);
      if (kind === 'point') await pointLabelGeometry(page, 'Latest P'); else await curveLabelGeometry(page, 'Latest C', pub);
      await page.evaluate(() => window.__plot.store.dispatch({ type: 'set-expression-visible', visible: false }));
      await page.getByRole('button', { name: 'Зменшити масштаб', exact: true }).click(); await finish(page);
      const hidden = await plotSnapshot(page);
      await home.click(); await finish(page);
      now = await plotSnapshot(page);
      assert.deepEqual(now.snapshot.document, { ...hidden.snapshot.document, viewport: { xMin: -10, xMax: 10, yMin: -10, yMax: 10 } });
      assert.equal(await page.locator('.plot-panel').getAttribute('data-visible'), 'false');
      assert.equal(await page.locator('.plot-point-label, .plot-curve-label').count(), 0);
      assert.ok([...now.stats.points, ...now.stats.curves].every(o => o.visible === 'hidden'));
      assert.match(await page.locator('.plot-notice [role="status"]').textContent(), /Графік приховано/);
      evidence.scenarios.push({ name: `home-pending-hidden-${kind}`, snapshot: now.snapshot, requests: now.requests });
    }
  });

  await t.test('E2.9b: Home keyboard/focus, теми/narrow/resize, transaction disabled та remount/cleanup', async t => {
    const page = await open(t);
    const home = page.getByRole('button', { name: 'Початковий вид', exact: true });
    const minus = page.getByRole('button', { name: 'Зменшити масштаб', exact: true });
    for (const [kind, source] of [['point', '(2,4)'], ['curve', 'x^2']]) {
      await page.evaluate(() => {
        const s = window.__plot.store;
        s.replaceDocument({ ...s.getSnapshot().document, expressionSource: '', viewport: { xMin: -10, xMax: 10, yMin: -10, yMax: 10 },
          pointLabel: { text: 'Home P', visible: true }, curveLabel: { text: 'Home C', visible: true } });
      });
      await input(page, source); await finish(page);
      for (const [layout, width, height, desktop] of [['desktop', 1366, 768, true], ['narrow', 390, 844, false], ['return', 1366, 768, true]]) {
        const beforeResize = (await plotSnapshot(page)).snapshot;
        await page.setViewportSize({ width, height }); await page.waitForFunction(plotLayoutReady, { width, height, desktop, kind });
        assert.deepEqual((await plotSnapshot(page)).snapshot, beforeResize);
        for (const theme of ['light', 'dark']) {
          const beforeTheme = await plotSnapshot(page);
          await page.getByRole('combobox', { name: 'Тема', exact: true }).selectOption(theme);
          assert.deepEqual((await plotSnapshot(page)).snapshot, beforeTheme.snapshot);
          assert.equal((await plotSnapshot(page)).requests, beforeTheme.requests);
          await minus.focus(); await minus.press('Enter'); await finish(page);
          await page.keyboard.press('Tab'); assert.equal(await home.evaluate(el => el === document.activeElement), true);
          await home.press(theme === 'light' ? 'Space' : 'Enter'); await finish(page);
          assert.deepEqual((await plotSnapshot(page)).snapshot.document.viewport, { xMin: -10, xMax: 10, yMin: -10, yMax: 10 });
          assert.equal(await home.evaluate(el => el === document.activeElement && el.matches(':focus-visible')), true);
          if (kind === 'point') { renderedPoint((await plotSnapshot(page)).stats, (await publication(page)).geometry, [2, 4]); await pointLabelGeometry(page, 'Home P'); }
          else { const pub = await publication(page); renderedGeometry((await plotSnapshot(page)).stats, pub.geometry.curves[0].result.value, pub.geometry.viewport); await curveLabelGeometry(page, 'Home C'); }
          await page.screenshot({ path: join(artifacts, `home-${kind}-${layout}-${theme}.png`), fullPage: true });
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
          const r = await home.boundingBox(); assert.ok(r.width >= 32 && r.height >= 32);
          assert.equal(await home.evaluate(el => { const r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }), true);
          await page.keyboard.press('Shift+Tab'); assert.equal(await minus.evaluate(el => el === document.activeElement), true);
        }
      }
    }
    await minus.click(); await finish(page);
    await page.evaluate(() => window.__plot.store.beginTransaction());
    assert.equal(await home.isDisabled(), true);
    const locked = await plotSnapshot(page);
    await page.evaluate(() => document.querySelector('[aria-label="Початковий вид"]').click());
    assert.deepEqual((await plotSnapshot(page)).snapshot, locked.snapshot);
    assert.equal((await plotSnapshot(page)).requests, locked.requests);
    await page.evaluate(() => window.__plot.store.cancelTransaction());
    assert.equal(await home.isEnabled(), true);
    const before = (await plotSnapshot(page)).snapshot;
    await page.evaluate(() => window.__plot.unmount());
    await page.waitForFunction(() => window.__plot.stats().active === 0 && window.__workerTraffic.every(w => w.terminated));
    assert.equal(await home.count(), 0);
    await page.evaluate(() => window.__plot.mount()); await finish(page);
    assert.deepEqual((await plotSnapshot(page)).snapshot, before);
    await home.press('Enter'); await finish(page); await curveLabelGeometry(page, 'Home C');
    assert.deepEqual((await plotSnapshot(page)).snapshot.document.viewport, { xMin: -10, xMax: 10, yMin: -10, yMax: 10 });
    assert.equal((await plotSnapshot(page)).stats.active, 1);
    // JSXGraph creates an empty navigation container even with showNavigation:false.
    assert.equal(await page.locator('.JXG_navigation > *').count(), 0);
  });

  await t.test('E2.9b: Home прибирає zoom error і зберігає діагностику неправильної формули', async t => {
    const page = await open(t), home = page.getByRole('button', { name: 'Початковий вид', exact: true });
    await input(page, 'z+1'); await finish(page);
    assert.equal(await page.locator('.plot-panel').getAttribute('data-phase'), 'error');
    const diagnostic = await page.locator('.plot-notice [role="status"]').textContent();
    await page.evaluate(() => {
      const s = window.__plot.store;
      s.replaceDocument({ ...s.getSnapshot().document, viewport: { xMin: -10, xMax: 10, yMin: 1, yMax: 1 + Number.EPSILON } });
    });
    await finish(page);
    await page.getByRole('button', { name: 'Збільшити масштаб', exact: true }).click();
    assert.equal(await page.locator('.plot-zoom-error').count(), 1);
    const before = await plotSnapshot(page);
    await home.click(); await finish(page);
    const after = await plotSnapshot(page);
    assert.equal(await page.locator('.plot-zoom-error').count(), 0);
    assert.deepEqual(after.snapshot.document, { ...before.snapshot.document, viewport: { xMin: -10, xMax: 10, yMin: -10, yMax: 10 } });
    assert.equal(after.snapshot.history.undoDepth, before.snapshot.history.undoDepth + 1);
    assert.equal(after.snapshot.versions.viewportRevision, before.snapshot.versions.viewportRevision + 1);
    assert.equal(await page.locator('.plot-panel').getAttribute('data-phase'), 'error');
    assert.equal(await page.locator('.plot-notice [role="status"]').textContent(), diagnostic);
    const noOp = await plotSnapshot(page);
    await home.click();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.deepEqual((await plotSnapshot(page)).snapshot, noOp.snapshot);
    assert.equal((await plotSnapshot(page)).requests, noOp.requests);
    assert.equal(await page.locator('.plot-notice [role="status"]').textContent(), diagnostic);
  });

  await t.test('E2.9a: production keyboard zoom/history зберігає MathLive source та власне undo редактора', async t => {
    const page = await open(t, productOrigin), field = page.locator('math-field');
    const plus = page.getByRole('button', { name: 'Збільшити масштаб', exact: true });
    await field.click();
    await page.waitForFunction(() => document.querySelector('math-field').shadowRoot.activeElement?.matches('[part="keyboard-sink"]'));
    await page.keyboard.type('x'); await finish(page);
    await plus.focus(); await plus.press('Enter'); await finish(page);
    assert.equal((await publication(page)).geometry.viewport.xMin, -5);
    await field.click();
    await page.waitForFunction(() => document.querySelector('math-field').shadowRoot.activeElement?.matches('[part="keyboard-sink"]'));
    await page.keyboard.press('End'); await page.keyboard.type('+1'); await finish(page);
    const source = await field.evaluate(f => f.value);
    assert.match(source, /1/);
    const history = page.locator('.expression-visibility-controls');
    await history.getByRole('button', { name: 'Скасувати останню зміну документа', exact: true }).click(); await finish(page);
    assert.equal((await publication(page)).geometry.viewport.xMin, -10); assert.equal(await field.evaluate(f => f.value), source);
    await history.getByRole('button', { name: 'Повторити останню зміну документа', exact: true }).click(); await finish(page);
    assert.equal((await publication(page)).geometry.viewport.xMax, 5); assert.equal(await field.evaluate(f => f.value), source);
    await field.click();
    await page.waitForFunction(() => document.querySelector('math-field').shadowRoot.activeElement?.matches('[part="keyboard-sink"]'));
    await page.keyboard.press('Control+z'); await finish(page);
    assert.notEqual(await field.evaluate(f => f.value), source);
    assert.equal((await publication(page)).geometry.viewport.xMin, -5);
    await page.getByRole('button', { name: 'Зменшити масштаб', exact: true }).click(); await finish(page);
    assert.equal((await publication(page)).geometry.viewport.xMin, -10);
  });

  await t.test('E2.9a: справжні кнопки, bounds/центр, геометрія й обидва підписи після zoom та undo/redo', async t => {
    const page = await open(t);
    const plus = page.getByRole('button', { name: 'Збільшити масштаб', exact: true });
    const minus = page.getByRole('button', { name: 'Зменшити масштаб', exact: true });
    const history = page.locator('.expression-visibility-controls');
    const undo = history.getByRole('button', { name: 'Скасувати останню зміну документа', exact: true });
    const redo = history.getByRole('button', { name: 'Повторити останню зміну документа', exact: true });
    for (const kind of ['curve', 'point']) {
      await page.evaluate(() => {
        const s = window.__plot.store;
        s.replaceDocument({ ...s.getSnapshot().document, expressionSource: '',
          viewport: { xMin: -6, xMax: 10, yMin: -4, yMax: 12 },
          curveLabel: { text: 'Крива C', visible: true }, pointLabel: { text: 'Точка P', visible: true } });
      });
      await input(page, kind === 'curve' ? 'x+1' : '(3,5)'); await finish(page);
      const initial = await plotSnapshot(page);
      async function check(bounds, expectedPoint = [3, 5], intercept = 1) {
        await finish(page);
        const now = await plotSnapshot(page), pub = await publication(page), v = pub.geometry.viewport;
        assert.deepEqual(now.snapshot.document.viewport, bounds);
        assert.deepEqual([v.xMin, v.xMax, v.yMin, v.yMax], [bounds.xMin, bounds.xMax, bounds.yMin, bounds.yMax]);
        assert.deepEqual([(v.xMin + v.xMax) / 2, (v.yMin + v.yMax) / 2], [2, 4]);
        for (const key of Object.keys(now.snapshot.versions)) assert.equal(pub[key], now.snapshot.versions[key]);
        if (kind === 'point') {
          renderedPoint(now.stats, pub.geometry, expectedPoint); await pointLabelGeometry(page, 'Точка P');
          assert.equal(await page.locator('.plot-curve-label').count(), 0);
        } else {
          const g = pub.geometry.curves[0].result.value; renderedGeometry(now.stats, g, v);
          for (const segment of g.segments) for (const [x, y] of segment) assert.ok(Math.abs(y - x - intercept) < 1e-10);
          await curveLabelGeometry(page, 'Крива C'); assert.equal(await page.locator('.plot-point-label').count(), 0);
        }
        return now;
      }
      const zoomed = { xMin: -2, xMax: 6, yMin: 0, yMax: 8 };
      await plus.click(); let now = await check(zoomed);
      assert.deepEqual(now.snapshot.document, { ...initial.snapshot.document, viewport: zoomed });
      assert.deepEqual(now.snapshot.versions, { ...initial.snapshot.versions, viewportRevision: initial.snapshot.versions.viewportRevision + 1 });
      assert.equal(now.snapshot.history.undoDepth, initial.snapshot.history.undoDepth + 1);
      await undo.click(); await check(initial.snapshot.document.viewport);
      await redo.click(); await check(zoomed);
      await minus.click(); await check(initial.snapshot.document.viewport);
      // A later editor change must survive undo/redo of viewport history.
      await input(page, kind === 'curve' ? 'x+2' : '(4,6)'); await finish(page);
      const source = (await plotSnapshot(page)).snapshot.document.expressionSource;
      await undo.click(); await check(zoomed, [4, 6], 2);
      assert.equal((await plotSnapshot(page)).snapshot.document.expressionSource, source);
      await redo.click(); await check(initial.snapshot.document.viewport, [4, 6], 2);
      assert.equal((await plotSnapshot(page)).snapshot.document.expressionSource, source);
      evidence.scenarios.push({ name: `zoom-history-${kind}`, snapshot: (await plotSnapshot(page)).snapshot });
    }
  });

  await t.test('E2.9a: button burst читає latest viewport; delayed/duplicate Worker не повертає стару геометрію/підписи', async t => {
    const page = await open(t, origin, true);
    for (const kind of ['curve', 'point']) {
      await page.evaluate(() => {
        const s = window.__plot.store;
        s.replaceDocument({ ...s.getSnapshot().document, expressionSource: '',
          viewport: { xMin: -10, xMax: 10, yMin: -10, yMax: 10 },
          curveLabel: { text: 'Latest C', visible: true }, pointLabel: { text: 'Latest P', visible: true } });
      });
      await input(page, kind === 'curve' ? 'x' : '(0.5,0.5)'); await finish(page);
      const before = await plotSnapshot(page);
      await page.evaluate(() => { window.__hold = true; });
      await page.getByRole('button', { name: 'Збільшити масштаб', exact: true }).click();
      await page.waitForFunction(() => window.__delayed.length > 0);
      await page.evaluate(() => {
        window.__oldZoom = window.__delayed.slice();
        const plus = document.querySelector('.plot-zoom button'), minus = document.querySelectorAll('.plot-zoom button')[1];
        for (let i = 0; i < 3; i++) plus.click();
        minus.click();
      });
      let now = await plotSnapshot(page);
      assert.deepEqual(now.snapshot.document.viewport, { xMin: -1.25, xMax: 1.25, yMin: -1.25, yMax: 1.25 });
      assert.deepEqual(now.snapshot.versions, { ...before.snapshot.versions, viewportRevision: before.snapshot.versions.viewportRevision + 5 });
      assert.equal(now.snapshot.history.undoDepth, before.snapshot.history.undoDepth + 5);
      assert.equal(await page.locator('.plot-panel').getAttribute('data-phase'), 'waiting');
      assert.equal(now.stats.curves.length + now.stats.points.length, 0);
      assert.equal(await page.locator('.plot-curve-label, .plot-point-label').count(), 0);
      await page.evaluate(() => { window.__hold = false; window.__delayed.splice(0).forEach(deliver => deliver()); });
      await finish(page); now = await plotSnapshot(page);
      const pub = await publication(page);
      assert.equal(pub.viewportRevision, now.snapshot.versions.viewportRevision);
      assert.equal(pub.geometry.viewport.xMin, -1.25); assert.equal(pub.geometry.viewport.yMax, 1.25);
      if (kind === 'point') { renderedPoint(now.stats, pub.geometry, [0.5, 0.5]); await pointLabelGeometry(page, 'Latest P'); }
      else { renderedGeometry(now.stats, pub.geometry.curves[0].result.value, pub.geometry.viewport); await curveLabelGeometry(page, 'Latest C'); }
      // Re-deliver the actual old browser events after the latest frame is visible.
      await page.evaluate(() => window.__oldZoom.forEach(deliver => deliver()));
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const final = await plotSnapshot(page);
      assert.deepEqual(final.stats, now.stats); assert.deepEqual(final.snapshot, now.snapshot);
      // The traffic recorder also observes the replay. Its last event is now
      // stale; placement must still match the captured, verified latest frame.
      if (kind === 'point') await pointLabelGeometry(page, 'Latest P'); else await curveLabelGeometry(page, 'Latest C', pub);
      evidence.scenarios.push({ name: `zoom-burst-stale-${kind}`, snapshot: final.snapshot, requests: final.requests });
    }
  });

  await t.test('E2.9a: keyboard/focus, дві теми, narrow/resize/remount і numeric-transaction disabled', async t => {
    const page = await open(t);
    await page.evaluate(() => {
      const s = window.__plot.store, d = s.getSnapshot().document;
      s.replaceDocument({ ...d, pointLabel: { text: 'P', visible: true }, curveLabel: { text: 'C', visible: true } });
    });
    const plus = page.getByRole('button', { name: 'Збільшити масштаб', exact: true });
    const minus = page.getByRole('button', { name: 'Зменшити масштаб', exact: true });
    for (const [kind, source] of [['point', '(2,4)'], ['curve', 'x^2']]) {
      await input(page, source); await finish(page);
      for (const [layout, width, height, desktop] of [['desktop', 1366, 768, true], ['narrow', 390, 844, false], ['return', 1366, 768, true]]) {
        const beforeResize = (await plotSnapshot(page)).snapshot;
        await page.setViewportSize({ width, height }); await page.waitForFunction(plotLayoutReady, { width, height, desktop, kind });
        assert.deepEqual((await plotSnapshot(page)).snapshot, beforeResize);
        for (const theme of ['light', 'dark']) {
          const beforeTheme = await plotSnapshot(page);
          await page.getByRole('combobox', { name: 'Тема', exact: true }).selectOption(theme);
          assert.deepEqual((await plotSnapshot(page)).snapshot, beforeTheme.snapshot);
          assert.equal((await plotSnapshot(page)).requests, beforeTheme.requests);
          await plus.focus(); await plus.press('Enter'); await finish(page);
          assert.deepEqual((await plotSnapshot(page)).snapshot.document.viewport, { xMin: -5, xMax: 5, yMin: -5, yMax: 5 });
          assert.equal(await plus.evaluate(el => el === document.activeElement && el.matches(':focus-visible')), true);
          if (kind === 'point') {
            renderedPoint((await plotSnapshot(page)).stats, (await publication(page)).geometry, [2, 4]); await pointLabelGeometry(page, 'P');
          } else await curveLabelGeometry(page, 'C');
          await page.screenshot({ path: join(artifacts, `zoom-${kind}-${layout}-${theme}.png`), fullPage: true });
          await page.keyboard.press('Tab'); assert.equal(await minus.evaluate(el => el === document.activeElement), true);
          await page.keyboard.press('Space'); await finish(page);
          assert.deepEqual((await plotSnapshot(page)).snapshot.document.viewport, { xMin: -10, xMax: 10, yMin: -10, yMax: 10 });
          assert.equal(await minus.evaluate(el => el === document.activeElement && el.matches(':focus-visible')), true);
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
          for (const button of [plus, minus]) {
            const r = await button.boundingBox(); assert.ok(r.width >= 32 && r.height >= 32);
            assert.equal(await button.evaluate(el => { const r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }), true);
          }
        }
      }
    }
    await page.evaluate(() => window.__plot.store.beginTransaction());
    assert.equal(await plus.isDisabled(), true); assert.equal(await minus.isDisabled(), true);
    const locked = await plotSnapshot(page);
    await page.evaluate(() => document.querySelectorAll('.plot-zoom button').forEach(button => button.click()));
    assert.deepEqual((await plotSnapshot(page)).snapshot, locked.snapshot);
    await page.evaluate(() => window.__plot.store.cancelTransaction());
    assert.equal(await plus.isEnabled(), true); assert.equal(await minus.isEnabled(), true);
    const before = (await plotSnapshot(page)).snapshot;
    await page.evaluate(() => window.__plot.unmount());
    await page.waitForFunction(() => window.__plot.stats().active === 0 && window.__workerTraffic.every(w => w.terminated));
    assert.equal(await page.locator('.plot-zoom button').count(), 0);
    await page.evaluate(() => window.__plot.mount()); await finish(page);
    assert.deepEqual((await plotSnapshot(page)).snapshot, before);
    await plus.press('Enter'); await finish(page); await curveLabelGeometry(page, 'C');
    assert.deepEqual((await plotSnapshot(page)).snapshot.document.viewport, { xMin: -5, xMax: 5, yMin: -5, yMax: 5 });
  });

  await t.test('E2.9a: недопустимий zoom має UI-пояснення, без partial document/history/revisions/traffic', async t => {
    const page = await open(t);
    // Empty source isolates viewport validation from extreme-coordinate rendering.
    await page.evaluate(() => {
      const s = window.__plot.store;
      s.replaceDocument({ ...s.getSnapshot().document, viewport: { xMin: -10, xMax: 10, yMin: 1, yMax: 1 + Number.EPSILON } });
    });
    const before = await plotSnapshot(page), plus = page.getByRole('button', { name: 'Збільшити масштаб', exact: true });
    await plus.focus(); await plus.press('Enter');
    const alert = page.locator('.plot-zoom-error'); assert.match(await alert.textContent(), /Не вдалося змінити масштаб.*точність чисел/);
    assert.equal(await alert.getAttribute('role'), 'alert');
    assert.deepEqual((await plotSnapshot(page)).snapshot, before.snapshot);
    assert.equal((await plotSnapshot(page)).requests, before.requests);
    assert.equal(await plus.evaluate(el => el === document.activeElement), true);
    await page.getByRole('button', { name: 'Зменшити масштаб', exact: true }).click();
    assert.equal(await alert.count(), 0);
    const after = (await plotSnapshot(page)).snapshot;
    assert.equal(after.history.undoDepth, before.snapshot.history.undoDepth + 1);
    assert.equal(after.versions.viewportRevision, before.snapshot.versions.viewportRevision + 1);
  });

  await t.test('E2.8f: literal curve label, keyboard/history/MathLive та незмінні SVG/publication/Worker traffic', async t => {
    const page = await open(t); await input(page, 'x'); await finish(page);
    const field = page.locator('math-field'); await field.focus(); await field.press('End'); await page.keyboard.type('+1'); await finish(page);
    const source = await field.evaluate(f => f.value);
    await page.getByText('Вигляд кривої', { exact: true }).press('Enter');
    const controls = page.locator('.curve-style-controls'), text = controls.getByRole('textbox', { name: 'Текст підпису кривої' });
    const toggle = controls.getByRole('checkbox', { name: 'Показувати підпис кривої' });
    const undo = controls.getByRole('button', { name: 'Скасувати останню зміну документа', exact: true });
    const redo = controls.getByRole('button', { name: 'Повторити останню зміну документа', exact: true });
    const before = await plotSnapshot(page), accepted = await publication(page);
    const traffic = await page.evaluate(() => window.__workerTraffic.map(w => w.requests));
    const history = await field.evaluate(f => ({ source: f.value, undo: f.canUndo(), redo: f.canRedo() }));
    await page.evaluate(() => { window.__labelCurves = [...document.querySelectorAll('.plot-board svg path')]; });
    const literal = '  Крива 🧠 e\u0301 <img src=x onerror="throw 1"> & $x$ \\sqrt{x}  ';
    await text.fill(literal); await curveLabelGeometry(page, literal);
    await text.focus(); await page.keyboard.press('End'); await page.keyboard.type('!'); await curveLabelGeometry(page, literal + '!');
    assert.equal(await text.evaluate(el => el.matches(':focus-visible') && parseFloat(getComputedStyle(el).outlineWidth) >= 2), true);
    await page.keyboard.press('Tab'); assert.equal(await toggle.evaluate(el => el === document.activeElement), true);
    await page.keyboard.press('Space'); assert.equal(await page.locator('.plot-curve-label').count(), 0);
    await undo.press('Enter'); await curveLabelGeometry(page, literal + '!');
    await undo.press('Enter'); await curveLabelGeometry(page, literal);
    await redo.press('Enter'); await curveLabelGeometry(page, literal + '!');
    await redo.press('Enter'); assert.equal(await page.locator('.plot-curve-label').count(), 0);
    await toggle.check(); await text.fill(''); assert.equal(await page.locator('.plot-curve-label').count(), 0);
    await text.fill('x'.repeat(120)); await text.press('End'); await page.keyboard.type('y');
    assert.equal(await text.inputValue(), 'x'.repeat(120)); await curveLabelGeometry(page, 'x'.repeat(120));
    const now = await plotSnapshot(page);
    assert.deepEqual(now.snapshot.document, { ...before.snapshot.document, curveLabel: { text: 'x'.repeat(120), visible: true } });
    assert.deepEqual(now.snapshot.versions, before.snapshot.versions); assert.deepEqual(now.stats, before.stats);
    assert.deepEqual(await publication(page), accepted); assert.deepEqual(await page.evaluate(() => window.__workerTraffic.map(w => w.requests)), traffic);
    assert.equal(await page.evaluate(() => window.__labelCurves.every((el, i) => el === document.querySelectorAll('.plot-board svg path')[i])), true);
    assert.deepEqual(await field.evaluate(f => ({ source: f.value, undo: f.canUndo(), redo: f.canRedo() })), history);
    await page.evaluate(() => window.__plot.store.beginTransaction()); assert.equal(await text.isDisabled(), true); assert.equal(await toggle.isDisabled(), true);
    await page.evaluate(() => window.__plot.store.cancelTransaction()); assert.equal(await text.isEnabled(), true);
    await field.focus(); await field.press('Control+Z'); await finish(page); assert.equal(await field.evaluate(f => f.value), 'x+');
    await field.press('Control+Y'); await finish(page); assert.equal(await field.evaluate(f => f.value), source);
    await curveLabelGeometry(page, 'x'.repeat(120));
    evidence.scenarios.push({ name: 'curve-label-literal-history', snapshot: now.snapshot, traffic });
  });

  await t.test('E2.8f: independent line/x²/1/x placement, partial/gaps та відсутня видима геометрія', async t => {
    const page = await open(t); await input(page, 'x'); await finish(page);
    await page.getByText('Вигляд кривої', { exact: true }).press('Enter');
    await page.getByRole('textbox', { name: 'Текст підпису кривої' }).fill('Прийнята крива');
    for (const source of ['x', 'x^2', '1/x', '\\sqrt{x}', '1000x']) {
      await input(page, source); await finish(page); const pub = await publication(page), g = pub.geometry.curves[0].result.value;
      const placement = await curveLabelGeometry(page, 'Прийнята крива');
      if (source === '1/x') {
        assert.ok(g.segments.length >= 2);
        assert.ok(g.segments.every(s => s.every(p => p[0] < 0) || s.every(p => p[0] > 0)));
        assert.ok(placement.anchor[0] < pub.geometry.viewport.width / 2, 'first accepted branch, never across pole');
      }
      if (source === '\\sqrt{x}') {
        assert.equal(await page.locator('.plot-panel').getAttribute('data-phase'), 'partial');
        assert.match(await page.locator('.plot-notice [role="status"]').textContent(), /частково/);
      }
      evidence.scenarios.push({ name: `curve-label-placement-${source}`, placement });
    }
    for (const source of ['1000', '1/0', '(2,4)', 'x+', '']) {
      await input(page, source); if (source) await finish(page); else await page.locator('.plot-panel[data-phase="empty"]').waitFor();
      assert.equal(await page.locator('.plot-curve-label').count(), 0);
    }
    // Point and curve annotations keep separate texts/visibility across transitions.
    await page.getByText('Вигляд точки', { exact: true }).press('Enter');
    await page.getByRole('textbox', { name: 'Текст підпису точки' }).fill('Точка');
    await input(page, '(2,4)'); await finish(page); await pointLabelGeometry(page, 'Точка');
    await input(page, 'x^2'); await finish(page); await curveLabelGeometry(page, 'Прийнята крива');
    assert.equal(await page.locator('.plot-point-label').count(), 0);
  });

  await t.test('E2.8f: pending/source/viewport/epoch stale fences, hidden та error label edits', async t => {
    const page = await open(t, origin, true); await input(page, 'x'); await finish(page);
    await page.getByText('Вигляд кривої', { exact: true }).press('Enter');
    const controls = page.locator('.curve-style-controls'), text = controls.getByRole('textbox', { name: 'Текст підпису кривої' });
    const visible = page.getByRole('checkbox', { name: 'Показувати графік', exact: true });
    await text.fill('A'); await curveLabelGeometry(page, 'A');
    await page.evaluate(() => { window.__hold = true; }); await input(page, 'x+1');
    await page.waitForFunction(() => window.__delayed.length > 0);
    assert.equal(await page.locator('.plot-curve-label').count(), 0);
    await input(page, 'x^2'); await text.fill('Latest'); const pending = await plotSnapshot(page);
    await controls.getByRole('button', { name: 'Скасувати останню зміну документа', exact: true }).click();
    await controls.getByRole('button', { name: 'Повторити останню зміну документа', exact: true }).click();
    await visible.uncheck(); assert.equal((await plotSnapshot(page)).requests, pending.requests);
    assert.equal(await page.locator('.plot-curve-label').count(), 0);
    await page.evaluate(() => { window.__hold = false; window.__delayed.splice(0).forEach(deliver => deliver()); });
    await finish(page); assert.equal(await page.locator('.plot-curve-label').count(), 0);
    await visible.check(); await curveLabelGeometry(page, 'Latest');
    await visible.uncheck(); await input(page, '1/x'); await finish(page); await text.fill('Hidden latest');
    await visible.check(); await curveLabelGeometry(page, 'Hidden latest');
    await page.evaluate(() => { window.__hold = true; }); await input(page, 'x+2');
    await page.waitForFunction(() => window.__delayed.length > 0);
    await page.evaluate(() => window.__plot.store.dispatch({ type: 'set-viewport', viewport: { xMin: -4, xMax: 4, yMin: -3, yMax: 3 } }));
    await text.fill('Viewport'); assert.equal(await page.locator('.plot-curve-label').count(), 0);
    await page.evaluate(() => window.__plot.store.replaceDocument({ ...window.__plot.store.getSnapshot().document,
      expressionSource: 'x^2', curveLabel: { text: 'New epoch', visible: true } }));
    assert.equal(await page.locator('.plot-curve-label').count(), 0);
    await page.evaluate(() => { window.__hold = false; window.__delayed.splice(0).forEach(deliver => deliver()); });
    await finish(page); await curveLabelGeometry(page, 'New epoch');
    assert.equal((await publication(page)).documentEpoch, 1);
    await input(page, 'x+'); await finish(page); await text.fill('Error');
    await controls.getByRole('button', { name: 'Скасувати останню зміну документа', exact: true }).click();
    await controls.getByRole('button', { name: 'Повторити останню зміну документа', exact: true }).click();
    assert.equal(await page.locator('.plot-curve-label').count(), 0); assert.equal(await page.locator('.plot-panel').getAttribute('data-phase'), 'error');
    await input(page, 'x'); await finish(page); await curveLabelGeometry(page, 'Error');
  });

  await t.test('E2.8f: дві теми, narrow/resize/remount/cleanup та screenshots', async t => {
    const page = await open(t); await input(page, 'x^2'); await finish(page);
    await page.getByText('Вигляд кривої', { exact: true }).press('Enter');
    const text = page.getByRole('textbox', { name: 'Текст підпису кривої' }), literal = 'Крива 🧠 <b>y=x²</b>';
    await text.fill(literal);
    for (const [layout, width, height, desktop] of [['desktop', 1366, 768, true], ['narrow', 390, 844, false], ['return', 1366, 768, true]]) {
      await page.setViewportSize({ width, height }); await page.waitForFunction(plotLayoutReady, { width, height, desktop, kind: 'curve' });
      for (const theme of ['light', 'dark']) {
        const before = await plotSnapshot(page), traffic = await page.evaluate(() => window.__workerTraffic.map(w => w.requests));
        await page.getByRole('combobox', { name: 'Тема', exact: true }).selectOption(theme); await curveLabelGeometry(page, literal);
        assert.deepEqual((await plotSnapshot(page)).snapshot, before.snapshot);
        assert.deepEqual(await page.evaluate(() => window.__workerTraffic.map(w => w.requests)), traffic);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        await text.focus(); await text.press('End'); await page.waitForFunction(plotLayoutReady, { width, height, desktop, kind: 'curve' });
        await curveLabelGeometry(page, literal);
        if (layout !== 'return') {
          await page.screenshot({ path: join(artifacts, `curve-label-${layout}-${theme}.png`), fullPage: true });
          await page.waitForFunction(plotLayoutReady, { width, height, desktop, kind: 'curve' }); await curveLabelGeometry(page, literal);
          await page.locator('.plot-surface').screenshot({ path: join(artifacts, `curve-label-plot-${layout}-${theme}.png`) });
          evidence.scenarios.push({ name: `curve-label-${layout}-${theme}`, placement: await curveLabelGeometry(page, literal) });
        }
      }
      await text.fill('🧠'.repeat(60)); await curveLabelGeometry(page, '🧠'.repeat(60)); await text.fill(literal);
    }
    const before = await plotSnapshot(page);
    await page.evaluate(() => window.__plot.unmount());
    await page.waitForFunction(() => window.__plot.stats().active === 0 && window.__workerTraffic.every(w => w.terminated));
    assert.equal(await page.locator('.plot-curve-label, .plot-board svg').count(), 0);
    await page.evaluate(() => window.__plot.mount()); await page.locator('math-field').waitFor();
    await page.waitForFunction(plotLayoutReady, { width: 1366, height: 768, desktop: true, kind: 'curve' }); await curveLabelGeometry(page, literal);
    assert.deepEqual((await plotSnapshot(page)).snapshot.document, before.snapshot.document); assert.equal((await plotSnapshot(page)).stats.active, 1);
  });

  await t.test('E2.8e: literal Unicode/HTML/math text, keyboard/focus, history без зміни SVG/styles/Worker traffic', async t => {
    const page = await open(t); await input(page, '(2,4)'); await finish(page);
    await page.getByText('Вигляд точки', { exact: true }).press('Enter');
    const controls = page.locator('.point-style-controls'), text = controls.getByRole('textbox', { name: 'Текст підпису точки' });
    const toggle = controls.getByRole('checkbox', { name: 'Показувати підпис точки' });
    const undo = controls.getByRole('button', { name: 'Скасувати останню зміну документа', exact: true });
    const redo = controls.getByRole('button', { name: 'Повторити останню зміну документа', exact: true });
    const before = await plotSnapshot(page), accepted = await publication(page);
    const traffic = await page.evaluate(() => window.__workerTraffic.map(w => w.requests));
    const fieldHistory = await page.locator('math-field').evaluate(f => ({ source: f.value, undo: f.canUndo(), redo: f.canRedo() }));
    await page.evaluate(() => { window.__labelMarker = document.querySelector('.numeric-plot-point'); });
    const literal = '  Точка 🧠 e\u0301 <img src=x onerror="throw 1"> & $x$ \\sqrt{x}  ';
    await text.fill(literal); await pointLabelGeometry(page, literal);
    await text.focus(); await page.keyboard.press('End'); await page.keyboard.type('!');
    await pointLabelGeometry(page, literal + '!');
    assert.equal(await text.evaluate(el => el.matches(':focus-visible') && parseFloat(getComputedStyle(el).outlineWidth) >= 2), true);
    await page.keyboard.press('Tab'); assert.equal(await toggle.evaluate(el => el === document.activeElement), true);
    await page.keyboard.press('Space'); assert.equal(await page.locator('.plot-point-label').count(), 0);
    await undo.press('Enter'); await pointLabelGeometry(page, literal + '!');
    await undo.press('Enter'); await pointLabelGeometry(page, literal);
    await redo.press('Enter'); await pointLabelGeometry(page, literal + '!');
    await redo.press('Enter'); assert.equal(await page.locator('.plot-point-label').count(), 0);
    await toggle.check(); await text.fill(''); assert.equal(await page.locator('.plot-point-label').count(), 0);
    await text.fill('x'.repeat(120)); await text.press('End'); await page.keyboard.type('y');
    assert.equal(await text.inputValue(), 'x'.repeat(120)); await pointLabelGeometry(page, 'x'.repeat(120));
    const now = await plotSnapshot(page);
    assert.deepEqual(now.snapshot.document, { ...before.snapshot.document, pointLabel: { text: 'x'.repeat(120), visible: true } });
    assert.deepEqual(now.snapshot.versions, before.snapshot.versions);
    assert.deepEqual(now.stats, before.stats); assert.deepEqual(await publication(page), accepted);
    assert.deepEqual(await page.evaluate(() => window.__workerTraffic.map(w => w.requests)), traffic);
    assert.equal(await page.evaluate(() => window.__labelMarker === document.querySelector('.numeric-plot-point')), true);
    assert.deepEqual(await page.locator('math-field').evaluate(f => ({ source: f.value, undo: f.canUndo(), redo: f.canRedo() })), fieldHistory);
    await page.evaluate(() => window.__plot.store.beginTransaction());
    assert.equal(await text.isDisabled(), true); assert.equal(await toggle.isDisabled(), true);
    await page.evaluate(() => window.__plot.store.cancelTransaction()); assert.equal(await text.isEnabled(), true);
    evidence.scenarios.push({ name: 'point-label-literal-history', snapshot: now.snapshot, traffic });
  });

  await t.test('E2.8e: pending/stale, hidden/source/error/curve/epoch transitions ніколи не повертають старий підпис', async t => {
    const page = await open(t, origin, true); await input(page, '(2,4)'); await finish(page);
    await page.getByText('Вигляд точки', { exact: true }).press('Enter');
    const controls = page.locator('.point-style-controls'), text = controls.getByRole('textbox', { name: 'Текст підпису точки' });
    const toggle = page.getByRole('checkbox', { name: 'Показувати графік', exact: true });
    await text.fill('A'); await pointLabelGeometry(page, 'A');
    await page.evaluate(() => { window.__hold = true; }); await input(page, '(3,5)');
    await page.waitForFunction(() => window.__delayed.length > 0);
    assert.equal(await page.locator('.plot-point-label').count(), 0);
    await input(page, '(4,6)'); await text.fill('Latest');
    const pending = await plotSnapshot(page);
    await controls.getByRole('button', { name: 'Скасувати останню зміну документа', exact: true }).click();
    await controls.getByRole('button', { name: 'Повторити останню зміну документа', exact: true }).click();
    await toggle.uncheck();
    assert.equal(await page.locator('.plot-point-label').count(), 0);
    assert.equal((await plotSnapshot(page)).requests, pending.requests);
    await page.evaluate(() => { window.__hold = false; window.__delayed.splice(0).forEach(deliver => deliver()); });
    await finish(page); assert.equal(await page.locator('.plot-point-label').count(), 0);
    assert.deepEqual((await plotSnapshot(page)).stats.points[0].coordinates, [4, 6]);
    const accepted = await plotSnapshot(page); await toggle.check(); await pointLabelGeometry(page, 'Latest');
    assert.equal((await plotSnapshot(page)).requests, accepted.requests);
    await page.evaluate(() => window.__delayed.splice(0).forEach(deliver => deliver()));
    await pointLabelGeometry(page, 'Latest');
    for (const source of ['(2,)', 'x^2', '', '(200,400)']) {
      await input(page, source);
      if (source) await finish(page); else await page.locator('.plot-panel[data-phase="empty"]').waitFor();
      await text.fill('Stored'); assert.equal(await page.locator('.plot-point-label').count(), 0);
    }
    await input(page, '(-1,0)'); await finish(page); await pointLabelGeometry(page, 'Stored');
    await toggle.uncheck(); await input(page, '(1,2)'); await finish(page); await text.fill('Hidden latest');
    assert.equal(await page.locator('.plot-point-label').count(), 0);
    await toggle.check(); await pointLabelGeometry(page, 'Hidden latest');
    assert.deepEqual((await plotSnapshot(page)).stats.points[0].coordinates, [1, 2]);
    await page.evaluate(() => window.__plot.store.replaceDocument({ ...window.__plot.store.getSnapshot().document,
      expressionSource: '(0,0)', pointLabel: { text: 'New epoch', visible: true } }));
    await finish(page); await pointLabelGeometry(page, 'New epoch');
    assert.deepEqual((await plotSnapshot(page)).stats.points[0].coordinates, [0, 0]);
  });

  await t.test('E2.8e: реальне положення, дві теми/narrow/resize, edge points, remount та cleanup', async t => {
    const page = await open(t); await input(page, '(2,4)'); await finish(page);
    await page.getByText('Вигляд точки', { exact: true }).press('Enter');
    const text = page.getByRole('textbox', { name: 'Текст підпису точки' }), literal = 'Точка 🧠 <b>A</b>';
    await text.fill(literal);
    for (const [layout, width, height, desktop] of [['desktop', 1366, 768, true], ['narrow', 390, 844, false], ['return', 1366, 768, true]]) {
      await page.setViewportSize({ width, height }); await page.waitForFunction(plotLayoutReady, { width, height, desktop });
      for (const theme of ['light', 'dark']) {
        const before = await plotSnapshot(page), traffic = await page.evaluate(() => window.__workerTraffic.map(w => w.requests));
        await page.getByRole('combobox', { name: 'Тема', exact: true }).selectOption(theme);
        await pointLabelGeometry(page, literal);
        assert.deepEqual((await plotSnapshot(page)).snapshot, before.snapshot);
        assert.deepEqual(await page.evaluate(() => window.__workerTraffic.map(w => w.requests)), traffic);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        await text.focus(); await page.keyboard.press('End');
        // Focus can scroll the narrow document and trigger another extent update.
        await page.waitForFunction(plotLayoutReady, { width, height, desktop });
        await pointLabelGeometry(page, literal);
        if (layout !== 'return') {
          await page.screenshot({ path: join(artifacts, `point-label-${layout}-${theme}.png`), fullPage: true });
          await page.waitForFunction(plotLayoutReady, { width, height, desktop });
          await pointLabelGeometry(page, literal);
          await page.locator('.plot-surface').screenshot({ path: join(artifacts, `point-label-plot-${layout}-${theme}.png`) });
          evidence.scenarios.push({ name: `point-label-${layout}-${theme}`, placement: await pointLabelGeometry(page, literal) });
        }
      }
      await text.fill('🧠'.repeat(60)); await pointLabelGeometry(page, '🧠'.repeat(60)); await text.fill(literal);
    }
    for (const source of ['(-10,10)', '(10,-10)', '(0,0)']) {
      await input(page, source); await finish(page); await pointLabelGeometry(page, literal);
    }
    const before = await plotSnapshot(page);
    await page.evaluate(() => window.__plot.unmount());
    await page.waitForFunction(() => window.__plot.stats().active === 0 && window.__workerTraffic.every(w => w.terminated));
    assert.equal(await page.locator('.plot-point-label, .plot-board svg').count(), 0);
    await page.evaluate(() => window.__plot.mount()); await page.locator('math-field').waitFor();
    await page.waitForFunction(plotLayoutReady, { width: 1366, height: 768, desktop: true });
    await pointLabelGeometry(page, literal);
    assert.deepEqual((await plotSnapshot(page)).snapshot.document, before.snapshot.document);
    assert.equal((await plotSnapshot(page)).stats.active, 1);
  });

  await t.test('E2.8c: keyboard/SVG, marker identity, theme/custom, transparent centre, resize/narrow і cleanup', async t => {
    const page = await open(t); await input(page, '(2,4)'); await finish(page);
    await page.getByText('Вигляд точки', { exact: true }).focus(); await page.keyboard.press('Enter');
    const controls = page.locator('.point-style-controls');
    for (const [name, width, height, desktop] of [['desktop', 1366, 768, true], ['narrow', 390, 844, false], ['desktop-return', 1366, 768, true]]) {
      await page.setViewportSize({ width, height });
      await page.waitForFunction(plotLayoutReady, { width, height, desktop });
      const baseline = await plotSnapshot(page), pub = await publication(page);
      const original = baseline.stats.points[0];
      await page.evaluate(() => { window.__marker = [...document.querySelectorAll('.plot-board svg ellipse')].find(e => getComputedStyle(e).visibility === 'visible'); });
      async function stable() {
        const now = await plotSnapshot(page);
        assert.equal(now.requests, baseline.requests); assert.deepEqual(now.snapshot.versions, baseline.snapshot.versions);
        assert.equal(now.snapshot.document.expressionSource, baseline.snapshot.document.expressionSource);
        assert.deepEqual(now.snapshot.document.curveStyle, baseline.snapshot.document.curveStyle);
        assert.equal(now.stats.created, baseline.stats.created); assert.deepEqual(await publication(page), pub);
        const p = now.stats.points[0];
        assert.equal(p.id, original.id); assert.deepEqual(p.coordinates, original.coordinates);
        assert.deepEqual(p.screen, original.screen); assert.equal(p.cx, original.cx); assert.equal(p.cy, original.cy);
        assert.equal(await page.evaluate(() => window.__marker?.isConnected), true);
        renderedPoint(now.stats, pub.geometry, [2, 4]);
        return now;
      }
      const mode = controls.getByRole('combobox', { name: 'Колір точки' });
      await mode.focus(); await page.keyboard.press('End'); await page.keyboard.press('Enter');
      await controls.getByLabel('Власний колір точки').fill('#336699');
      const size = controls.getByRole('spinbutton', { name: 'Розмір точки (px)' });
      await size.focus(); await page.keyboard.press('Control+A'); await page.keyboard.type('8');
      assert.equal(await size.evaluate(e => getComputedStyle(e).outlineStyle), 'solid');
      assert.ok(await size.evaluate(e => parseFloat(getComputedStyle(e).outlineWidth)) >= 2);
      const opacity = controls.getByRole('slider', { name: 'Непрозорість точки' });
      await opacity.focus(); await page.keyboard.press('Home');
      await page.waitForFunction(() => window.__plot.stats().points[0]?.opacity === 0);
      let now = await stable(); assert.equal(now.snapshot.document.pointStyle.opacity, 0);
      assert.equal(now.stats.points[0].fillOpacity, 0);
      await page.keyboard.press('End'); await page.keyboard.press('ArrowLeft');
      const marker = controls.getByRole('combobox', { name: 'Маркер точки' });
      for (const [key, expected] of [['End', 'open'], ['Home', 'filled']]) {
        await marker.focus(); await page.keyboard.press(key); await page.keyboard.press('Enter');
        await settledPointStyle(page, 'rgb(51, 102, 153)');
        now = await stable(); assert.equal(now.snapshot.document.pointStyle.marker, expected);
        pointStyle(now.stats, now.snapshot.document.pointStyle, 'rgb(51, 102, 153)');
      }
      await size.fill('21'); await controls.getByRole('alert').waitFor();
      assert.equal((await stable()).snapshot.document.pointStyle.size, 8);
      await size.fill('7.5'); await settledPointStyle(page, 'rgb(51, 102, 153)');
      assert.equal(await controls.getByRole('alert').count(), 0);
      await marker.selectOption('open'); await settledPointStyle(page, 'rgb(51, 102, 153)');
      for (const theme of ['light', 'dark']) {
        await page.getByRole('combobox', { name: 'Тема' }).selectOption(theme);
        now = await stable(); pointStyle(now.stats, now.snapshot.document.pointStyle, 'rgb(51, 102, 153)');
        assert.equal(now.stats.points[0].fillOpacity, 0);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        await controls.scrollIntoViewIfNeeded();
        await page.screenshot({ path: join(artifacts, `point-style-${name}-${theme}.png`), fullPage: true });
        evidence.scenarios.push({ name: `point-style-${name}-${theme}`, style: now.snapshot.document.pointStyle, marker: now.stats.points[0], requests: now.requests });
      }
      await mode.focus(); await page.keyboard.press('Home'); await page.keyboard.press('Enter');
      for (const theme of ['light', 'dark']) {
        await page.getByRole('combobox', { name: 'Тема' }).selectOption(theme);
        const color = await themeColor(page); await settledPointStyle(page, color);
        now = await stable(); pointStyle(now.stats, now.snapshot.document.pointStyle, color);
      }
    }
    await page.evaluate(() => window.__plot.unmount());
    await page.waitForFunction(() => window.__plot.stats().active === 0 && window.__workerTraffic.every(w => w.terminated));
    assert.equal(await page.locator('.plot-board svg').count(), 0);
    await page.evaluate(() => window.__plot.mount()); await page.locator('.plot-panel[data-phase="ready"]').waitFor();
    const now = await plotSnapshot(page); assert.equal(now.stats.active, 1);
    renderedPoint(now.stats, (await publication(page)).geometry, [2, 4]);
    pointStyle(now.stats, now.snapshot.document.pointStyle, await themeColor(page));
  });

  await t.test('E2.8c: document/MathLive undo, незалежність стилів і pending/stale transitions', async t => {
    const page = await open(t, origin, true); await input(page, 'x^2'); await finish(page);
    const field = page.locator('math-field');
    await field.focus(); await page.keyboard.press('Control+A');
    await field.evaluate(element => {
      const clipboardData = new DataTransfer(); clipboardData.setData('text/plain', '(2,4)');
      element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
    });
    await finish(page);
    const source = await field.evaluate(f => f.value);
    const undoState = await field.evaluate(f => ({ undo: f.canUndo(), redo: f.canRedo() })); assert.equal(undoState.undo, true);
    await page.getByText('Вигляд точки', { exact: true }).click();
    const controls = page.locator('.point-style-controls'), before = await plotSnapshot(page);
    await controls.getByRole('spinbutton', { name: 'Розмір точки (px)' }).fill('9');
    await controls.getByRole('combobox', { name: 'Маркер точки' }).selectOption('open');
    await controls.getByRole('button', { name: 'Скасувати останню зміну документа', exact: true }).click();
    assert.equal((await plotSnapshot(page)).snapshot.document.pointStyle.marker, 'filled');
    await controls.getByRole('button', { name: 'Повторити останню зміну документа', exact: true }).click();
    let now = await plotSnapshot(page); const chosen = now.snapshot.document.pointStyle;
    assert.equal(chosen.marker, 'open'); assert.equal(chosen.size, 9);
    assert.equal(now.requests, before.requests); assert.deepEqual(now.snapshot.versions, before.snapshot.versions);
    assert.equal(now.stats.points[0].id, before.stats.points[0].id);
    assert.deepEqual(await field.evaluate(f => ({ undo: f.canUndo(), redo: f.canRedo() })), undoState);
    assert.equal(await field.evaluate(f => f.value), source);
    await field.focus(); await page.keyboard.press('Control+Z'); await finish(page);
    assert.equal(await field.evaluate(f => f.value), 'x^2');
    await page.keyboard.press('Control+Y'); await finish(page); assert.equal(await field.evaluate(f => f.value), source);
    await page.evaluate(() => window.__plot.store.dispatch({ type: 'set-curve-style', style: { color: '#884422', width: 6, opacity: 0.5, line: 'dashed' } }));
    for (const next of ['x^2', '(2,4)', '(2,)', '(3,5)', '1/x', '(2,4)']) {
      await input(page, next); await finish(page); now = await plotSnapshot(page);
      assert.deepEqual(now.snapshot.document.pointStyle, chosen); assert.equal(now.snapshot.document.curveStyle.width, 6);
      if (next.includes(',') && next !== '(2,)') {
        renderedPoint(now.stats, (await publication(page)).geometry, next === '(3,5)' ? [3, 5] : [2, 4]);
        pointStyle(now.stats, chosen, await themeColor(page));
      } else if (next === '(2,)') assert.equal(now.stats.points.length + now.stats.curves.length, 0);
      else curveStyle(now.stats, now.snapshot.document.curveStyle, 'rgb(136, 68, 34)');
    }
    await page.evaluate(() => { window.__hold = true; }); await input(page, '(3,5)');
    await page.waitForFunction(() => window.__delayed.length > 0);
    await input(page, '(4,6)');
    const pending = await plotSnapshot(page);
    await controls.getByRole('spinbutton', { name: 'Розмір точки (px)' }).fill('12');
    assert.equal(await page.locator('.plot-panel').getAttribute('data-phase'), 'waiting');
    now = await plotSnapshot(page); assert.equal(now.stats.points.length, 0); assert.equal(now.stats.curves.length, 0);
    assert.deepEqual(now.snapshot.versions, pending.snapshot.versions);
    // Release the older real Worker events only after source and style have changed.
    await page.evaluate(() => { window.__hold = false; window.__delayed.splice(0).forEach(deliver => deliver()); });
    await page.waitForFunction(() => window.__plot.stats().points[0]?.coordinates[0] === 4);
    now = await plotSnapshot(page); renderedPoint(now.stats, (await publication(page)).geometry, [4, 6]);
    pointStyle(now.stats, { ...chosen, size: 12 }, await themeColor(page));
    await page.evaluate(() => window.__delayed.splice(0).forEach(deliver => deliver()));
    assert.deepEqual((await plotSnapshot(page)).stats.points[0].coordinates, [4, 6]);
  });

  await t.test('E2.8b: keyboard/SVG, всі сегменти 1/x, theme/custom у двох темах desktop/narrow без mathematical requests', async t => {
    const page = await open(t); await input(page, '1/x'); await finish(page);
    await page.getByText('Вигляд кривої', { exact: true }).focus(); await page.keyboard.press('Enter');
    const controls = page.locator('.curve-style-controls');
    for (const [name, width, height, desktop] of [['desktop', 1366, 768, true], ['narrow', 390, 844, false]]) {
      await page.setViewportSize({ width, height });
      await page.waitForFunction(plotLayoutReady, { width, height, desktop, kind: 'curve' });
      const baseline = await plotSnapshot(page), pub = await publication(page);
      const value = pub.geometry.curves[0].result.value;
      assert.ok(value.segments.length >= 2); assert.ok(value.gaps.length > 0);
      for (const segment of value.segments) assert.ok(segment.at(-1)[0] < 0 || segment[0][0] > 0);
      async function stable() {
        const now = await plotSnapshot(page);
        assert.equal(now.requests, baseline.requests); assert.deepEqual(now.snapshot.versions, baseline.snapshot.versions);
        assert.equal(now.snapshot.document.expressionSource, baseline.snapshot.document.expressionSource);
        assert.equal(now.stats.created, baseline.stats.created);
        assert.deepEqual(now.stats.curves.map(c => ({ id: c.id, x: c.x, y: c.y, d: c.d })), baseline.stats.curves.map(c => ({ id: c.id, x: c.x, y: c.y, d: c.d })));
        assert.deepEqual(await publication(page), pub);
        renderedGeometry(now.stats, value, pub.geometry.viewport);
        return now;
      }
      const colorMode = controls.getByRole('combobox', { name: 'Колір лінії' });
      await colorMode.focus(); await page.keyboard.press('End'); await page.keyboard.press('Enter');
      await controls.getByLabel('Власний колір', { exact: true }).fill('#c74440');
      const thickness = controls.getByRole('spinbutton', { name: 'Товщина лінії (px)' });
      await thickness.focus(); await page.keyboard.press('Control+A'); await page.keyboard.type('4');
      assert.equal((await stable()).snapshot.document.curveStyle.width, 4);
      assert.equal(await thickness.evaluate(e => getComputedStyle(e).outlineStyle), 'solid');
      assert.ok(await thickness.evaluate(e => parseFloat(getComputedStyle(e).outlineWidth)) >= 2);
      const opacity = controls.getByRole('slider', { name: 'Непрозорість лінії' });
      await opacity.focus(); await page.keyboard.press('Home');
      assert.equal((await stable()).snapshot.document.curveStyle.opacity, 0);
      await page.keyboard.press('End'); await page.keyboard.press('ArrowLeft');
      assert.equal((await stable()).snapshot.document.curveStyle.opacity, 0.95);
      const line = controls.getByRole('combobox', { name: 'Стиль лінії' });
      for (const [key, expectedLine] of [['Home', 'solid'], ['ArrowDown', 'dashed'], ['End', 'dotted']]) {
        await line.focus(); await page.keyboard.press(key); await page.keyboard.press('Enter');
        await settledCurveStyle(page, 'rgb(199, 68, 64)');
        const now = await stable(); curveStyle(now.stats, now.snapshot.document.curveStyle, 'rgb(199, 68, 64)');
        assert.equal(now.snapshot.document.curveStyle.line, expectedLine);
      }
      await thickness.fill('13'); await controls.getByRole('alert').waitFor();
      assert.equal((await stable()).snapshot.document.curveStyle.width, 4);
      await thickness.fill('4.5');
      await thickness.fill('4');
      await settledCurveStyle(page, 'rgb(199, 68, 64)');
      assert.equal(await controls.getByRole('alert').count(), 0);
      for (const theme of ['light', 'dark']) {
        await page.getByRole('combobox', { name: 'Тема' }).selectOption(theme);
        const now = await stable(); curveStyle(now.stats, now.snapshot.document.curveStyle, 'rgb(199, 68, 64)');
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        await controls.scrollIntoViewIfNeeded();
        await page.screenshot({ path: join(artifacts, `curve-style-${name}-${theme}.png`), fullPage: true });
        evidence.scenarios.push({ name: `curve-style-${name}-${theme}`, style: now.snapshot.document.curveStyle, requests: now.requests, curves: now.stats.curves, gaps: value.gaps });
      }
      // Theme color is a document choice; custom color never changes on theme switch.
      await colorMode.focus(); await page.keyboard.press('Home'); await page.keyboard.press('Enter');
      for (const theme of ['light', 'dark']) {
        await page.getByRole('combobox', { name: 'Тема' }).selectOption(theme);
        const color = await themeColor(page);
        await settledCurveStyle(page, color);
        const now = await stable(); curveStyle(now.stats, now.snapshot.document.curveStyle, color);
      }
    }
  });

  await t.test('E2.8b: document/MathLive undo, source transitions і стиль під час pending/stale', async t => {
    const page = await open(t, origin, true); await input(page, 'x^2'); await finish(page);
    const field = page.locator('math-field');
    await field.focus(); await page.keyboard.press('Control+A');
    await field.evaluate(element => {
      const clipboardData = new DataTransfer(); clipboardData.setData('text/plain', '2x+1');
      element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
    });
    await finish(page);
    const source = await field.evaluate(f => f.value);
    const undoState = await field.evaluate(f => ({ undo: f.canUndo(), redo: f.canRedo() }));
    assert.equal(undoState.undo, true);
    await page.getByText('Вигляд кривої', { exact: true }).click();
    const controls = page.locator('.curve-style-controls');
    const before = await plotSnapshot(page);
    await controls.getByRole('spinbutton', { name: 'Товщина лінії (px)' }).fill('5');
    await controls.getByRole('combobox', { name: 'Стиль лінії' }).selectOption('dashed');
    await controls.getByRole('button', { name: 'Скасувати останню зміну документа' }).click();
    assert.equal((await plotSnapshot(page)).snapshot.document.curveStyle.line, 'solid');
    await controls.getByRole('button', { name: 'Повторити останню зміну документа' }).click();
    const styled = await plotSnapshot(page), chosen = styled.snapshot.document.curveStyle;
    assert.equal(chosen.line, 'dashed'); assert.equal(chosen.width, 5);
    assert.equal(styled.requests, before.requests); assert.deepEqual(styled.snapshot.versions, before.snapshot.versions);
    assert.equal(await field.evaluate(f => f.value), source);
    assert.deepEqual(await field.evaluate(f => ({ undo: f.canUndo(), redo: f.canRedo() })), undoState);
    await field.focus(); await page.keyboard.press('Control+Z'); await finish(page);
    assert.equal(await field.evaluate(f => f.value), 'x^2');
    assert.deepEqual((await plotSnapshot(page)).snapshot.document.curveStyle, chosen);
    await page.keyboard.press('Control+Y'); await finish(page); assert.equal(await field.evaluate(f => f.value), source);
    for (const next of ['(2,4)', '(2,)', '1/x']) {
      await input(page, next); await finish(page);
      const now = await plotSnapshot(page), publicationNow = await publication(page);
      assert.deepEqual(now.snapshot.document.curveStyle, chosen);
      if (next === '(2,4)') {
        renderedPoint(now.stats, publicationNow.geometry, [2, 4]);
        assert.equal(now.stats.points[0].fill, await themeColor(page));
      } else if (next === '(2,)') {
        assert.equal(now.stats.points.length, 0); assert.equal(now.stats.curves.length, 0);
        assert.equal(await page.locator('.plot-panel').getAttribute('data-phase'), 'error');
      } else {
        renderedGeometry(now.stats, publicationNow.geometry.curves[0].result.value, publicationNow.geometry.viewport);
        curveStyle(now.stats, chosen, await themeColor(page));
      }
    }
    await page.evaluate(() => { window.__hold = true; }); await input(page, 'x^3');
    await page.waitForFunction(() => window.__delayed.length > 0);
    const pending = await plotSnapshot(page);
    await controls.getByRole('combobox', { name: 'Колір лінії' }).selectOption('custom');
    await controls.getByLabel('Власний колір', { exact: true }).fill('#123456');
    await controls.getByRole('combobox', { name: 'Стиль лінії' }).selectOption('dotted');
    const edited = await plotSnapshot(page);
    assert.equal(edited.requests, pending.requests); assert.deepEqual(edited.snapshot.versions, pending.snapshot.versions);
    assert.equal(edited.stats.curves.length, 0); assert.equal(edited.stats.points.length, 0);
    assert.equal(await page.locator('.plot-panel').getAttribute('data-phase'), 'waiting');
    await input(page, '2x+1');
    assert.equal((await plotSnapshot(page)).stats.curves.length, 0);
    await page.evaluate(() => { window.__hold = false; window.__delayed.splice(0).forEach(deliver => deliver()); });
    await finish(page);
    const final = await plotSnapshot(page), pub = await publication(page);
    assert.equal(pub.geometry.curves[0].source, await field.evaluate(f => f.value));
    assert.deepEqual(final.snapshot.document.curveStyle, edited.snapshot.document.curveStyle);
    renderedGeometry(final.stats, pub.geometry.curves[0].result.value, pub.geometry.viewport);
    curveStyle(final.stats, edited.snapshot.document.curveStyle, 'rgb(18, 52, 86)');
    evidence.scenarios.push({ name: t.name, style: final.snapshot.document.curveStyle, source: pub.geometry.curves[0].source, requests: final.requests });
  });

  await t.test('E2.8a: stale point response не відновлює старий marker, invalid→valid та Worker recovery', async t => {
    const page = await open(t, origin, true);
    await page.evaluate(() => { window.__hold = true; }); await input(page, '(2,4)');
    await page.waitForFunction(() => window.__delayed.length > 0);
    await input(page, '(-1,0)');
    assert.equal(await page.locator('.plot-panel').getAttribute('data-phase'), 'waiting');
    assert.equal((await page.evaluate(() => window.__plot.stats())).points.length, 0);
    await page.evaluate(() => { window.__hold = false; window.__delayed.splice(0).forEach(deliver => deliver()); });
    await finish(page); renderedPoint(await page.evaluate(() => window.__plot.stats()), (await publication(page)).geometry, [-1, 0]);
    await input(page, '(2,)'); await finish(page);
    assert.equal((await page.evaluate(() => window.__plot.stats())).points.length, 0);
    await input(page, '(2,4)'); await finish(page);
    renderedPoint(await page.evaluate(() => window.__plot.stats()), (await publication(page)).geometry, [2, 4]);
    await input(page, ''); await page.waitForFunction(() => document.querySelector('.plot-panel').dataset.phase === 'empty');
    await page.route('**/assets/compute.worker-*.js', route => route.abort());
    await input(page, '(2,4)'); await page.locator('.plot-panel[data-phase="error"]').waitFor();
    assert.equal((await page.evaluate(() => window.__plot.stats())).points.length, 0);
    await page.unroute('**/assets/compute.worker-*.js');
    await page.getByRole('button', { name: 'Повторити побудову' }).click(); await finish(page);
    renderedPoint(await page.evaluate(() => window.__plot.stats()), (await publication(page)).geometry, [2, 4]);
  });

  await t.test('незалежні числа й renderer coordinates: пряма/x²/1÷x/sqrt/sigmoid/піки/Power', async t => {
    const page = await open(t);
    const base = { xMin: -2, xMax: 2, yMin: -2, yMax: 5 };
    const fixtures = [
      { source: '2x+1', viewport: base, expected: x => 2 * x + 1 },
      { source: 'x^2', viewport: base, expected: x => x * x },
      { source: '1/x', viewport: base, expected: x => 1 / x, hole: 0 },
      { source: '\\sqrt{x}', viewport: base, expected: Math.sqrt },
      { source: 'sigmoid(1000000(x-0.123456789))', viewport: { ...base, yMin: -0.1, yMax: 1.1 }, expected: x => { const z = 1e6 * (x - 0.123456789), e = Math.exp(-Math.abs(z)); return z >= 0 ? 1 / (1 + e) : e / (1 + e); } },
      ...peakCases.slice(0, 2), ...powerCases,
    ];
    for (const fixture of fixtures) {
      await page.evaluate(v => window.__plot.store.dispatch({ type: 'set-viewport', viewport: v }), fixture.viewport);
      await input(page, fixture.source); await finish(page);
      const pub = await publication(page), g = pub.geometry.curves[0].result.value, v = pub.geometry.viewport;
      assert.equal(pub.geometry.curves[0].source, await page.locator('math-field').evaluate(f => f.value));
      const stats = await page.evaluate(() => window.__plot.stats());
      renderedGeometry(stats, g, v); assert.ok(stats.curves.length > 0);
      for (const c of stats.curves) for (let i = 0; i < c.x.length; i++) assert.ok(Math.abs(c.y[i] - fixture.expected(c.x[i])) < 1e-9);
      if (fixture.hole !== undefined) for (const c of stats.curves) assert.ok(c.x.at(-1) < 0 || c.x[0] > 0);
      if (g.status === 'budget-exhausted') {
        assert.equal(await page.locator('.plot-panel').getAttribute('data-phase'), 'partial');
        assert.match(await page.locator('.plot-notice').innerText(), /частково/);
      }
      for (const segment of g.segments) for (let i = 1; i < segment.length; i++) for (const f of [0.19, 0.43, 0.71]) {
        const [a, ya] = segment[i - 1], [b, yb] = segment[i], x = a + (b - a) * f;
        assert.ok(Math.abs(fixture.expected(x) - (ya + (yb - ya) * f)) * v.height / (v.yMax - v.yMin) <= 0.505);
      }
      const adjusted = { ...fixture, viewport: v };
      const maxErrorPx = fixture.probes ? (fixture.exponent ? powerError(g, adjusted) : peakError(g, adjusted)) : undefined;
      evidence.scenarios.push({ name: fixture.source, maxErrorPx, status: g.status, stats: g.stats, viewport: v, paths: stats.curves.map(c => ({ x: c.x, y: c.y, d: c.d })) });
    }
  });

  await t.test('tan numerical fixture: кожен gap має окремі renderer paths', async t => {
    const page = await open(t);
    const { g, viewport, stats } = await page.evaluate(() => window.__plot.tan());
    renderedGeometry(stats, g, viewport); assert.ok(stats.curves.length >= 5);
    for (const pole of [-3 * Math.PI / 2, -Math.PI / 2, Math.PI / 2, 3 * Math.PI / 2])
      for (const c of stats.curves) assert.ok(c.x.at(-1) < pole || c.x[0] > pole);
    evidence.scenarios.push({ name: t.name, stats, gaps: g.gaps });
    await page.evaluate(() => window.__plot.disposeTan());
    assert.equal((await page.evaluate(() => window.__plot.stats())).active, 1);
  });

  await t.test('invalid → valid, burst, resize, тема й вимкнена навігація', async t => {
    const page = await open(t);
    await input(page, '1+'); await finish(page); assert.equal(await page.locator('.plot-panel').getAttribute('data-phase'), 'error');
    assert.equal((await page.evaluate(() => window.__plot.stats())).curves.length, 0);
    await page.evaluate(() => { for (let n = 0; n < 100; n++) window.__plot.store.setExpressionSource(`${n}x`); window.__plot.store.setExpressionSource('x^2'); });
    await finish(page); assert.equal(await page.locator('.plot-panel').getAttribute('data-phase'), 'ready');
    const before = await publication(page);
    await page.setViewportSize({ width: 1100, height: 700 });
    await page.waitForFunction(width => window.__workerTraffic.flatMap(w => w.responses).some(m => m.type === 'result' && m.geometry?.viewport.width !== width), before.geometry.viewport.width);
    await finish(page); const resized = await publication(page);
    renderedGeometry(await page.evaluate(() => window.__plot.stats()), resized.geometry.curves[0].result.value, resized.geometry.viewport);
    const requests = await page.evaluate(() => window.__workerTraffic.flatMap(w => w.requests).filter(m => m.type === 'evaluate').length);
    const beforeStyle = (await page.evaluate(() => window.__plot.stats())).curves[0].stroke;
    await page.getByRole('combobox', { name: 'Тема' }).selectOption('dark');
    await page.waitForFunction(stroke => window.__plot.stats().curves[0].stroke !== stroke, beforeStyle);
    assert.notEqual((await page.evaluate(() => window.__plot.stats())).curves[0].stroke, beforeStyle);
    const box = (await page.evaluate(() => window.__plot.stats())).box;
    const host = page.locator('.plot-board'); await host.hover(); await page.mouse.wheel(0, -600);
    await host.dblclick(); const rect = await host.boundingBox();
    // Block the owned pan gesture while testing that native JSXGraph pan stays disabled.
    // Primary mouse pan through store is covered separately by E2.9c.1.
    await page.evaluate(() => window.__plot.store.beginTransaction());
    await page.mouse.move(rect.x + 30, rect.y + 30); await page.mouse.down(); await page.mouse.move(rect.x + 130, rect.y + 90); await page.mouse.up();
    assert.deepEqual((await page.evaluate(() => window.__plot.stats())).box, box);
    assert.equal(await page.evaluate(() => window.__workerTraffic.flatMap(w => w.requests).filter(m => m.type === 'evaluate').length), requests);
    await page.evaluate(() => window.__plot.store.cancelTransaction());
    await input(page, '\\sqrt{-1}'); await finish(page); assert.equal(await page.locator('.plot-panel').getAttribute('data-phase'), 'domain');
    await input(page, ''); await page.waitForFunction(() => document.querySelector('.plot-panel').dataset.phase === 'empty');
    assert.equal((await page.evaluate(() => window.__plot.stats())).curves.length, 0);
  });

  await t.test('справжня delayed/stale відповідь не відновлює кадр іншого source/epoch', async t => {
    const page = await open(t, origin, true);
    await page.evaluate(() => { window.__hold = true; });
    await input(page, '2x+1');
    await page.waitForFunction(() => window.__delayed.length > 0);
    await page.evaluate(() => {
      const store = window.__plot.store;
      store.replaceDocument({ ...store.getSnapshot().document, expressionSource: 'x^2' });
    });
    assert.equal(await page.locator('.plot-panel').getAttribute('data-phase'), 'waiting');
    assert.equal((await page.evaluate(() => window.__plot.stats())).curves.length, 0);
    await page.evaluate(() => { window.__hold = false; window.__delayed.splice(0).forEach(deliver => deliver()); });
    await finish(page);
    const pub = await publication(page);
    assert.equal(pub.documentEpoch, 1); assert.equal(pub.geometry.curves[0].source, 'x^2');
    renderedGeometry(await page.evaluate(() => window.__plot.stats()), pub.geometry.curves[0].result.value, pub.geometry.viewport);
    await page.evaluate(() => { window.__delayed.splice(0).forEach(deliver => deliver()); });
    assert.equal(await page.locator('.plot-panel').getAttribute('data-phase'), 'ready');
  });

  await t.test('Worker HTTP failure → явне recovery з актуальним source', async t => {
    const page = await open(t);
    await page.route('**/assets/compute.worker-*.js', route => route.abort());
    await input(page, 'x^2'); await page.locator('.plot-panel[data-phase="error"]').waitFor();
    assert.equal((await page.evaluate(() => window.__plot.stats())).curves.length, 0);
    await page.unroute('**/assets/compute.worker-*.js');
    await page.getByRole('button', { name: 'Повторити побудову' }).click(); await finish(page);
    assert.equal(await page.locator('.plot-panel').getAttribute('data-phase'), 'ready');
  });

  await t.test('desktop/narrow у двох темах; 3 remount без board/Worker накопичення', async t => {
    const page = await open(t); await input(page, 'x^2'); await finish(page);
    for (const [name, width, height] of [['desktop', 1366, 768], ['narrow', 390, 844]]) {
      await page.setViewportSize({ width, height });
      for (const theme of ['light', 'dark']) {
        await page.getByRole('combobox', { name: 'Тема' }).selectOption(theme); await finish(page);
        await page.waitForTimeout(100);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        await page.locator('#graphs-panel').scrollIntoViewIfNeeded();
        await page.screenshot({ path: join(artifacts, `plot-${name}-${theme}.png`), fullPage: true });
      }
    }
    for (let n = 0; n < 3; n++) {
      await page.evaluate(() => window.__plot.unmount());
      await page.waitForFunction(() => window.__plot.stats().active === 0);
      assert.equal(await page.locator('.plot-board svg').count(), 0);
      await page.waitForFunction(() => window.__workerTraffic.every(w => w.terminated));
      await page.evaluate(() => window.__plot.mount()); await finish(page);
      assert.equal((await page.evaluate(() => window.__plot.stats())).active, 1);
      assert.equal(await page.locator('.plot-board svg').count(), 1);
    }
    evidence.scenarios.push({ name: t.name, lifecycle: await page.evaluate(() => ({ created: window.__plot.stats().created, freed: window.__plot.stats().freed, active: window.__plot.stats().active })) });
  });
});
