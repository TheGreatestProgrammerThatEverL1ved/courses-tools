import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { build } from 'vite';
import { chromium } from 'playwright';
import config from '../../vite.config.ts';
import { createToolServer } from '../../../../server.mjs';
import { observeWorkers } from './worker-observer.mjs';

export async function input(page, source) {
  await page.locator('math-field').evaluate((field, source) => { field.setValue(source); field.dispatchEvent(new InputEvent('input', { bubbles: true })); }, source);
}

export async function finish(page) {
  await page.waitForFunction(() => ['ready', 'partial', 'domain', 'error'].includes(document.querySelector('.plot-panel')?.dataset.phase));
}

export async function publication(page) {
  return page.evaluate(() => window.__workerTraffic.flatMap(w => w.responses).filter(m => m.type === 'result' && m.geometry).at(-1));
}

// setViewportSize can resolve before responsive layout/ResizeObserver/rAF.
// Read the independent panel extent, not just the board's own old rectangle.
export function plotLayoutReady({ width, height, desktop, kind = 'point' }) {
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
    && result.geometry.curves[0]?.source === snapshot.document.items.find(i => i.kind === 'math').source
    && (kind === 'point' ? stats.points.length === 1 && stats.curves.length === 0 : stats.curves.length > 0 && stats.points.length === 0);
}

