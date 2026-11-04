import {withPrimary} from '../fixtures/document.ts';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm, mkdir, writeFile, readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright';
import { build } from 'vite';
import config from '../../vite.config.ts';
import { createToolServer } from '../../../../server.mjs';
import { fitRequest } from '../fixtures/fit.ts';
import { fitDiagnosticsPlugin, installFitTrace } from './fit-diagnostics.mjs';
import { createReadinessDiagnostics, installReadinessWorkerTrace } from './curve-fit-readiness.mjs';
import { withMinifierCapture } from './minifier-capture.mjs';

const options = () => { const { accuracy, limits } = fitRequest().snapshot; return { accuracy, limits }; };
const snapshot = page => page.evaluate(() => window.__curveFit.snapshot());
const complete = (page, id) => page.evaluate(id => window.__curveFit.complete(id), id);
const start = (page, o = options()) => page.evaluate(o => window.__curveFit.start(o), o);
async function workersGone(page) {
  for (let n = 0; n < 200 && page.workers().length; n++) await new Promise(resolve => setTimeout(resolve, 25));
  assert.equal(page.workers().length, 0);
}

test('g: справжні store/session/fit Worker, execution-time fences та atomic history без продуктового UI', { timeout: 90000 }, async t => {
  const temporary = await mkdtemp(join(tmpdir(), 'nnlab-curve-fit-session-'));
  let browser, server;
  const evidence = { node: process.version, chrome: '', scenarios: [] };
  const artifacts = join(process.env.NNLAB_ARTIFACTS ? resolve(process.env.NNLAB_ARTIFACTS)
    : await mkdtemp(join(tmpdir(), 'nnlab-g-readiness-')), 'curve-fit-session');
  await mkdir(artifacts, { recursive: true });
  const diagnostics = createReadinessDiagnostics(artifacts, evidence);
  const ready = (page, action) => diagnostics.ready(page, action);
  const scenario = (name, body) => t.test(name, child => diagnostics.scenario(child, body));
  t.after(() => diagnostics.cleanupAll(t,
    () => browser?.close(),
    async () => { server?.closeAllConnections(); if (server?.listening) await new Promise(resolve => server.close(resolve)); },
    () => rm(temporary, { recursive: true, force: true }),
    async () => {
      if (process.env.NNLAB_ARTIFACTS) {
        const directory = resolve(process.env.NNLAB_ARTIFACTS); await mkdir(directory, { recursive: true });
        await writeFile(join(directory, 'curve-fit-session-browser.json'), JSON.stringify(evidence, null, 2));
      }
    }));
  await build(withMinifierCapture({ ...config, plugins: [...config.plugins, fitDiagnosticsPlugin({ readiness: true })],
    configFile: false, root: resolve(import.meta.dirname, 'curve-fit-session-fixture'), logLevel: 'warn',
    build: { ...config.build, outDir: join(temporary, 'fixture/dist'), emptyOutDir: true } }));
  server = await createToolServer({ tool: 'fixture', toolsDirectory: temporary });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ executablePath: process.env.NNLAB_CHROMIUM || '/opt/google/chrome/chrome', headless: true, timeout: 15000 });
  evidence.chrome = browser.version();
  async function open(t) {
    const page = await browser.newPage({ viewport: { width: 1100, height: 800 } }); page.setDefaultTimeout(10000);
    diagnostics.attach(page, t);
    await page.addInitScript({ content: `(${installFitTrace})();\n(${installReadinessWorkerTrace})();` });
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    page.on('request', r => assert.equal(new URL(r.url()).origin, origin));
    t.after(() => diagnostics.cleanupPage(page,
      async () => {
        await page.evaluate(() => window.__curveFit.dispose()); await workersGone(page);
        const records = await page.evaluate(() => window.__curveFit.records);
        assert.ok(records.every(r => r.terminated && r.listeners === 0));
        evidence.scenarios.push({ name: t.name, records });
        assert.deepEqual(errors, []);
      }, () => page.close()));
    await page.goto(origin); return page;
  }
  async function create(page, source = '2x+1', viewport, hold = false) {
    diagnostics.case(page, source);
    await page.evaluate(({ source, viewport, hold }) => window.__curveFit.create(source, viewport, hold), { source, viewport, hold });
    await ready(page);
  }
  await scenario('незалежні числа offscreen/range/singleton/domain/tiny; X незмінний', async t => {
    const page = await open(t);
    for (const [source, xMax, expected, tolerance] of [
      ['2x+1', 2, [-3.4, 5.4], 1e-12], ['x^2', 2, [-0.2, 4.2], 0.11], ['3', 2, [2.45, 3.55], 0],
      ['\\sqrt{x}', 0, [-0.55, 0.55], 0], ['10^{-12}x', 2, [-2.2e-12, 2.2e-12], 1e-25],
      ['\\operatorname{sigmoid}(x)', 2, [0.08112321422432929, 0.9188767857756707], 0.11],
    ]) {
      await create(page, source, { xMin: -2, xMax, yMin: 100, yMax: 200 });
      const before = await snapshot(page); const result = await complete(page, await start(page)); assert.equal(result.status, 'applied', JSON.stringify(result));
      const after = await snapshot(page), v = after.document.viewport;
      assert.equal(v.xMin, -2); assert.equal(v.xMax, xMax);
      assert.ok(Math.abs(v.yMin - expected[0]) <= tolerance, source); assert.ok(Math.abs(v.yMax - expected[1]) <= tolerance, source);
      assert.deepEqual(after.document, { ...before.document, viewport: v });
      assert.deepEqual(after.versions, { ...before.versions, viewportRevision: before.versions.viewportRevision + 1 });
      assert.deepEqual(after.history, { undoDepth: 1, redoDepth: 0, transactionActive: false });
    }
    const records = await page.evaluate(() => window.__curveFit.records);
    assert.ok(records.every(r => r.results.length === 1));
    assert.deepEqual(records[0].results[0].result.sampleBounds, [-3, 5]);
    assert.equal(records[2].results[0].singleton.basis, 'independent-of-x'); assert.equal(records[3].results[0].singleton.basis, 'singleton-domain');
    assert.equal(records[4].results[0].singleton, undefined);
  });
  await scenario('одна history-зміна, точні undo/redo, no-op з redo і MathLive-owned source', async t => {
    const page = await open(t); await create(page);
    const before = await snapshot(page); assert.equal((await complete(page, await start(page))).status, 'applied'); await ready(page);
    const fitted = await snapshot(page), publication = await page.evaluate(() => window.__curveFit.publication());
    await page.evaluate(() => { window.__curveFit.label(); window.__curveFit.undo(); }); const redo = await snapshot(page);
    assert.equal(redo.history.redoDepth, 1);
    assert.equal((await complete(page, await start(page))).status, 'no-op'); assert.deepEqual(await snapshot(page), redo);
    assert.deepEqual(await page.evaluate(() => window.__curveFit.publication()), publication);
    await page.evaluate(() => window.__curveFit.redo()); assert.equal((await snapshot(page)).document.items.find(i => i.kind === 'math').pointLabel.text, 'keep');
    await page.evaluate(() => { window.__curveFit.undo(); window.__curveFit.source('x^2'); window.__curveFit.undo(); });
    assert.deepEqual((await snapshot(page)).document, withPrimary(before.document, {source:'x^2'}));
    await page.evaluate(() => window.__curveFit.redo()); assert.deepEqual((await snapshot(page)).document, withPrimary(fitted.document, {source:'x^2'}));
  });
  await scenario('негайні source/versions/extent/publication/visibility/transaction/epoch/retry fences до coalesced submit', async t => {
    const page = await open(t);
    for (const action of ['source-return', 'math', 'input', 'viewport-return', 'resize-return', 'hidden-return', 'transaction', 'replace', 'publication', 'restart', 'retry', 'lock-return']) {
      await create(page, '2x+1', undefined, true); const id = await start(page);
      await page.waitForFunction(() => window.__curveFit.records.at(-1).results.length === 1);
      const result = await page.evaluate(action => {
        const a = window.__curveFit; a.action(action);
        return { terminated: a.records.at(-1).terminated, state: a.state(), snapshot: a.snapshot() };
      }, action);
      assert.equal(result.terminated, true, action); assert.notEqual(result.state.status, 'pending', action);
      assert.equal((await complete(page, id)).status, 'cancelled', action);
      await page.evaluate(() => { window.__curveFit.release(); window.__curveFit.duplicate(); });
      assert.deepEqual(await snapshot(page), result.snapshot, action);
    }
  });
  await scenario('E2.9e: lock скасовує held fit негайно; direct command, unlock і duplicate не відновлюють intent', async t => {
    const page = await open(t); await create(page, '2x+1', undefined, true);
    const before = await snapshot(page), id = await start(page);
    await page.waitForFunction(() => window.__curveFit.records.at(-1).results.length === 1);
    await page.evaluate(() => window.__curveFit.lock(true));
    const cancelled = await page.evaluate(() => ({ state: window.__curveFit.state(), records: window.__curveFit.records }));
    assert.equal(cancelled.state.status, 'cancelled'); assert.equal(cancelled.records.at(-1).terminated, true);
    assert.equal(cancelled.records.at(-1).listeners, 0);
    assert.equal((await complete(page, id)).status, 'cancelled');
    assert.equal((await complete(page, await start(page))).status, 'unavailable');
    assert.deepEqual(await snapshot(page), before);
    await page.evaluate(() => { window.__curveFit.lock(false); window.__curveFit.release(); window.__curveFit.duplicate(); });
    assert.deepEqual(await snapshot(page), before);
    assert.equal(await page.evaluate(() => window.__curveFit.records.length), 1);
    assert.equal(await page.evaluate(() => window.__curveFit.canFit()), true);
    assert.equal((await complete(page, await start(page))).status, 'applied');
    assert.equal((await snapshot(page)).history.undoDepth, 1);
  });
  await scenario('фактичний DOM extent до ResizeObserver та збереження accepted геометрії під час pending', async t => {
    const page = await open(t); await create(page, '2x+1', undefined, true);
    const before = await snapshot(page), publication = await page.evaluate(() => window.__curveFit.publication());
    const id = await start(page); await page.waitForFunction(() => window.__curveFit.records.at(-1).results.length === 1);
    assert.deepEqual(await snapshot(page), before); assert.deepEqual(await page.evaluate(() => window.__curveFit.publication()), publication);
    await page.locator('#heartbeat').click(); assert.equal(await page.locator('#clicks').textContent(), '1');
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const count = await page.evaluate(() => window.__curveFit.displays.length);
    await page.evaluate(() => window.__curveFit.label()); assert.equal((await snapshot(page)).history.transactionActive, false);
    assert.equal(await page.evaluate(() => window.__curveFit.displays.at(-1).curve.segments.length), 0);
    assert.equal(await page.evaluate(() => window.__curveFit.displays.length), count + 1);
    assert.deepEqual(await page.evaluate(() => window.__curveFit.publication()), publication);
    await page.evaluate(() => { window.__curveFit.resizeBeforeObserver(); window.__curveFit.release(); });
    assert.equal((await complete(page, id)).status, 'cancelled');
    assert.equal((await snapshot(page)).document.items.find(i => i.kind === 'math').pointLabel.text, 'keep');
    await create(page);
    const unavailable = await page.evaluate(o => {
      window.__curveFit.resizeBeforeObserver(); return window.__curveFit.complete(window.__curveFit.start(o));
    }, options()); assert.equal(unavailable.status, 'unavailable');
  });
  await scenario('partial/domain/empty/budget/numeric/preparation відмови без partial commit чи втрати redo', async t => {
    const page = await open(t);
    for (const [source, viewport, reason, customize] of [
      ['1/x', undefined, undefined],
      ['\\sqrt{x}', { xMin: -2, xMax: -1, yMin: -1, yMax: 1 }, 'empty-domain'],
      ['10^{17}', undefined, 'unrepresentable', o => { o.accuracy.absoluteTolerance = 10000; }],
      ['2x+1', undefined, 'budget-exhausted', o => { o.limits.sampling.maxEvaluations = 1; }],
      ['2x+1', undefined, 'preparation-failed', o => { o.limits.preparation.maxNodes = 1; }],
    ]) {
      await create(page, source, viewport);
      await page.evaluate(() => { window.__curveFit.label(); window.__curveFit.undo(); });
      const before = await snapshot(page), o = options(); customize?.(o);
      const result = await complete(page, await start(page, o)); assert.equal(result.status, 'failed', source);
      if (reason) assert.equal(result.reason, reason);
      assert.deepEqual(await snapshot(page), before); assert.equal(before.history.redoDepth, 1);
      assert.equal(await page.evaluate(() => window.__curveFit.canFit()), true);
    }
  });
  await scenario('duplicate result і повторні cancel/retry/dispose/remount без revival чи Worker leaks', async t => {
    const page = await open(t);
    await create(page); const id = await start(page); assert.equal((await complete(page, id)).status, 'applied');
    const after = await snapshot(page); await page.evaluate(() => window.__curveFit.duplicate()); assert.deepEqual(await snapshot(page), after);
    for (const action of ['cancel', 'retry', 'dispose', 'cancel', 'retry', 'dispose']) {
      await create(page, '2x+1', undefined, true); const pending = await start(page);
      await page.waitForFunction(() => window.__curveFit.records.at(-1).results.length === 1);
      await page.evaluate(action => window.__curveFit.action(action), action);
      assert.equal((await complete(page, pending)).status, 'cancelled'); const before = await snapshot(page);
      await page.evaluate(() => { window.__curveFit.release(); window.__curveFit.duplicate(); }); assert.deepEqual(await snapshot(page), before);
      if (action === 'dispose') await workersGone(page);
    }
    await page.evaluate(() => window.__curveFit.create('(2,4)'));
    await page.waitForFunction(() => window.__curveFit.point());
    assert.equal(await page.evaluate(() => window.__curveFit.canFit()), false);
  });
  await scenario('refinement: reentrant dispose у commit зберігає applied completion та terminal disposed', async t => {
    const page = await open(t); await create(page);
    const before = await snapshot(page);
    await page.evaluate(() => window.__curveFit.disposeOn('commit'));
    assert.equal((await complete(page, await start(page))).status, 'applied'); await workersGone(page);
    const after = await snapshot(page);
    assert.deepEqual(await page.evaluate(() => window.__curveFit.state()), { status: 'disposed' });
    assert.deepEqual(after.history, { undoDepth: 1, redoDepth: 0, transactionActive: false });
    assert.deepEqual(after.versions, { ...before.versions, viewportRevision: 1 });
    assert.ok(Math.abs(after.document.viewport.yMin + 3.4) < 1e-12);
    assert.ok(Math.abs(after.document.viewport.yMax - 5.4) < 1e-12);
    const displays = await page.evaluate(() => window.__curveFit.displays.length);
    await page.evaluate(() => { window.__curveFit.duplicate(); window.__curveFit.action('retry'); });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await page.evaluate(() => window.__curveFit.displays.length), displays);
    assert.deepEqual(await page.evaluate(() => window.__curveFit.state()), { status: 'disposed' });
    assert.deepEqual(await snapshot(page), after);
  });
  await scenario('refinement: cancelled listener dispose не відновлює display або Worker після source change', async t => {
    const page = await open(t); await create(page, '2x+1', undefined, true); const id = await start(page);
    await page.waitForFunction(() => window.__curveFit.records.at(-1).results.length === 1);
    const before = await snapshot(page), displays = await page.evaluate(() => window.__curveFit.displays.length);
    await page.evaluate(() => { window.__curveFit.disposeOn('cancelled'); window.__curveFit.source('x^2'); });
    assert.equal((await complete(page, id)).status, 'cancelled'); await workersGone(page);
    await page.evaluate(() => { window.__curveFit.release(); window.__curveFit.duplicate(); window.__curveFit.action('retry'); });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.deepEqual(await page.evaluate(() => window.__curveFit.state()), { status: 'disposed' });
    assert.equal(await page.evaluate(() => window.__curveFit.displays.length), displays);
    const after = await snapshot(page); assert.deepEqual(after.history, before.history);
    assert.deepEqual(after.document, withPrimary(before.document, {source:'x^2'}));
    await workersGone(page);
  });

  await scenario('g-ready diagnostic: controlled failure captures current source/publication before cleanup without dispatch', async t => {
    const page = await open(t);
    diagnostics.case(page, 'x+q');
    await page.evaluate(() => window.__curveFit.create('x+q'));
    await page.waitForFunction(() => window.__curveFit.displays.at(-1)?.phase === 'error');
    const before = await snapshot(page), files = new Set(await readdir(artifacts));
    await page.evaluate(() => { window.__gSaved = window.__curveFit.snapshot(); });
    const original = new Error('controlled g-ready failure, not a historical timeout');
    await assert.rejects(ready(page, () => { throw original; }), error => error === original);
    const added = (await readdir(artifacts)).filter(name => !files.has(name));
    assert.equal(added.length, 1);
    const captured = JSON.parse(await readFile(join(artifacts, added[0]), 'utf8'));
    assert.deepEqual(captured.stage, { operation: 'g-ready', scenario: t.name, caseIndex: 0,
      requestedSource: 'x+q', trigger: 'ready-failure' });
    assert.equal(captured.error.message, original.message);
    const session = captured.diagnostic.sessions.at(-1), r = session.readiness;
    assert.equal(session.target.source, 'x+q'); assert.deepEqual(session.target.versions, before.versions);
    assert.deepEqual(session.target.viewport, { ...before.document.viewport, width: 800, height: 600 });
    assert.deepEqual(captured.diagnostic.actualDOMExtent, { width: 800, height: 600 });
    assert.deepEqual(session.extent, { width: 800, height: 600 });
    assert.deepEqual(session.actualExtent, session.extent);
    assert.equal(session.display.phase, 'error'); assert.ok(session.display.message.length > 0);
    assert.equal(r.interactive.phase, 'current'); assert.ok(r.interactive.publication.sessionId);
    assert.ok(r.interactive.publication.metadata.requestId);
    assert.equal(r.interactive.publication.result.value.rows[0].source, 'x+q');
    assert.equal(r.interactive.publication.result.value.rows[0].result.diagnostic.code, 'unknown-symbol');
    assert.equal(r.canFit, false); assert.equal(r.checks.selectedCurve, false);
    assert.ok(r.blockedBy.includes('selectedCurve')); assert.equal(r.acceptedTarget, undefined);
    assert.equal(r.acceptedPublication.result.value.rows[0].result.ok, false); assert.equal(session.disposed, false);
    const events = captured.diagnostic.events;
    assert.ok(events.length <= 256 && events.every((e, i) => Number.isFinite(e.at) && (!i || e.at >= events[i - 1].at)));
    assert.ok(events.some(e => e.event === 'g-worker-message' && e.data.data.type === 'result'));
    assert.equal(events.filter(e => e.event === 'g-worker-post' && e.data.type === 'evaluate').length, 1);
    assert.ok(!events.some(e => e.event === 'g-dispose'));
    assert.equal(await page.evaluate(() => window.__gSaved === window.__curveFit.snapshot()), true);
    assert.deepEqual(await snapshot(page), before);
    assert.equal(await page.evaluate(() => window.__curveFit.records.length), 0, 'diagnostic cannot start fit');
    assert.deepEqual(await page.evaluate(() => JSON.parse(JSON.stringify(window.__fitTrace.read().events))), events);
    diagnostics.handled(page, original);
    evidence.scenarios.push({ name: t.name, kind: 'controlled-readiness-failure', source: 'x+q', caseIndex: 0,
      phase: session.display.phase, diagnostic: 'unknown-symbol', capturedBeforeCleanup: !session.disposed });
  });

});
