import assert from 'node:assert/strict';
import { test } from 'node:test';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { chromium } from 'playwright';
import { build } from 'vite';
import config from '../../vite.config.ts';
import { createToolServer } from '../../../../server.mjs';

const close = (actual, expected, tolerance = 1e-7) => {
  assert.equal(actual.length, expected.length);
  actual.forEach((x, i) => assert.ok(Math.abs(x - expected[i]) < tolerance, `${actual} ≠ ${expected}`));
};
test('E2.9g.1: literal N1/N5 renderer geometry, fractional rect, labels and DPR (no gesture input)', { timeout: 90000 }, async t => {
  const temporary = await mkdtemp(join(tmpdir(), 'nnlab-viewport-transform-'));
  const artifacts = resolve(process.env.NNLAB_ARTIFACTS || '/tmp/nnlab-e29g1', 'viewport-transform');
  let browser, server;
  const evidence = { node: process.version, chrome: '', scenarios: [] };
  t.after(async () => {
    const cleaned = await Promise.allSettled([browser?.close(), (async () => {
      server?.closeAllConnections(); if (server?.listening) await new Promise((resolve, reject) => server.close(e => e ? reject(e) : resolve()));
    })(), rm(temporary, { recursive: true, force: true })]);
    await mkdir(artifacts, { recursive: true });
    await writeFile(join(artifacts, 'geometry.json'), JSON.stringify(evidence, null, 2));
    assert.deepEqual(cleaned.filter(r => r.status === 'rejected'), []);
  });
  await build({ ...config, configFile: false, root: resolve(import.meta.dirname, 'viewport-transform-fixture'), logLevel: 'warn',
    build: { ...config.build, outDir: join(temporary, 'fixture/dist'), emptyOutDir: true } });
  server = await createToolServer({ tool: 'fixture', toolsDirectory: temporary });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  browser = await chromium.launch({ executablePath: process.env.NNLAB_CHROMIUM || '/opt/google/chrome/chrome', headless: true, timeout: 15000 });
  evidence.chrome = browser.version();
  await mkdir(artifacts, { recursive: true });
  for (const dpr of [1, 2, 3]) await t.test(`DPR=${dpr}, desktop/light + narrow/dark, N1/N5 point + curve`, async t => {
    const context = await browser.newContext({ viewport: { width: 900, height: 760 }, deviceScaleFactor: dpr });
    t.after(() => context.close());
    const page = await context.newPage(), errors = [];
    page.setDefaultTimeout(15000); page.on('pageerror', e => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.waitForFunction(() => !!window.__viewportGeometry);
    for (const narrow of [false, true]) {
      await page.setViewportSize(narrow ? { width: 390, height: 844 } : { width: 900, height: 760 });
      for (const name of ['N1', 'N5']) for (const kind of ['point', 'curve']) {
        const theme = narrow ? 'dark' : 'light';
        const actual = await page.evaluate(({ name, kind, narrow, theme }) => window.__viewportGeometry.show(name, kind, narrow, theme), { name, kind, narrow, theme });
        const expected = name === 'N1' ? { xMin: 3.5, xMax: 9.5, yMin: -6, yMax: 2 } : { xMin: 2.75, xMax: 8.75, yMin: -6, yMax: 2 };
        assert.deepEqual(actual.candidate, expected);
        assert.deepEqual(actual.initial, { u: .25, v: .75 });
        assert.deepEqual(actual.current, { u: name === 'N1' ? .25 : .375, v: .75 });
        assert.equal(actual.dpr, dpr);
        assert.equal(actual.rect.width, narrow ? 320.5 : 800.5); assert.equal(actual.rect.height, narrow ? 240.25 : 600.25);
        assert.notEqual(actual.rect.left % 1, 0); assert.notEqual(actual.rect.top % 1, 0);
        assert.equal(actual.renderer.width, narrow ? 320 : 800); assert.equal(actual.renderer.height, narrow ? 240 : 600);
        close(actual.renderer.bounds, [expected.xMin, 2, expected.xMax, -6]);
        const expectedAnchor = narrow ? (name === 'N1' ? [80, 60] : [120, 60]) : (name === 'N1' ? [200, 150] : [300, 150]);
        close(actual.anchorScreen, expectedAnchor);
        const point = narrow ? (name === 'N1' ? [240, 180] : [280, 180]) : (name === 'N1' ? [600, 450] : [700, 450]);
        const curve = narrow ? (name === 'N1' ? [[80/3, 120], [560/3, 120]] : [[200/3, 120], [680/3, 120]])
          : (name === 'N1' ? [[200/3, 300], [1400/3, 300]] : [[500/3, 300], [1700/3, 300]]);
        if (kind === 'point') { close(actual.pointScreen, point); close(actual.pointSvg, point, .01); }
        else {
          assert.equal(actual.curveScreen.length, 2); actual.curveScreen.forEach((p, i) => close(p, curve[i]));
          assert.match(actual.curvePath, /^\s*M/); assert.ok(!/[CQST]/i.test(actual.curvePath));
        }
        const label = page.locator(kind === 'point' ? '.plot-point-label' : '.plot-curve-label');
        assert.equal(await label.textContent(), kind === 'point' ? 'Точка (8, −4)' : 'Крива <x>');
        const box = await label.evaluate(el => {
          const r = el.getBoundingClientRect(), s = document.querySelector('#surface').getBoundingClientRect();
          return { x: r.x-s.x, y: r.y-s.y, width: r.width, height: r.height, children: el.childElementCount,
            scrollHeight: el.scrollHeight, clientHeight: el.clientHeight };
        });
        assert.equal(box.children, 0); assert.ok(box.width > 0 && box.height > 0);
        assert.ok(box.scrollHeight <= box.clientHeight + 1);
        if (kind === 'point') { assert.ok(Math.abs(point[0] - box.x - box.width - 12) < 1); assert.ok(Math.abs(point[1] - box.y - box.height - 12) < 1); }
        else {
          const mid = narrow ? (name === 'N1' ? 320/3 : 440/3) : (name === 'N1' ? 800/3 : 1100/3);
          assert.ok(Math.abs(box.x - mid - 8) < 1); assert.ok(Math.abs(box.y - (narrow ? 120 : 300) - 8) < 1);
        }
        assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= actual.viewport.width && box.y + box.height <= actual.viewport.height);
        if ((dpr === 1 && !narrow) || (dpr === 3 && narrow))
          await page.screenshot({ path: join(artifacts, `${name}-${kind}-${theme}-dpr${dpr}.png`) });
        evidence.scenarios.push({ name, kind, narrow, theme, ...actual, label: box });
      }
    }
    assert.equal(await page.evaluate(() => window.__viewportGeometry.dispose()), 0);
    assert.equal(page.workers().length, 0); assert.deepEqual(errors, []);
  });
});
