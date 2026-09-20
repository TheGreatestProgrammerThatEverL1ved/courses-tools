import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { withBrowser } from './browser-session.mjs';
import { artifact, prepareArtifacts } from './artifacts.mjs';
import { checkPlot } from './plot.check.mjs';
import { checkScheduling } from './scheduling.check.mjs';
import { checkAccessibility } from './accessibility.check.mjs';

const group = process.argv[2] ?? 'all';
if (!['all', 'core', 'plot', 'scheduling', 'accessibility'].includes(group)) throw new Error(`Unknown browser group: ${group}`);
await prepareArtifacts();
await withBrowser(async ({ browser, server }) => {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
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
  assert.equal(await page.evaluate(() => customElements.get('math-field') === window.e0.field.constructor), true);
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
  await page.evaluate(() => window.e0.plotReady);
  const plot = ['all', 'plot'].includes(group) ? await checkPlot(page, context) : null;
  const scheduling = ['all', 'scheduling'].includes(group) ? await checkScheduling(page) : null;
  if (group === 'accessibility') {
    await page.evaluate(() => window.e0.startScheduling());
    await page.waitForFunction(() => window.e0.scheduling.compute.ready);
    await page.evaluate(() => window.e0.scheduling.compute.submit({ kind: 'network', documentEpoch: 1, revision: 1, x: 2, weight: 5, activation: 'identity' }));
    await page.waitForFunction(() => window.e0.scheduling.snapshot().latest?.values.y === 10);
    await page.evaluate(() => window.e0.scheduling.dispose());
  }
  const accessibility = ['all', 'accessibility'].includes(group) ? await checkAccessibility(page, context) : null;
  assert.ok(workers.some(url => /\/assets\/compute.worker-.*\.js$/.test(url)));
  assert.deepEqual(external, []);
  console.log('Request diagnostics:', failed);
  assert.deepEqual(failed.filter(r => !(r.method === 'HEAD' && r.error === 'net::ERR_ABORTED')), []);
  assert.deepEqual(errors, []);
  assert.equal((await page.request.get(`${server.url}/missing-worker.js`)).status(), 404);

  const report = { browser: browser.version(), viewport: '1366x768 DPR1', workers, probe, mathlive, plot, scheduling, accessibility, external, failed, errors };
  await writeFile(artifact(group === 'all' ? 'browser.json' : `browser-${group}.json`), JSON.stringify(report, null, 2));
  await page.screenshot({ path: artifact(`r1-${group}.png`).pathname, fullPage: true });
  console.log(JSON.stringify({ result: 'E0 browser PASS', browser: report.browser, parserCases: probe.rows.length, workers: workers.length, group, plot: plot && { curves: plot.curves, vertices: plot.vertices, updateP95: plot.updateP95, samplerCalls: plot.samplerCalls }, scheduling, accessibility }));
  await page.evaluate(() => window.e0.dispose());
  await context.close();
});
