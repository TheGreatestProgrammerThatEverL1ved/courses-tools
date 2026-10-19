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

const artifacts = resolve(process.env.NNLAB_ARTIFACTS || '/tmp/nnlab-e27c/browser');
async function input(page, source) {
  await page.locator('math-field').evaluate((field, source) => { field.setValue(source); field.dispatchEvent(new InputEvent('input', { bubbles: true })); }, source);
}
async function finish(page) {
  await page.waitForFunction(() => ['ready', 'partial', 'domain', 'error'].includes(document.querySelector('.plot-panel')?.dataset.phase));
}
async function publication(page) {
  return page.evaluate(() => window.__workerTraffic.flatMap(w => w.responses).filter(m => m.type === 'result' && m.geometry).at(-1));
}
function renderedGeometry(stats, g, v) {
  assert.deepEqual(stats.curves.map(c => c.x.map((x, i) => [x, c.y[i]])), g.segments);
  assert.deepEqual(stats.plotting, []);
  assert.equal(stats.width, v.width); assert.equal(stats.height, v.height);
  assert.deepEqual(stats.box.map(n => Math.round(n * 1e9) / 1e9), [v.xMin, v.yMax, v.xMax, v.yMin]);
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
    const errors = []; page.on('pageerror', e => errors.push(e.message));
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
    page.on('pageerror', e => errors.push(e.message));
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
    await page.mouse.move(rect.x + 30, rect.y + 30); await page.mouse.down(); await page.mouse.move(rect.x + 130, rect.y + 90); await page.mouse.up();
    assert.deepEqual((await page.evaluate(() => window.__plot.stats())).box, box);
    assert.equal(await page.evaluate(() => window.__workerTraffic.flatMap(w => w.requests).filter(m => m.type === 'evaluate').length), requests);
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
