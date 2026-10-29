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
import { samplingDiagnosticsPlugin } from './sampling-diagnostics.mjs';
import { peakCases, peakError } from '../fixtures/sampling-peaks.ts';
import { powerCases, powerForms, powerError } from '../fixtures/sampling-power.ts';

const viewport = { xMin: -2, xMax: 2, yMin: -2, yMax: 5, width: 800, height: 600 };
const versions = (mathRevision = 0, documentEpoch = 1, viewportRevision = 0) => ({ documentEpoch, mathRevision, inputRevision: 0, viewportRevision });
const snapshot = (source = 'f(x)', view = viewport, budget) => ({ rows: [{ id: 'a', source: 'a=2' }, { id: 'fn', source: 'f(t)=t^2+a' }],
  plot: { curves: [{ id: 'curve', source }], viewport: view, ...(budget ? { budget } : {}) } });
const submit = (page, input = snapshot(), v = versions()) => page.evaluate(({ input, v }) => window.__compute.submit(input, v), { input, v });
const completion = (page, id) => page.evaluate(id => window.__compute.completions[id], id);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function workers(page, expected) {
  for (let n = 0; n < 200 && page.workers().length !== expected; n++) await pause(25);
  assert.equal(page.workers().length, expected);
}
function geometry(done, source = 'f(x)') {
  assert.equal(done.status, 'current', JSON.stringify(done));
  assert.equal(done.publication.result.ok, true);
  const g = done.publication.geometry;
  assert.equal(g.curves[0].source, source);
  assert.equal(g.curves[0].result.ok, true);
  assert.ok(g.curves[0].result.value.stats.evaluations > 0);
  return g.curves[0].result.value;
}

