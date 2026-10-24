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
import { fitCancel, fitRequest } from '../fixtures/fit.ts';
import { matchesFitRequest } from '../../src/workers/fit-protocol.ts';

const init = { type: 'fit-init', protocol: 1, purpose: 'fit', sessionId: 'fit-session' };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const send = (page, m) => page.evaluate(m => window.__fit.send(m), m);
const messages = page => page.evaluate(() => window.__fit.records.at(-1).messages);
async function response(page, type, id) {
  await page.waitForFunction(({ type, id }) => window.__fit.records.at(-1).messages.some(m => m.type === type && (!id || m.requestId === id)), { type, id });
  return (await messages(page)).find(m => m.type === type && (!id || m.requestId === id));
}
async function closed(page) {
  for (let n = 0; n < 200 && page.workers().length; n++) await pause(25);
  assert.equal(page.workers().length, 0);
}

test('f.1: production module fit Worker без scheduler/UI integration', { timeout: 90000 }, async t => {
  const temporary = await mkdtemp(join(tmpdir(), 'nnlab-fit-worker-'));
  let server, browser;
  const evidence = { node: process.version, chrome: '', scenarios: [] };
  t.after(async () => {
    try {
      await browser?.close();
      if (process.env.NNLAB_ARTIFACTS) {
        await mkdir(resolve(process.env.NNLAB_ARTIFACTS), { recursive: true });
        await writeFile(join(resolve(process.env.NNLAB_ARTIFACTS), 'fit-worker-browser.json'), JSON.stringify(evidence, null, 2));
      }
    } finally {
      server?.closeAllConnections(); if (server?.listening) await new Promise(resolve => server.close(resolve));
      await rm(temporary, { recursive: true, force: true });
    }
  });
  await build({ ...config, configFile: false, root: resolve(import.meta.dirname, 'fit-worker-fixture'), logLevel: 'warn',
    build: { ...config.build, outDir: join(temporary, 'fixture/dist'), emptyOutDir: true } });
  server = await createToolServer({ tool: 'fixture', toolsDirectory: temporary });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ executablePath: process.env.NNLAB_CHROMIUM || '/opt/google/chrome/chrome', headless: true, timeout: 15000 });
  evidence.chrome = browser.version();
  async function open(t) {
    const page = await browser.newPage(); page.setDefaultTimeout(10000);
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    page.on('request', r => assert.equal(new URL(r.url()).origin, origin));
    t.after(async () => {
      try {
        await page.evaluate(() => window.__fit.dispose()); await closed(page);
        const records = await page.evaluate(() => window.__fit.records);
        assert.ok(records.every(r => r.terminated && r.listeners === 0 && r.errors === 0 && r.valid));
        evidence.scenarios.push({ name: t.name, records });
      } finally { await page.close(); }
      assert.deepEqual(errors, []);
    });
    await page.goto(origin); await page.evaluate(() => window.__fit.create());
    await send(page, init); await response(page, 'fit-ready'); return page;
  }
  await t.test('числа, raw domain, authoritative snapshot, контекст і singleton', async t => {
    const page = await open(t); let count = 0;
    for (const [source, expected, basis] of [['2x+1', [-3, 5]], ['x^2', [0, 4]], ['7', [7, 7], 'independent-of-x'],
      ['f(x)', [-3, 5]], ['\\sqrt{x}', [0, 0], 'singleton-domain'], ['10^{-12}x', [-2e-12, 2e-12]]]) {
      const r = fitRequest(source, `numeric-${++count}`);
      if (source === 'f(x)') r.snapshot.rows = [{ id: 'a', source: 'a=2' }, { id: 'f', source: 'f(t)=a*t+1' }];
      if (basis === 'singleton-domain') r.snapshot.viewport.xMax = r.snapshot.interval.xMax = 0;
      const original = structuredClone(r);
      await page.evaluate(r => { window.__fit.send(r); r.snapshot.curve.source = 'q'; r.snapshot.viewport.yMax = 999; }, r);
      const m = await response(page, 'fit-result', r.requestId);
      assert.ok(matchesFitRequest(m, original)); assert.equal(m.result.status, 'estimated', JSON.stringify(m));
      assert.equal(m.singleton?.basis, basis);
      assert.ok(m.result.bounds[0] <= expected[0] && m.result.bounds[1] >= expected[1]);
      assert.ok(m.result.bounds[1] - m.result.bounds[0] <= expected[1] - expected[0] + 0.2);
      assert.deepEqual(m.result.sampleBounds, expected);
      assert.ok(m.result.probes.every(([x, y]) => source !== 'x^2' || Math.abs(y - x*x) < 1e-12));
    }
    assert.deepEqual(await page.workers()[0].evaluate(() => ({ dedicated: self instanceof DedicatedWorkerGlobalScope, dom: typeof document })),
      { dedicated: true, dom: 'undefined' });
    assert.equal(page.workers().length, 1);
  });
  await t.test('preparation failures, empty та незмінні lowered budgets', async t => {
    const page = await open(t); let count = 0;
    for (const source of ['q+x', 'x+', '(2,4)']) {
      const r = fitRequest(source, `failure-${++count}`); await send(page, r);
      const m = await response(page, 'fit-result', r.requestId); assert.ok(matchesFitRequest(m, r));
      assert.equal(m.result.status, 'preparation-failed');
    }
    const empty = fitRequest('\\sqrt{x}', 'empty'); empty.snapshot.viewport.xMax = empty.snapshot.interval.xMax = -1;
    await send(page, empty); assert.equal((await response(page, 'fit-result', empty.requestId)).result.status, 'empty-domain');
    for (const key of ['maxEvaluations', 'maxVertices', 'maxIntervals', 'maxDepth', 'maxTimeMs']) {
      const r = fitRequest('x-x', key); r.snapshot.accuracy.absoluteTolerance = 1e-30; r.snapshot.limits.sampling[key] = 1;
      await send(page, r); const m = await response(page, 'fit-result', r.requestId);
      assert.ok(matchesFitRequest(m, r)); assert.ok(['budget-exhausted', 'preparation-failed'].includes(m.result.status), JSON.stringify(m));
      if (key !== 'maxTimeMs') assert.equal(m.result.status, 'budget-exhausted');
    }
  });
  await t.test('busy/foreign/malformed повідомлення, cancel під час роботи, main thread і наступний request', async t => {
    const page = await open(t);
    const r = fitRequest('x-x', 'active'); r.snapshot.accuracy.absoluteTolerance = 1e-30;
    r.snapshot.limits.sampling.maxChunkEvaluations = 1;
    await send(page, r);
    // Worker executes preparation and actual estimator chunks before cancellation.
    await pause(80);
    assert.equal((await messages(page)).some(m => m.requestId === r.requestId), false);
    for (const key of ['sessionId', 'requestId', 'intentId', 'documentEpoch', 'mathRevision', 'inputRevision', 'viewportRevision']) {
      const cancel = fitCancel(r); cancel[key] = typeof cancel[key] === 'string' ? `${cancel[key]}-other` : cancel[key] + 1;
      await send(page, cancel);
    }
    await send(page, { ...fitCancel(r), purpose: 'plot' }); await send(page, { ...init, extra: true });
    const burst = Array.from({ length: 30 }, (_, n) => fitRequest('2x+1', `busy-${n}`));
    await page.evaluate(burst => burst.forEach(m => window.__fit.send(m)), burst);
    await response(page, 'fit-task-fault', burst.at(-1).requestId);
    assert.equal((await messages(page)).filter(m => m.code === 'busy').length, burst.length);
    assert.equal((await messages(page)).some(m => m.requestId === r.requestId), false);
    await page.locator('#heartbeat').click(); assert.equal(await page.locator('#clicks').textContent(), '1');
    assert.equal(await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))), true);
    assert.equal((await messages(page)).some(m => m.requestId === r.requestId), false);
    await send(page, fitCancel(r)); await send(page, fitCancel(r));
    const ack = await response(page, 'fit-cancelled', r.requestId); assert.ok(matchesFitRequest(ack, r));
    const next = fitRequest('2x+1', 'after-cancel'); await send(page, next);
    const m = await response(page, 'fit-result', next.requestId); assert.ok(matchesFitRequest(m, next)); assert.equal(m.result.status, 'estimated');
    const all = await messages(page);
    assert.equal(all.filter(m => m.type === 'fit-cancelled').length, 1);
    assert.equal(all.filter(m => m.type === 'fit-result').length, 1);
    assert.ok(all.some(m => m.type === 'fit-fault' && m.code === 'protocol-error'));
    assert.equal(page.workers().length, 1);
  });
  await t.test('cleanup під час роботи й повторні справжні Worker targets', async t => {
    const page = await open(t);
    for (let n = 0; n < 5; n++) {
      const r = fitRequest('x-x', `cleanup-${n}`); r.snapshot.limits.sampling.maxChunkEvaluations = 1;
      await send(page, r); await pause(20); await page.evaluate(() => window.__fit.dispose()); await closed(page);
      await page.evaluate(() => window.__fit.create()); await send(page, init); await response(page, 'fit-ready');
    }
    const next = fitRequest('2x+1', 'last'); await send(page, next);
    assert.equal((await response(page, 'fit-result', next.requestId)).result.status, 'estimated');
  });
});
