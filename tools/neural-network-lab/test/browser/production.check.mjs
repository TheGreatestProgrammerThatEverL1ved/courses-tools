import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { createToolServer } from '../../../../server.mjs';

test('production React і module Worker через createToolServer', { timeout: 60000 }, async t => {
  const server = await createToolServer({ tool: 'neural-network-lab' });
  let browser;
  // Cleanup реєструється до listen/launch, зокрема для їхніх відмов.
  t.after(async () => {
    try { await browser?.close(); }
    finally {
      server.closeAllConnections();
      if (server.listening) await new Promise((resolve, reject) => {
        server.close(error => error ? reject(error) : resolve());
      });
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({
    executablePath: process.env.NNLAB_CHROMIUM || '/opt/google/chrome/chrome',
    headless: true,
    timeout: 15000,
  });

  await t.test('локальні assets, справжня відповідь module Worker та unmount', async t => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    t.after(() => page.close());
    page.setDefaultTimeout(5000);
    const errors = [];
    const responses = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => responses.push(response));
    const workerCreated = page.waitForEvent('worker');
    const workerLoaded = page.waitForResponse(response => /\/assets\/readiness\.worker-.*\.js$/.test(response.url()));
    const document = await page.goto(origin);
    assert.equal(document.status(), 200);
    await page.getByRole('heading', { name: 'Neural Network Lab', exact: true }).waitFor();
    await page.getByRole('status').filter({ hasText: 'Фонові обчислення доступні.' }).waitFor();
    const worker = await workerCreated;
    const asset = await workerLoaded;
    assert.equal(asset.status(), 200);
    assert.match(asset.headers()['content-type'], /javascript/);
    assert.ok(new URL(worker.url()).pathname.startsWith('/assets/'));
    assert.equal(new URL(worker.url()).origin, origin);
    // Playwright читає реальний worker target. importScripts заборонений у module Worker.
    assert.deepEqual(await worker.evaluate(() => {
      let moduleOnly = false;
      try { self.importScripts(); } catch (error) { moduleOnly = error instanceof TypeError; }
      return { dedicated: self instanceof DedicatedWorkerGlobalScope, document: typeof document, moduleOnly };
    }), { dedicated: true, document: 'undefined', moduleOnly: true });

    const localAssets = responses.filter(response => new URL(response.url()).pathname.startsWith('/assets/'));
    assert.ok(localAssets.some(response => /text\/css/.test(response.headers()['content-type'])));
    assert.ok(localAssets.some(response => /\/index-.*\.js$/.test(response.url())));
    for (const response of responses) {
      assert.equal(new URL(response.url()).origin, origin, response.url());
      assert.equal(response.status(), 200, response.url());
    }
    assert.deepEqual(errors, []);
    if (process.env.NNLAB_ARTIFACTS) {
      const directory = resolve(process.env.NNLAB_ARTIFACTS);
      await mkdir(directory, { recursive: true });
      await page.screenshot({ path: resolve(directory, 'production-ready.png'), fullPage: true });
    }
    const closed = new Promise(resolve => worker.once('close', resolve));
    await page.getByRole('button', { name: 'Завершити перевірку' }).click();
    await closed;
    await page.getByRole('status').filter({ hasText: 'Перевірку завершено.' }).waitFor();
    assert.equal(page.workers().length, 0);

    // Нова явна перевірка створює нову сесію, без старих Worker.
    const nextWorker = page.waitForEvent('worker');
    await page.getByRole('button', { name: 'Перевірити готовність' }).click();
    assert.notEqual(await nextWorker, worker);
    await page.getByRole('status').filter({ hasText: 'Фонові обчислення доступні.' }).waitFor();
    assert.equal(page.workers().length, 1);
  });

  await t.test('відмова завантаження справжнього Worker видима й UI залишається доступним', async t => {
    const page = await browser.newPage();
    t.after(() => page.close());
    page.setDefaultTimeout(5000);
    let blocked = 0;
    // Блокуємо лише HTTP-завантаження; Worker і його події лишаються браузерними.
    await page.route('**/assets/readiness.worker-*.js', route => {
      blocked += 1;
      return route.abort('failed');
    });
    await page.goto(origin);
    await page.getByRole('alert').filter({ hasText: 'Не вдалося запустити фонові обчислення.' }).waitFor();
    assert.equal(blocked, 1);
    if (process.env.NNLAB_ARTIFACTS) {
      const directory = resolve(process.env.NNLAB_ARTIFACTS);
      await mkdir(directory, { recursive: true });
      await page.screenshot({ path: resolve(directory, 'production-error.png'), fullPage: true });
    }
    await page.getByRole('button', { name: 'Завершити перевірку' }).click();
    await page.getByRole('status').filter({ hasText: 'Перевірку завершено.' }).waitFor();
    await page.unroute('**/assets/readiness.worker-*.js');
    await page.getByRole('button', { name: 'Перевірити готовність' }).click();
    await page.getByRole('status').filter({ hasText: 'Фонові обчислення доступні.' }).waitFor();
  });

  await t.test('відсутні ресурси та E0 не підміняються продуктовим HTML', async () => {
    for (const path of ['/missing.js', '/assets/missing.worker.js', '/missing-page', '/experiments/e0/index.html']) {
      const response = await fetch(origin + path);
      assert.equal(response.status, 404, path);
      assert.match(response.headers.get('content-type'), /^text\/plain/);
      assert.equal(await response.text(), 'Not found');
    }
  });
});