export function renderedGeometry(stats, g, v, panned = false) {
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

export function renderedPoint(stats, geometry, expected, panned = false) {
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

export async function plotSnapshot(page) {
  return page.evaluate(() => ({
    stats: window.__plot.stats(), snapshot: window.__plot.store.getSnapshot(),
    requests: window.__workerTraffic.flatMap(w => w.requests).filter(m => m.type === 'evaluate').length,
  }));
}

export async function pointLabelGeometry(page, text) {
  const label = page.locator('.plot-point-label');
  await label.waitFor();
  assert.equal(await label.textContent(), text);
  const result = await label.evaluate(el => {
    const rect = el.getBoundingClientRect(), surface = el.closest('.plot-surface').getBoundingClientRect();
    const renderer=window.__plot.stats(),marker = renderer.points[0], style = getComputedStyle(el);
    return { x: rect.x - surface.x, y: rect.y - surface.y, w: rect.width, h: rect.height,
      sw: surface.width, sh: surface.height, rw:renderer.width,rh:renderer.height, marker, children: el.childElementCount,
      color: style.color, background: style.backgroundColor, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight };
  });
  const { x, y, w, h, sw, sh, rw,rh, marker } = result, [sx, sy] = marker.screen, gap = marker.size + 8;
  assert.equal(result.children, 0, 'literal text node, no HTML elements');
  assert.ok(x >= 0 && y >= 0 && x + w <= sw + 1 && y + h <= sh + 1, JSON.stringify(result));
  // The DOM label and the JSXGraph marker use equivalent transforms with
  // separate floating-point rounding. A mathematical center can land one ULP
  // on either side of the tie; either label placement must keep the exact gap.
  const hasGap = (center, extent, near, far) =>
    (Math.abs(center - extent / 2) <= 4 * Number.EPSILON * extent ? [near, far] : [center > extent / 2 ? far : near])
      .some(actual => Math.abs(actual - gap) < 1);
  assert.ok(hasGap(sx, rw, x - sx, sx - x - w), JSON.stringify(result));
  assert.ok(hasGap(sy, rh, y - sy, sy - y - h), JSON.stringify(result));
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

export async function curveLabelGeometry(page, text, acceptedPublication, panned = false) {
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

// Real browser mouse coordinates, independent of the production pan helper.
export async function beginPan(page) {
  const rect = await page.locator('.plot-board').boundingBox();
  const x = Math.round(rect.x + rect.width / 2), y = Math.round(rect.y + rect.height / 2);
  await page.mouse.move(x, y); await page.mouse.down();
  return { x, y, rect };
}

export function panBounds(v, dx, dy) {
  const sx = dx * (v.xMax - v.xMin) / v.width, sy = dy * (v.yMax - v.yMin) / v.height;
  return { xMin: v.xMin - sx, xMax: v.xMax - sx, yMin: v.yMin + sy, yMax: v.yMax + sy };
}

export function closeBounds(actual, expected) {
  for (const key of ['xMin', 'xMax', 'yMin', 'yMax']) assert.ok(Math.abs(actual[key] - expected[key]) < 1e-11, `${key}: ${actual[key]} ≠ ${expected[key]}`);
}

export async function currentPlot(page, kind, step) {
  const { width, height } = page.viewportSize();
  const expected = { width, height, desktop: width >= 960, kind };
  try {
    await page.waitForFunction(plotLayoutReady, expected);
  } catch (error) {
    // Один знімок після відмови: без retry, доставки held results або зміни стану.
    let diagnostic;
    try {
      diagnostic = await page.evaluate(() => {
        const panel = document.querySelector('.plot-panel'), workspace = document.querySelector('.workspace');
        const rect = panel?.getBoundingClientRect(), notice = panel?.querySelector('.plot-notice')?.getBoundingClientRect();
        const snapshot = window.__plot?.store.getSnapshot(), stats = window.__plot?.stats();
        const traffic = window.__workerTraffic ?? [];
        const requests = traffic.flatMap(w => w.requests).filter(m => m.type === 'evaluate');
        const responses = traffic.flatMap(w => w.responses);
        const geometry = responses.filter(m => m.type === 'result' && m.geometry).at(-1);
        const short = source => source?.slice(0, 160);
        const metadata = m => m && ({ type: m.type, code: m.code, requestId: m.requestId, sessionId: m.sessionId,
          documentEpoch: m.documentEpoch, mathRevision: m.mathRevision, inputRevision: m.inputRevision, viewportRevision: m.viewportRevision,
          viewport: m.geometry?.viewport ?? m.snapshot?.plot?.viewport,
          sources: (m.geometry?.curves ?? m.snapshot?.plot?.curves)?.map(c => short(c.source)),
          result: m.result && { ok: m.result.ok, diagnostic: m.result.diagnostic } });
        return {
          phase: panel?.dataset.phase, message: panel?.querySelector('[role="status"]')?.textContent?.slice(0, 300),
          document: { source: short(snapshot?.document.items.find(i => i.kind === 'math').source), bounds: snapshot?.document.viewport, revisions: snapshot?.versions },
          layout: { width: innerWidth, height: innerHeight, display: workspace && getComputedStyle(workspace).display,
            current: window.__plot?.layoutCurrent(), panel: rect && { width: rect.width, height: rect.height },
            extent: rect && notice && { width: Math.floor(rect.width), height: Math.floor(rect.height - notice.height) } },
          request: metadata(requests.at(-1)), response: metadata(responses.at(-1)), geometry: metadata(geometry),
          geometryState: { active: stats?.active, width: stats?.width, height: stats?.height, box: stats?.box,
            points: stats?.points.map(p => ({ coordinates: p.coordinates, screen: p.screen, visible: p.visible })),
            curves: stats?.curves.map(c => ({ samples: c.x.length, visible: c.visible })),
            results: geometry?.geometry.curves.map(c => ({ source: short(c.source), ok: c.result.ok,
              kind: c.result.value?.kind, diagnostic: c.result.diagnostic })),
            labels: [...document.querySelectorAll('.plot-point-label, .plot-curve-label')].map(el => el.className) },
          workers: { active: traffic.filter(w => !w.terminated).length, requests: requests.length, responses: responses.length,
            held: window.__hold, delayed: window.__delayed?.length },
        };
      });
    } catch (readError) {
      diagnostic = { unavailable: readError.message };
    }
    error.message += `\ncurrentPlot ${JSON.stringify({ step, expected, ...diagnostic })}`;
    throw error;
  }
}

// Кожен виклик має власні build, servers, browser, page stores і каталог артефактів.
export async function createPlotHarness(t, name, fixturePlugins = [], fixtureRoot = 'plot-fixture') {
  const artifacts = resolve(process.env.NNLAB_ARTIFACTS || '/tmp/nnlab-e28a/browser', name);
  const temporary = await mkdtemp(join(tmpdir(), `nnlab-${name}-`));
  let server, production, browser;
  const evidence = { scenarios: [], node: process.version };
  t.after(async () => {
    // Спробувати весь cleanup, навіть коли впали assertion, close або запис звіту.
    const closed = await Promise.allSettled([
      browser?.close(),
      ...[server, production].map(async s => {
        s?.closeAllConnections();
        if (s?.listening) await new Promise((resolve, reject) => s.close(error => error ? reject(error) : resolve()));
      }),
      rm(temporary, { recursive: true, force: true }),
    ]);
    evidence.cleanup = { temporary, browserConnected: browser?.isConnected() ?? false,
      serversListening: [server, production].map(s => s?.listening ?? false),
      errors: closed.filter(r => r.status === 'rejected').map(r => String(r.reason)) };
    await mkdir(artifacts, { recursive: true });
    await writeFile(join(artifacts, `${name}-browser.json`), JSON.stringify(evidence, null, 2));
    assert.deepEqual(evidence.cleanup.errors, []);
    assert.equal(evidence.cleanup.browserConnected, false);
    assert.deepEqual(evidence.cleanup.serversListening, [false, false]);
  });
  await mkdir(artifacts, { recursive: true });
  await build({ ...config, plugins: [...config.plugins, ...fixturePlugins], configFile: false, root: resolve(import.meta.dirname, fixtureRoot), logLevel: 'warn',
    build: { ...config.build, outDir: join(temporary, 'fixture/dist'), emptyOutDir: true } });
  server = await createToolServer({ tool: 'fixture', toolsDirectory: temporary }); server.listen(0, '127.0.0.1'); await once(server, 'listening');
  production = await createToolServer({ tool: 'neural-network-lab' }); production.listen(0, '127.0.0.1'); await once(production, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  const productOrigin = `http://127.0.0.1:${production.address().port}`;
  browser = await chromium.launch({ executablePath: process.env.NNLAB_CHROMIUM || '/opt/google/chrome/chrome', headless: true, timeout: 15000 });
  evidence.chrome = browser.version();
  async function open(t, url = origin, delay = false, contextOptions = {}) {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, ...contextOptions }); page.setDefaultTimeout(15000);
    const errors = []; page.on('pageerror', e => errors.push({ message: e.message, stack: e.stack, url: page.url() }));
    t.after(async () => { try { assert.deepEqual(errors, []); } finally { await page.close(); } });
    await observeWorkers(page);
    if (delay) await page.addInitScript(purpose => {
      window.__delayed = []; window.__hold = false;
      const Native = window.Worker;
      window.Worker = class extends Native {
        addEventListener(type, listener, options) {
          if (type !== 'message') return super.addEventListener(type, listener, options);
          this.bound ??= new Map();
          const wrapped = event => {
            const deliver = () => typeof listener === 'function' ? listener.call(this, event) : listener.handleEvent(event);
            const matches=purpose==='random'?this.record.requests.some(q=>q.requestId===event.data.requestId&&q.snapshot?.realizeRandom)
              :!purpose||event.data.purpose===purpose;
            if (window.__hold && event.data.type === 'result' && matches) window.__delayed.push(deliver); else deliver();
          };
          this.bound.set(listener, wrapped); super.addEventListener(type, wrapped, options);
        }
        removeEventListener(type, listener, options) { super.removeEventListener(type, this.bound?.get(listener) ?? listener, options); this.bound?.delete(listener); }
      };
    }, typeof delay === 'string' ? delay : undefined);
    await page.goto(url);
    try { await page.locator('math-field').waitFor(); }
    catch(error){
      const diagnostic=await Promise.race([page.evaluate(()=>({url:location.href,body:document.body.innerHTML.slice(0,1800),scripts:[...document.scripts].map(s=>s.src)})).catch(e=>({unavailable:e.message})),new Promise(resolve=>setTimeout(()=>resolve({unavailable:'observation deadline'}),1000))]);
      error.message+=`\nStartup diagnostic ${JSON.stringify({errors,...diagnostic})}`;throw error;
    }
    return page;
  }
  return { artifacts, browser, evidence, open, origin, productOrigin };
}

// Presentation assertions for viewport-only waiting. Acceptance assertions above
// remain unchanged and must never be used to promote this preview to current.
export async function waitingPreview(page, kind, origin) {
  await page.locator('.plot-panel[data-phase="waiting"][data-geometry="preview"]').waitFor();
  origin ??= await publication(page);
  const shown = await page.locator('.plot-panel').getAttribute('data-preview-origin');
  const reserve = shown?.startsWith('reserve/') ? await page.evaluate(id => {
    for (const worker of window.__workerTraffic) {
      const request = worker.requests.find(message => message.type === 'reserve' && message.requestId === id);
      if (request) return { request, response: worker.responses.find(message => message.type === 'reserve-result' && message.requestId === id) };
    }
  }, shown) : undefined;
  if (reserve) {
    assert.equal(kind, 'curve');
    assert.ok(reserve.response?.geometry, 'reserve preview must have a matching delivered numeric response');
    const original = origin.geometry.curves[0], row = reserve.response.geometry.curves.find(curve => curve.id === original.id);
    assert.equal(row?.source, original.source);
    assert.ok(row.result.ok);
    assert.ok(reserve.request.snapshot.plot.curves.some(candidate => candidate.id === row.id && candidate.source === row.source));
    origin = { ...reserve.response, geometry: { ...reserve.response.geometry, curves: [row] } };
  } else assert.equal(shown, origin.requestId);
  assert.equal(await page.locator('.plot-panel').getAttribute('aria-busy'), 'true');
  assert.match(await page.locator('.plot-notice [role="status"]').textContent(), /попередню геометрію/);
  const { stats, snapshot } = await plotSnapshot(page), v = { ...snapshot.document.viewport, width: stats.width, height: stats.height };
  closeBounds({ xMin: stats.box[0], yMax: stats.box[1], xMax: stats.box[2], yMin: stats.box[3] }, v);
  if (reserve) for (const [min, max, extent] of [['xMin', 'xMax', 'width'], ['yMin', 'yMax', 'height']]) {
    const source = origin.geometry.viewport;
    assert.ok(source[min] <= v[min] && source[max] >= v[max], 'reserve fully contains the waiting view');
    assert.ok(source[extent] / (source[max] - source[min]) >= v[extent] / (v[max] - v[min]),
      'waiting preview does not exceed reserve pixel density');
  }
  const old = origin.geometry.curves[0].result.value;
  if (kind === 'point') {
    renderedPoint(stats, { curves: [{ result: { ok: true, value: old } }], viewport: v }, old.coordinates, true);
    const label = await page.locator('.plot-point-label').textContent(); await pointLabelGeometry(page, label);
  } else {
    const expected = [];
    for (const segment of old.segments) {
      let part;
      for (let i = 1; i < segment.length; i++) {
        const a = segment[i - 1], b = segment[i]; let lo = 0, hi = 1;
        // Independent parametric slab oracle; production uses endpoint half-planes.
        for (const [axis, min, max] of [[0, v.xMin, v.xMax], [1, v.yMin, v.yMax]]) {
          const d = b[axis] - a[axis];
          if (!d) { if (a[axis] < min || a[axis] > max) hi = -1; }
          else { const u = (min - a[axis]) / d, w = (max - a[axis]) / d;
            lo = Math.max(lo, Math.min(u, w)); hi = Math.min(hi, Math.max(u, w)); }
        }
        if (hi <= lo) { part = undefined; continue; }
        const p = a.map((n, j) => n + (b[j] - n) * lo), q = a.map((n, j) => n + (b[j] - n) * hi);
        if (p[0] >= q[0]) { part = undefined; continue; }
        if (part && part.at(-1).every((n, j) => Math.abs(n - p[j]) < 1e-10)) part.push(q);
        else { part = [p, q]; expected.push(part); }
      }
    }
    assert.equal(stats.curves.length, expected.length); assert.ok(expected.length > 0);
    for (const [i, c] of stats.curves.entries()) {
      assert.equal(c.visible, 'visible'); assert.ok(c.opacity > 0); assert.equal(c.x.length, expected[i].length);
      for (let j = 0; j < c.x.length; j++) for (let axis = 0; axis < 2; axis++)
        assert.ok(Math.abs((axis ? c.y[j] : c.x[j]) - expected[i][j][axis]) < 1e-10);
    }
    const segments = stats.curves.map(c => c.x.map((x, i) => [x, c.y[i]]));
    const label = await page.locator('.plot-curve-label').textContent();
    await curveLabelGeometry(page, label, { geometry: { viewport: v, curves: [{ result: { value: { segments } } }] } }, true);
  }
  assert.deepEqual(stats.plotting, []);
  return { stats, origin, viewport: v };
}
