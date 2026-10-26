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
import { fitRequest } from '../fixtures/fit.ts';
import { isFitResponse } from '../../src/workers/fit-protocol.ts';

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const complete = (page, id) => page.evaluate(id => window.__fitScheduler.completions[id], id);
const state = page => page.evaluate(() => window.__fitScheduler.state());
const submit = (page, request = fitRequest()) => page.evaluate(r => window.__fitScheduler.submit(r.snapshot, r, r.intentId), request);
function estimated(done, expected) {
  assert.equal(done.status, 'current', JSON.stringify(done));
  const p = done.publication; assert.ok(isFitResponse(p)); assert.equal(p.result.status, 'estimated', JSON.stringify(p));
  assert.deepEqual(p.result.sampleBounds, expected);
  assert.ok(p.result.bounds[0] <= expected[0] && p.result.bounds[1] >= expected[1]);
  assert.ok(p.result.bounds[1] - p.result.bounds[0] <= expected[1] - expected[0] + 0.2);
  return p;
}
async function workerCount(page, count) {
  for (let n = 0; n < 200 && page.workers().length !== count; n++) await pause(25);
  assert.equal(page.workers().length, count);
}

test('f.2: fit scheduler у справжньому production module Worker, без session/store/UI', { timeout: 90000 }, async t => {
  const temporary = await mkdtemp(join(tmpdir(), 'nnlab-fit-scheduler-'));
  let server, browser;
  const evidence = { node: process.version, chrome: '', scenarios: [] };
  t.after(async () => {
    try {
      await browser?.close();
      if (process.env.NNLAB_ARTIFACTS) {
        const directory = resolve(process.env.NNLAB_ARTIFACTS); await mkdir(directory, { recursive: true });
        await writeFile(join(directory, 'fit-scheduler-browser.json'), JSON.stringify(evidence, null, 2));
      }
    } finally {
      server?.closeAllConnections(); if (server?.listening) await new Promise(resolve => server.close(resolve));
      await rm(temporary, { recursive: true, force: true });
    }
  });
  await build({ ...config, configFile: false, root: resolve(import.meta.dirname, 'fit-scheduler-fixture'), logLevel: 'warn',
    build: { ...config.build, outDir: join(temporary, 'fixture/dist'), emptyOutDir: true } });
  server = await createToolServer({ tool: 'fixture', toolsDirectory: temporary });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ executablePath: process.env.NNLAB_CHROMIUM || '/opt/google/chrome/chrome', headless: true, timeout: 15000 });
  evidence.chrome = browser.version();
  async function open(t, mode = 'production', options = {}) {
    const page = await browser.newPage(); page.setDefaultTimeout(10000);
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    page.on('request', r => assert.equal(new URL(r.url()).origin, origin));
    t.after(async () => {
      try {
        await page.evaluate(() => window.__fitScheduler.dispose()); await workerCount(page, 0);
        const records = await page.evaluate(() => window.__fitScheduler.records);
        assert.ok(records.every(r => r.terminated && r.listeners === 0), JSON.stringify(records));
        evidence.scenarios.push({ name: t.name, records });
      } finally { await page.close(); }
      assert.deepEqual(errors, []);
    });
    await page.goto(origin); await page.evaluate(({ mode, options }) => window.__fitScheduler.create(mode, options), { mode, options });
    return page;
  }
  await t.test('default factory: незалежні числа, контекст, singleton, raw domain та math failures', async t => {
    const page = await open(t, 'default');
    for (const [source, expected, singleton] of [['2x+1', [-3, 5]], ['x^2', [0, 4]], ['f(x)', [-3, 5]],
      ['7', [7, 7], 'independent-of-x'], ['\\sqrt{x}', [0, 0], 'singleton-domain']]) {
      const r = fitRequest(source);
      if (source === 'f(x)') r.snapshot.rows = [{ id: 'a', source: 'a=2' }, { id: 'f', source: 'f(t)=a*t+1' }];
      if (singleton === 'singleton-domain') r.snapshot.viewport.xMax = r.snapshot.interval.xMax = 0;
      const id = await submit(page, r); const p = estimated(await complete(page, id), expected);
      assert.deepEqual(p.snapshot, r.snapshot); assert.equal(p.singleton?.basis, singleton);
      if (source === 'x^2') assert.ok(p.result.probes.every(([x, y]) => Math.abs(y - x*x) < 1e-12));
    }
    for (const [source, expected] of [['q+x', 'preparation-failed'], ['\\sqrt{x}', 'empty-domain'], ['x-x', 'budget-exhausted']]) {
      const r = fitRequest(source);
      if (expected === 'empty-domain') r.snapshot.interval.xMax = r.snapshot.viewport.xMax = -1;
      if (expected === 'budget-exhausted') { r.snapshot.limits.sampling.maxEvaluations = 1; r.snapshot.accuracy.absoluteTolerance = 1e-30; }
      const done = await complete(page, await submit(page, r));
      assert.equal(done.status, 'current'); assert.equal(done.publication.result.status, expected);
    }
    assert.equal(page.workers().length, 1);
    assert.deepEqual(await page.workers()[0].evaluate(() => ({ dedicated: self instanceof DedicatedWorkerGlobalScope, dom: typeof document })),
      { dedicated: true, dom: 'undefined' });
  });
  await t.test('cooperative supersession: одна active/latest pending, незмінний snapshot, ack і всі tickets', async t => {
    const page = await open(t);
    const r = fitRequest('x-x', 'long'); r.snapshot.accuracy.absoluteTolerance = 1e-30; r.snapshot.limits.sampling.maxChunkEvaluations = 1;
    const first = await submit(page, r);
    await page.waitForFunction(() => window.__fitScheduler.records[0].requests.some(r => r.type === 'fit-request'));
    await pause(80);
    assert.equal(await page.evaluate(() => window.__fitScheduler.records[0].responses.some(r => r.type === 'fit-result')), false);
    const ids = await page.evaluate(r => Array.from({ length: 100 }, (_, n) => {
      r.snapshot.curve.source = n === 99 ? '2x+1' : 'x^2'; r.mathRevision++;
      const id = window.__fitScheduler.submit(r.snapshot, r, `burst-${n}`);
      r.snapshot.curve.source = 'q'; r.snapshot.extent.width = 801; return id;
    }), fitRequest());
    estimated(await complete(page, ids.at(-1)), [-3, 5]);
    for (const id of [first, ...ids.slice(0, -1)]) assert.equal((await complete(page, id)).status, 'superseded');
    const records = await page.evaluate(() => window.__fitScheduler.records); assert.equal(records.length, 1);
    const jobs = records[0].requests.filter(r => r.type === 'fit-request');
    assert.equal(jobs.length, 2); assert.equal(jobs[1].requestId, ids.at(-1)); assert.equal(jobs[1].snapshot.curve.source, '2x+1');
    assert.equal(jobs[1].snapshot.extent.width, 801);
    assert.equal(records[0].requests.filter(r => r.type === 'fit-cancel').length, 1);
    assert.equal(records[0].responses.filter(r => r.type === 'fit-cancelled').length, 1);
    const events = records[0].events;
    assert.ok(events.findIndex(e => e.type === 'fit-cancelled') < events.findIndex(e => e.type === 'fit-request' && e.requestId === ids.at(-1)));
    assert.deepEqual(await page.evaluate(() => window.__fitScheduler.publications), [ids.at(-1)]);
  });
  await t.test('delayed/duplicate справжні результати, latest-only і retired callbacks', async t => {
    const page = await open(t, 'delay');
    const first = await submit(page);
    await page.waitForFunction(() => window.__fitScheduler.started.length === 1); await pause(100);
    const r = fitRequest('x^2', 'second'); r.documentEpoch = 2; r.mathRevision++;
    const second = await submit(page, r);
    await page.evaluate(() => window.__fitScheduler.release());
    estimated(await complete(page, second), [0, 4]); assert.equal((await complete(page, first)).status, 'superseded');
    const accepted = await state(page); await pause(350); assert.deepEqual(await state(page), accepted);
    await page.evaluate(() => window.__fitScheduler.replay()); assert.deepEqual(await state(page), accepted);
    await page.evaluate(() => window.__fitScheduler.restart()); await workerCount(page, 0);
    const next = await submit(page); estimated(await complete(page, next), [-3, 5]);
    const newer = await state(page); await page.evaluate(() => window.__fitScheduler.replay()); assert.deepEqual(await state(page), newer);
    assert.equal(await page.evaluate(() => window.__fitScheduler.records.length), 2);
  });
  await t.test('watchdog hard terminate, replay latest, main-thread responsiveness та незалежна interactive lane', async t => {
    const page = await open(t, 'hang-once');
    await page.evaluate(() => window.__fitScheduler.interactive(2));
    let interactive = await page.evaluate(() => window.__fitScheduler.interactiveResult());
    assert.equal(interactive.publication.result.value.rows[1].result.value.value, 11);
    const first = await submit(page); await page.waitForFunction(() => window.__fitScheduler.started.length === 1);
    const retired = page.workers().find(w => w.url().includes('adversarial'));
    assert.ok(retired);
    const r = fitRequest('f(x)', 'latest'); r.snapshot.rows = [{ id: 'a', source: 'a=5' }, { id: 'f', source: 'f(t)=a*t+1' }]; r.mathRevision++;
    const latest = await submit(page, r);
    await page.locator('#heartbeat').click(); assert.equal(await page.locator('#clicks').textContent(), '1');
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await page.evaluate(() => window.__fitScheduler.interactive(5));
    interactive = await page.evaluate(() => window.__fitScheduler.interactiveResult());
    assert.equal(interactive.publication.result.value.rows[1].result.value.value, 14);
    const p = estimated(await complete(page, latest), [-9, 11]);
    assert.equal((await complete(page, first)).status, 'superseded'); assert.deepEqual(p.snapshot, r.snapshot);
    await workerCount(page, 2); assert.ok(!page.workers().includes(retired));
    assert.deepEqual(await page.evaluate(() => window.__fitScheduler.interactiveState().publication), interactive.publication);
    const records = await page.evaluate(() => window.__fitScheduler.records); assert.equal(records.length, 2);
    assert.ok(records[0].terminated && records[0].listeners === 0);
    assert.equal(records[1].requests.filter(r => r.type === 'fit-request').length, 1);
    assert.equal(records[1].requests.find(r => r.type === 'fit-request').requestId, latest);
    assert.deepEqual(await page.evaluate(() => window.__fitScheduler.publications), [latest]);
  });
  await t.test('bounded hang replay, error latch та explicit restart', async t => {
    const page = await open(t, 'hang-twice');
    const id = await submit(page); const failed = await complete(page, id);
    assert.equal(failed.status, 'error'); assert.equal(failed.failure.code, 'watchdog'); await workerCount(page, 0);
    assert.equal(await page.evaluate(() => window.__fitScheduler.records.length), 2);
    const refused = await complete(page, await submit(page)); assert.equal(refused.failure.code, 'recovery-required');
    await page.evaluate(() => window.__fitScheduler.restart());
    estimated(await complete(page, await submit(page)), [-3, 5]);
  });
  await t.test('справжні startup/error/malformed відмови та bounded recovery без підміни чисел', async t => {
    for (const mode of ['silent-once', 'error-once', 'malformed-once']) {
      const page = await open(t, mode);
      estimated(await complete(page, await submit(page)), [-3, 5]);
      const records = await page.evaluate(() => window.__fitScheduler.records); assert.equal(records.length, 2);
      assert.ok(records[0].terminated && records[0].listeners === 0);
      assert.equal(records[1].requests.filter(r => r.type === 'fit-request').length, 1);
      await workerCount(page, 1);
    }
  });
  await t.test('повторні cancel/restart/dispose, late callbacks і фактичне закриття Worker targets', async t => {
    const page = await open(t);
    for (let n = 0; n < 6; n++) {
      const r = fitRequest('x-x'); r.snapshot.accuracy.absoluteTolerance = 1e-30; r.snapshot.limits.sampling.maxChunkEvaluations = 1;
      const id = await submit(page, r);
      await page.waitForFunction(id => window.__fitScheduler.records.some(r => r.requests.some(m => m.type === 'fit-request' && m.requestId === id)), id);
      const action = ['cancel', 'restart', 'dispose'][n % 3];
      await page.evaluate(action => window.__fitScheduler[action](), action); await workerCount(page, 0);
      assert.equal((await complete(page, id)).status, { cancel: 'cancelled', restart: 'restarted', dispose: 'disposed' }[action]);
      const before = await state(page); await page.evaluate(() => window.__fitScheduler.replay()); await pause(30);
      assert.deepEqual(await state(page), before); await workerCount(page, 0);
      if (action === 'dispose') {
        assert.equal((await complete(page, await submit(page))).status, 'disposed');
        await page.evaluate(() => window.__fitScheduler.create());
      }
      estimated(await complete(page, await submit(page)), [-3, 5]);
    }
  });
});
