import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { build } from 'vite';
import config from '../../vite.config.ts';
import { createToolServer } from '../../../../server.mjs';

const versions = (mathRevision = 0, documentEpoch = 1) => ({ documentEpoch, mathRevision, inputRevision: 0, viewportRevision: 0 });
const snapshot = (a = 2) => ({ rows: [
  { id: 'a', source: `a=${a}` }, { id: 'f', source: 'f(t)=t^2+a' }, { id: 'call', source: 'f(3)' },
] });
const complete = (page, id) => page.evaluate(id => window.__compute.completions[id], id);
const submit = (page, a = 2, revision = 0, epoch = 1) => page.evaluate(({ snapshot, versions }) =>
  window.__compute.submit(snapshot, versions), { snapshot: snapshot(a), versions: versions(revision, epoch) });
const state = page => page.evaluate(() => window.__compute.state());
function scalar(done, expected) {
  assert.equal(done.status, 'current', JSON.stringify(done));
  assert.equal(done.publication.result.ok, true);
  const row = done.publication.result.value.rows.find(row => row.id === 'call');
  assert.deepEqual(row.result, { ok: true, value: { kind: 'scalar', value: expected } });
}
const settle = page => page.evaluate(() => new Promise(resolve => setTimeout(resolve, 50)));
async function waitForWorkers(page, count) {
  const deadline = Date.now() + 5000;
  while (page.workers().length !== count && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 25));
  assert.equal(page.workers().length, count);
}

