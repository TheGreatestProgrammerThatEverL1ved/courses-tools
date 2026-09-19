import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { serveExperiment } from './serve.mjs';
import { checkPlot } from './plot.check.mjs';
import { checkScheduling } from './scheduling.check.mjs';
import { checkAccessibility } from './accessibility.check.mjs';

const server = await serveExperiment();
const browser = await chromium.launch({ executablePath: process.env.E0_CHROMIUM || '/opt/google/chrome/chrome', headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const errors = [], external = [], failed = [], workers = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('worker', worker => workers.push(worker.url()));
  page.on('requestfailed', req => failed.push({ url: req.url(), method: req.method(), error: req.failure()?.errorText }));
  await context.route('**/*', route => {
    if (!route.request().url().startsWith(server.url)) { external.push(route.request().url()); return route.abort(); }
    return route.continue();
  });
  await page.goto(server.url);
  await page.waitForFunction(() => window.e0);
  assert.deepEqual(await page.evaluate(() => window.e0.ready), { kind: 'ready', noDOM: true });
  const probe = await page.evaluate(() => window.e0.request({ kind: 'probe' }));
  assert.equal(probe.rows.length, 12);
  for (const row of probe.rows) assert.equal(row.raw[0], row.head, row.id);
  // Справжнє клавіатурне редагування, а не тільки setter MathLive.
  await page.locator('math-field').evaluate(field => field.focus());
  await page.waitForFunction(() => document.activeElement?.tagName === 'MATH-FIELD');
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.press('Backspace');
  await page.keyboard.type('1/2');
  console.log('MathLive keyboard:', await page.locator('math-field').evaluate(field => field.value));
  await page.locator('#parse').click();
  await page.waitForFunction(() => document.querySelector('#status').textContent === 'Обчислено');
  assert.equal(JSON.parse(await page.locator('#result').textContent()).value, .5);
  const mathlive = await page.evaluate(() => {
    const f = window.e0.field;
    f.value = String.raw`\frac{x_1}{2}`;
    const first = f.getValue(); f.value = first;
    return { first, second: f.getValue(), mathML: f.getValue('math-ml'), speech: f.getValue('spoken-text') };
  });
  assert.equal(mathlive.first, mathlive.second);
  assert.match(mathlive.mathML, /mfrac/);
  assert.ok(mathlive.speech.length > 0);
  await page.evaluate(() => document.fonts.ready);
  const plot = await checkPlot(page, context);
  const scheduling = await checkScheduling(page);
  const accessibility = await checkAccessibility(page,context);
  assert.ok(workers.some(url => /\/assets\/compute.worker-.*\.js$/.test(url)));
  assert.deepEqual(external, []);
  console.log('Request diagnostics:', failed);
  assert.deepEqual(failed.filter(r => !(r.method === 'HEAD' && r.error === 'net::ERR_ABORTED')), []);
  assert.deepEqual(errors, []);
  assert.equal((await page.request.get(`${server.url}/missing-worker.js`)).status(), 404);
  await mkdir(new URL('./artifacts/', import.meta.url), { recursive: true });
  const report = { browser: browser.version(), viewport: '1366x768 DPR1', workers, probe, mathlive, plot, scheduling, accessibility, external, failed, errors };
  await writeFile(new URL('./artifacts/browser.json', import.meta.url), JSON.stringify(report, null, 2));
  await page.screenshot({ path: new URL('./artifacts/r1.png', import.meta.url).pathname, fullPage: true });
  console.log(JSON.stringify({ result: 'R1/R2/R3/R4 browser PASS', browser: report.browser, parserCases: probe.rows.length, workers: workers.length, plot: { curves: plot.curves, vertices: plot.vertices, updateP95: plot.updateP95, samplerCalls: plot.samplerCalls }, scheduling, accessibility }));
  await context.close();
} finally { await browser.close(); await server.close(); }