test('E2.7b: справжній browser module Worker, геометрія та lifecycle', { timeout: 90000 }, async t => {
  const temporary = await mkdtemp(join(tmpdir(), 'nnlab-sampling-'));
  let server, browser;
  const evidence = { workerGraphs: [], scenarios: [], primaryFailures: [], node: process.version, chrome: '' };
  t.after(async () => {
    try {
      await browser?.close();
      if (process.env.NNLAB_ARTIFACTS) {
        await mkdir(resolve(process.env.NNLAB_ARTIFACTS), { recursive: true });
        await writeFile(join(resolve(process.env.NNLAB_ARTIFACTS), 'sampling-browser.json'), JSON.stringify(evidence, null, 2));
      }
    } finally {
      server?.closeAllConnections(); if (server?.listening) await new Promise(resolve => server.close(resolve));
      await rm(temporary, { recursive: true, force: true });
    }
  });
  await build({ ...config, worker: { ...config.worker, plugins: () => [samplingDiagnosticsPlugin(graph => evidence.workerGraphs.push(graph))] }, configFile: false, root: resolve(import.meta.dirname, 'scheduler-fixture'), logLevel: 'warn',
    build: { ...config.build, outDir: join(temporary, 'fixture/dist'), emptyOutDir: true } });
  server = await createToolServer({ tool: 'fixture', toolsDirectory: temporary });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ executablePath: process.env.NNLAB_CHROMIUM || '/opt/google/chrome/chrome', headless: true, timeout: 15000 });
  evidence.chrome = browser.version();
  async function open(t, mode = 'production', options = {}) {
    const page = await browser.newPage(); page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => assert.equal(new URL(request.url()).origin, origin));
    t.after(async () => {
      try {
        await page.evaluate(() => window.__compute.dispose()); await workers(page, 0);
        const report = await page.evaluate(() => ({ records: window.__compute.records, publications: window.__compute.publications }));
        assert.ok(report.records.every(record => record.terminated && record.listeners === 0));
        evidence.scenarios.push({ name: t.name, ...report });
      } finally { await page.close(); }
      assert.deepEqual(errors, []);
    });
    await page.goto(origin); await page.evaluate(({ mode, options }) => window.__compute.create(mode, options), { mode, options });
    return page;
  }

  for (const kind of ['sigmoid', 'relu']) await t.test(`refinement: ${kind} peak у production module Worker`, async t => {
    const page = await open(t);
    let revision = 0;
    for (const fixture of peakCases.filter(f => f.name.startsWith(kind))) {
      const input = snapshot(fixture.source, fixture.viewport), v = versions(++revision);
      let requestId, done, timing, diagnosticError;
      try {
        requestId = await submit(page, input, v);
        done = await completion(page, requestId);
        try {
          timing = await page.evaluate(requestId => window.__compute.records.flatMap(r => r.diagnostics)
            .find(d => d.request.requestId === requestId), requestId);
        } catch (error) { diagnosticError = String(error); }
        const g = geometry(done, fixture.source);
        const maxErrorPx = peakError(g, fixture);
        assert.equal(g.status, 'sampled'); assert.deepEqual(g.gaps, []);
        assert.deepEqual(done.publication.geometry.viewport, fixture.viewport);
        if (fixture.name === 'sigmoid peak 0') {
          assert.ok(timing, 'authoritative Worker timing must arrive before result');
          assert.equal(timing.request.sessionId, done.publication.sessionId);
          assert.equal(timing.request.documentEpoch, v.documentEpoch);
          assert.equal(timing.request.mathRevision, v.mathRevision);
          assert.equal(timing.request.inputRevision, v.inputRevision);
          assert.equal(timing.request.viewportRevision, v.viewportRevision);
        }
        if (timing) {
          assert.equal(timing.meter.maxTimeMs, done.publication.geometry.limits.maxTimeMs);
          assert.equal(timing.yields.returned, g.stats.yields);
          assert.equal(timing.yields.requested, timing.yields.returned);
          assert.equal(timing.droppedPhases, 0);
          const phase = Object.fromEntries(timing.phases.map(p => [p.phase, p.at]));
          for (const key of ['shared-meter-start', 'document-start', 'document-end', 'preparation-start', 'preparation-end', 'sampling-start', 'sampling-end', 'request-end'])
            assert.ok(Number.isFinite(phase[key]), `missing timing phase ${key}`);
          assert.equal(phase['shared-meter-start'], timing.meter.start);
          assert.ok(phase['sampling-start'] >= phase['preparation-end']);
        }
        evidence.scenarios.push({ name: fixture.name, maxErrorPx, stats: g.stats, timing, completion: done });
      } catch (error) {
        // Capture the exact completion and primary assertion before after-hooks
        // dispose the Worker/page. No new request, delivery, retry or budget.
        const failure = { capturedAt: new Date().toISOString(), scenario: t.name, fixture: fixture.name,
          request: { requestId, ...v, snapshot: input }, completion: done, timing, diagnosticError,
          error: { name: error.name, message: error.message, stack: error.stack, code: error.code,
            actual: error.actual, expected: error.expected, operator: error.operator } };
        try {
          failure.workerEvidence = await page.evaluate(() => window.__compute.records.map(r => ({
            diagnostics: r.diagnostics, requests: r.requests.filter(m => m.type === 'evaluate').slice(0, 1) })));
        } catch (diagnosticError) { failure.diagnosticError = String(diagnosticError); }
        evidence.primaryFailures.push(failure);
        if (process.env.NNLAB_ARTIFACTS) {
          try {
            await mkdir(resolve(process.env.NNLAB_ARTIFACTS), { recursive: true });
            await writeFile(join(resolve(process.env.NNLAB_ARTIFACTS), 'sampling-primary-failure.json'),
              JSON.stringify(evidence.primaryFailures, null, 2));
          } catch (diagnosticError) { failure.diagnosticError = String(diagnosticError); }
        }
        throw error; // A diagnostic failure must never replace the primary error.
      }
    }
    assert.equal(page.workers().length, 1);
    assert.equal(await page.workers()[0].evaluate(() => self instanceof DedicatedWorkerGlobalScope), true);
  });

  await t.test('E2.8a: default module Worker, scalar/function контекст точки та оновлення визначення', async t => {
    const page = await open(t, 'default');
    const make = a => ({ rows: [{ id: 'a', source: `a=${a}` }, { id: 'f', source: 'f(t)=t^2' }],
      plot: { curves: [{ id: 'p', source: '(a,f(a))' }], viewport } });
    const first = await completion(page, await submit(page, make(2), versions(1)));
    assert.equal(first.status, 'current');
    assert.deepEqual(first.publication.geometry.curves[0], { id: 'p', source: '(a,f(a))', result: { ok: true, value: { kind: 'point', coordinates: [2, 4] } } });
    const second = await completion(page, await submit(page, make(3), versions(2)));
    assert.equal(second.status, 'current');
    assert.deepEqual(second.publication.geometry.curves[0].result.value, { kind: 'point', coordinates: [3, 9] });
    assert.deepEqual(first.publication.geometry.curves[0].result.value.coordinates, [2, 4]);
    assert.equal(await page.evaluate(() => Object.isFrozen(window.__compute.state().publication.geometry.curves[0].result.value.coordinates)), true);
    assert.equal(await page.workers()[0].evaluate(() => self instanceof DedicatedWorkerGlobalScope), true);
    evidence.scenarios.push({ name: t.name, first, second });
  });

  for (const fixture of powerCases) for (const form of powerForms(fixture)) await t.test(`Power: ${fixture.name}, ${form.name}, visible geometry`, async t => {
    const page = await open(t);
    const input = { rows: [...form.rows, { id: 'point', source: form.source.replaceAll('x', '3') },
      { id: 'negative', source: form.source.replaceAll('x', '(-2)') }, { id: 'zero', source: form.source.replaceAll('x', '0') }],
      plot: { curves: [{ id: 'curve', source: form.source }], viewport: fixture.viewport } };
    const done = await completion(page, await submit(page, input));
    assert.equal(done.status, 'current');
    const point = done.publication.result.value.rows.find(row => row.id === 'point').result;
    assert.deepEqual(point, { ok: true, value: { kind: 'scalar', value: fixture.atThree } });
    const negative = done.publication.result.value.rows.find(row => row.id === 'negative').result;
    assert.deepEqual(negative, { ok: true, value: { kind: 'scalar', value: -2 } });
    const zero = done.publication.result.value.rows.find(row => row.id === 'zero').result;
    if (fixture.numeric > 0) assert.deepEqual(zero, { ok: true, value: { kind: 'scalar', value: 0 } });
    else { assert.equal(zero.ok, false); assert.equal(zero.diagnostic.reason, 'zero-to-zero'); }
    const g = geometry(done, form.source);
    const maxErrorPx = powerError(g, fixture);
    evidence.scenarios.push({ name: `${fixture.name}/${form.name}`, point, negative, zero, maxErrorPx, stats: g.stats });
    assert.equal(page.workers().length, 1);
    assert.equal(await page.workers()[0].evaluate(() => self instanceof DedicatedWorkerGlobalScope), true);
  });

  await t.test('числа, metadata, raw domain, immutable publication і наступне clone-повідомлення', async t => {
    const page = await open(t);
    const first = await completion(page, await submit(page));
    const curve = geometry(first);
    for (const segment of curve.segments) for (const [x, y] of segment) assert.ok(Math.abs(y - (x * x + 2)) < 1e-10);
    assert.ok(curve.stats.yields > 1);
    const worker = page.workers()[0];
    assert.deepEqual(await worker.evaluate(() => ({ dedicated: self instanceof DedicatedWorkerGlobalScope, dom: typeof document })),
      { dedicated: true, dom: 'undefined' });
    assert.equal(await page.evaluate(() => {
      const g = window.__compute.state().publication.geometry;
      return Object.isFrozen(g) && Object.isFrozen(g.curves[0].result.value.segments[0][0]);
    }), true);
    const hole = await completion(page, await submit(page, snapshot('(x-0.123456789)/(x-0.123456789)'), versions(1)));
    const sampled = geometry(hole, '(x-0.123456789)/(x-0.123456789)');
    assert.ok(sampled.gaps.some(gap => gap.xMin <= 0.123456789 && gap.xMax >= 0.123456789));
    assert.ok(sampled.segments.every(s => s.at(-1)[0] < 0.123456789 || s[0][0] > 0.123456789));
    assert.deepEqual(await page.evaluate(() => window.__compute.publications[0]), first.publication);
    assert.equal(page.workers()[0], worker);
    const scalar = await completion(page, await submit(page, { rows: [{ id: 'n', source: '2+3' }] }, versions(2)));
    assert.deepEqual(scalar.publication.result.value.rows[0].result, { ok: true, value: { kind: 'scalar', value: 5 } });
    assert.equal(scalar.publication.geometry, undefined);
  });

  await t.test('burst + formula/viewport/epoch заміна між порціями; cancel реально оброблено тим самим Worker', async t => {
    const page = await open(t, 'production', { watchdogMs: 5000 });
    const first = await submit(page, snapshot('x^2', { ...viewport, xMin: -10, xMax: 10, yMax: 100 }, { maxChunkEvaluations: 1 }));
    await page.waitForFunction(() => window.__compute.records[0]?.requests.some(r => r.type === 'evaluate'));
    await pause(30);
    assert.equal(await page.evaluate(() => window.__compute.records[0].responses.some(r => r.type === 'result')), false);
    await page.locator('#heartbeat').click();
    assert.equal(await page.locator('#clicks').textContent(), '1');
    assert.equal(await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))), true);
    const latestView = { ...viewport, xMin: 1, xMax: 3, width: 1200 };
    const ids = await page.evaluate(({ input, v }) => Array.from({ length: 100 }, (_, n) => window.__compute.submit(input, { ...v, mathRevision: n + 1 })),
      { input: snapshot('2x+1', latestView), v: versions(1, 2, 3) });
    assert.equal((await completion(page, first)).status, 'superseded');
    for (const id of ids.slice(0, -1)) assert.equal((await completion(page, id)).status, 'superseded');
    const last = await completion(page, ids.at(-1)); geometry(last, '2x+1');
    assert.deepEqual(last.publication.geometry.viewport, latestView);
    assert.deepEqual(last.publication.metadata, { ...versions(100, 2, 3), requestId: ids.at(-1) });
    const report = await page.evaluate(() => ({ records: window.__compute.records, publications: window.__compute.publications }));
    assert.equal(report.records.length, 1); assert.equal(report.records[0].terminated, false);
    assert.ok(report.records[0].responses.some(r => r.type === 'cancelled' && r.requestId === first));
    assert.equal(report.records[0].requests.filter(r => r.type === 'evaluate').length, 2);
    assert.equal(report.publications.length, 1);
  });

  await t.test('delayed/stale/duplicate geometry не замінює новий frame', async t => {
    const page = await open(t, 'delay', { watchdogMs: 5000 });
    const first = await submit(page); await page.waitForFunction(() => window.__compute.started.length === 1);
    const second = await submit(page, snapshot('2x+1'), versions(1, 2, 1));
    await page.evaluate(() => window.__compute.release());
    const next = await completion(page, second); geometry(next, '2x+1');
    await page.waitForFunction(id => window.__compute.records[0].responses.filter(r => r.type === 'result' && r.requestId === id).length === 3, first);
    assert.deepEqual(await page.evaluate(() => window.__compute.state().publication), next.publication);
    assert.equal((await completion(page, first)).status, 'superseded');
  });

  await t.test('cancel/dispose під час порцій; recovery і queued callbacks не оживляють geometry', async t => {
    const page = await open(t);
    const first = await submit(page, snapshot('x^2', viewport, { maxChunkEvaluations: 1 }));
    await page.waitForFunction(() => window.__compute.records[0]?.requests.some(r => r.type === 'evaluate'));
    await page.evaluate(() => window.__compute.cancel()); assert.equal((await completion(page, first)).status, 'cancelled');
    await workers(page, 0);
    geometry(await completion(page, await submit(page, snapshot('2x+1'), versions(1))), '2x+1');
    const next = await submit(page, snapshot('x^2', viewport, { maxChunkEvaluations: 1 }), versions(2));
    await page.evaluate(() => window.__compute.dispose()); assert.equal((await completion(page, next)).status, 'disposed');
    await page.evaluate(() => window.__compute.replayRetired());
    assert.equal(await page.evaluate(() => window.__compute.state().phase), 'disposed');
  });

  await t.test('синхронний hang: watchdog, main thread, bounded recovery з актуальною geometry', async t => {
    const page = await open(t, 'hang-once', { watchdogMs: 1000 });
    const first = await submit(page); await page.waitForFunction(() => window.__compute.started.length === 1);
    const latest = await submit(page, snapshot('2x+1'), versions(1, 2, 1));
    await page.locator('#heartbeat').click(); assert.equal(await page.locator('#clicks').textContent(), '1');
    assert.equal(await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(true)))), true);
    assert.equal(await page.evaluate(() => window.__compute.records[0].terminated), false);
    geometry(await completion(page, latest), '2x+1');
    assert.equal((await completion(page, first)).status, 'superseded');
    assert.equal(await page.evaluate(() => window.__compute.records.length), 2);
  });
});