test('E2.5: продуктовий scheduler зі справжніми browser module Workers через локальний build', { timeout: 90000 }, async t => {
  const temporary = await mkdtemp(join(tmpdir(), 'nnlab-scheduler-'));
  let server, browser;
  const evidence = { scenarios: [], chrome: '', node: process.version };
  t.after(async () => {
    try {
      await browser?.close();
      if (process.env.NNLAB_ARTIFACTS) {
        const directory = resolve(process.env.NNLAB_ARTIFACTS);
        await mkdir(directory, { recursive: true });
        await writeFile(join(directory, 'scheduler-browser.json'), JSON.stringify(evidence, null, 2));
      }
    } finally {
      server?.closeAllConnections();
      if (server?.listening) await new Promise(resolve => server.close(resolve));
      await rm(temporary, { recursive: true, force: true });
    }
  });
  await build({ ...config, configFile: false, root: resolve(import.meta.dirname, 'scheduler-fixture'), logLevel: 'warn',
    build: { ...config.build, outDir: join(temporary, 'fixture/dist'), emptyOutDir: true } });
  server = await createToolServer({ tool: 'fixture', toolsDirectory: temporary });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ executablePath: process.env.NNLAB_CHROMIUM || '/opt/google/chrome/chrome', headless: true, timeout: 15000 });
  evidence.chrome = browser.version();
  async function open(t, mode = 'production', options = {}) {
    const page = await browser.newPage(); page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => assert.equal(new URL(request.url()).origin, origin));
    t.after(async () => {
      try {
        await page.evaluate(() => window.__compute.dispose());
        await waitForWorkers(page, 0);
        const records = await page.evaluate(() => window.__compute.records);
        assert.ok(records.every(record => record.terminated && record.listeners === 0), JSON.stringify(records));
        evidence.scenarios.push({ name: t.name, workers: records.map(record => ({ terminated: record.terminated,
          listeners: record.listeners, evaluations: record.requests.filter(request => request.type === 'evaluate').length })),
        publications: await page.evaluate(() => window.__compute.publications), activeWorkersAfterDispose: page.workers().length });
      } finally { await page.close(); }
      assert.deepEqual(errors, []);
    });
    await page.goto(origin);
    await page.evaluate(({ mode, options }) => window.__compute.create(mode, options), { mode, options });
    return page;
  }

  await t.test('default factory: module Worker E2.4, незалежні 11 → 14, domain діагностики локальні', async t => {
    const page = await open(t, 'default');
    const first = await submit(page); scalar(await complete(page, first), 11);
    assert.equal(page.workers().length, 1);
    const worker = page.workers()[0];
    assert.match(worker.url(), /\/assets\/compute\.worker-.*\.js$/);
    assert.deepEqual(await worker.evaluate(() => {
      let moduleOnly = false;
      try { self.importScripts(); } catch (error) { moduleOnly = error instanceof TypeError; }
      return { dedicated: self instanceof DedicatedWorkerGlobalScope, document: typeof document, moduleOnly };
    }), { dedicated: true, document: 'undefined', moduleOnly: true });
    const next = await submit(page, 5, 1); scalar(await complete(page, next), 14);
    const diagnostic = await page.evaluate(versions => window.__compute.submit({ rows: [
      { id: 'bad', source: '1/0' }, { id: 'good', source: '7' }, { id: 'dependent', source: 'q+1' },
    ] }, versions), versions(2));
    const done = await complete(page, diagnostic);
    assert.equal(done.status, 'current'); assert.equal(done.publication.result.ok, true);
    const rows = done.publication.result.value.rows;
    assert.equal(rows[0].result.ok, false); assert.equal(rows[0].result.diagnostic.reason, 'divide-by-zero');
    assert.deepEqual(rows[1].result, { ok: true, value: { kind: 'scalar', value: 7 } });
    assert.equal(rows[2].result.diagnostic.code, 'unknown-symbol');
    assert.equal(page.workers()[0], worker);
    const outer = await page.evaluate(versions => window.__compute.submit({ rows: [
      { id: 'same', source: '1' }, { id: 'same', source: '2' },
    ] }, versions), versions(3));
    assert.equal((await complete(page, outer)).publication.result.diagnostic.code, 'duplicate-row-id');
    const repaired = await submit(page, 5, 4); scalar(await complete(page, repaired), 14);
    assert.equal(page.workers()[0], worker);
  });

  await t.test('burst: latest pending, old epoch і delayed/duplicate 11 не публікуються після 14', async t => {
    const page = await open(t, 'delay');
    const first = await submit(page); await page.waitForFunction(() => window.__compute.started.length === 1);
    const tickets = await page.evaluate(({ snapshot, versions }) => {
      const ids = [];
      for (let n = 1; n <= 100; n++) ids.push(window.__compute.submit(snapshot, { ...versions, mathRevision: n }));
      return ids;
    }, { snapshot: snapshot(5), versions: versions(1, 2) });
    assert.equal((await complete(page, first)).status, 'superseded');
    assert.deepEqual(await page.evaluate(ids => Promise.all(ids.map(id => window.__compute.completions[id].then(done => done.status))), tickets.slice(0, -1)), new Array(99).fill('superseded'));
    assert.equal(await page.evaluate(() => window.__compute.records[0].requests.filter(request => request.type === 'evaluate').length), 1);
    assert.equal((await state(page)).phase, 'waiting');
    assert.equal((await state(page)).previous, undefined);
    await page.evaluate(() => window.__compute.release());
    scalar(await complete(page, tickets.at(-1)), 14);
    const accepted = await state(page);
    await page.waitForFunction(id => window.__compute.records[0].responses.filter(response => response.type === 'result' && response.requestId === id).length === 3, first);
    assert.deepEqual(await state(page), accepted);
    assert.equal(await page.evaluate(() => window.__compute.publications.length), 1);
    assert.equal(await page.evaluate(() => window.__compute.records[0].requests.filter(request => request.type === 'evaluate').length), 2);
  });

  await t.test('watchdog справді terminate() синхронного зависання; main input/rAF живі, latest snapshot recovery', async t => {
    const page = await open(t, 'hang-once', { watchdogMs: 1000 });
    const first = await submit(page); await page.waitForFunction(() => window.__compute.started.length === 1);
    const oldWorker = page.workers()[0];
    const closed = new Promise(resolve => oldWorker.once('close', resolve));
    const latest = await submit(page, 5, 1, 2);
    await page.locator('#heartbeat').click(); assert.equal(await page.locator('#clicks').textContent(), '1');
    assert.equal(await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))), true);
    // The input/rAF assertions must finish while the synchronous loop is still running.
    assert.equal(await page.evaluate(() => window.__compute.records[0].terminated), false);
    assert.equal((await state(page)).phase, 'waiting');
    scalar(await complete(page, latest), 14); await closed;
    assert.equal((await complete(page, first)).status, 'superseded');
    const records = await page.evaluate(() => window.__compute.records);
    assert.equal(records.length, 2); assert.ok(records[0].terminated); assert.equal(records[0].listeners, 0);
    assert.deepEqual(records[1].requests.find(request => request.type === 'evaluate').snapshot, snapshot(5));
    assert.equal(page.workers().length, 1);
  });

  await t.test('повторне зависання вичерпує automatic restart; явний restart відновлює виконання', async t => {
    const page = await open(t, 'hang-twice', { watchdogMs: 150 });
    const first = await submit(page); const failure = await complete(page, first);
    assert.equal(failure.status, 'error'); assert.equal(failure.failure.code, 'watchdog');
    await waitForWorkers(page, 0);
    assert.equal(await page.evaluate(() => window.__compute.records.length), 2);
    await page.evaluate(() => window.__compute.restart());
    const retry = await submit(page, 5, 1); scalar(await complete(page, retry), 14);
    assert.equal(await page.evaluate(() => window.__compute.records.length), 3);
  });

  await t.test('cancel завершує active й pending; наступний повний snapshot у новому Worker', async t => {
    const page = await open(t, 'hang-once');
    const first = await submit(page); await page.waitForFunction(() => window.__compute.started.length === 1);
    await page.evaluate(() => window.__compute.cancel());
    assert.equal((await complete(page, first)).status, 'cancelled');
    assert.equal((await state(page)).phase, 'cancelled');
    const next = await submit(page, 5, 1); scalar(await complete(page, next), 14);
    assert.equal(await page.evaluate(() => window.__compute.records.length), 2);
    const cancelled = await page.evaluate(({ snapshot, versions }) => {
      const active = window.__compute.submit(snapshot, versions);
      const pending = window.__compute.submit(snapshot, { ...versions, mathRevision: versions.mathRevision + 1 });
      window.__compute.cancel();
      return { active, pending };
    }, { snapshot: snapshot(5), versions: versions(2) });
    assert.equal((await complete(page, cancelled.active)).status, 'superseded');
    assert.equal((await complete(page, cancelled.pending)).status, 'cancelled');
    scalar(await complete(page, await submit(page, 5, 4)), 14);
  });

  await t.test('manual restart і callbacks попередньої Worker-сесії не повертають старий snapshot', async t => {
    const page = await open(t);
    const old = await submit(page); scalar(await complete(page, old), 11);
    await page.evaluate(() => window.__compute.restart());
    const latest = await submit(page, 5, 1, 2);
    await page.evaluate(() => window.__compute.replayRetired());
    scalar(await complete(page, latest), 14);
    const accepted = await state(page);
    await page.evaluate(() => window.__compute.replayRetired()); assert.deepEqual(await state(page), accepted);
  });

  await t.test('dispose під час hang/pending, timers і 10 повторних lifecycle не накопичують Workers/listeners', async t => {
    const page = await open(t, 'hang-once', { watchdogMs: 150 });
    const first = await submit(page); await page.waitForFunction(() => window.__compute.started.length === 1);
    const latest = await submit(page, 5, 1);
    await page.evaluate(() => window.__compute.dispose());
    assert.equal((await complete(page, first)).status, 'superseded'); assert.equal((await complete(page, latest)).status, 'disposed');
    await page.waitForTimeout(200); await waitForWorkers(page, 0);
    assert.equal(await page.evaluate(() => window.__compute.records.length), 1);
    assert.equal((await complete(page, await submit(page))).status, 'disposed');
    for (let n = 0; n < 10; n++) {
      await page.evaluate(() => window.__compute.create());
      scalar(await complete(page, await submit(page, 5, n)), 14);
      await page.evaluate(() => window.__compute.dispose()); await waitForWorkers(page, 0);
      assert.ok(await page.evaluate(() => window.__compute.records.every(record => record.terminated && record.listeners === 0)));
    }
  });

  for (const [mode, code] of [['malformed-once', 'malformed-response'], ['error-once', 'worker-error'], ['silent-once', 'startup-timeout']]) {
    await t.test(`${mode}: контрольована відмова та explicit recovery`, async t => {
      const page = await open(t, mode, { maxAutomaticRestarts: 0 });
      const ticket = await submit(page); const done = await complete(page, ticket);
      assert.equal(done.status, 'error'); assert.equal(done.failure.code, code);
      await page.evaluate(() => window.__compute.restart());
      const retry = await submit(page, 5, 1); scalar(await complete(page, retry), 14);
    });
  }

  await t.test('справжня відмова HTTP-завантаження module Worker дає recovery', async t => {
    const page = await open(t, 'default', { maxAutomaticRestarts: 0 });
    await page.route('**/assets/compute.worker-*.js', route => route.abort('failed'));
    const done = await complete(page, await submit(page));
    assert.equal(done.status, 'error'); assert.equal(done.failure.code, 'worker-error');
    await page.unroute('**/assets/compute.worker-*.js'); await page.evaluate(() => window.__compute.restart());
    scalar(await complete(page, await submit(page, 5, 1)), 14);
  });
});
