import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { chromium } from 'playwright';
import { servePhysical } from '../browser/serve-physical.mjs';
import { boundedRecorder, observeInput } from '../browser/physical-fixture/recorder.ts';

test('physical recorder: bounded retention and passive listener cleanup', () => {
  const r = boundedRecorder(3);
  for (let i = 0; i < 10000; i++) r.add(i);
  assert.deepEqual(r.entries, [0, 1, 2]); assert.equal(r.dropped, 9997);
  const listeners = new Map();
  const target = { addEventListener(type, fn, options) {
    assert.deepEqual(options, { capture: true, passive: true }); listeners.set(type, fn);
  }, removeEventListener(type, fn, capture) {
    assert.equal(fn, listeners.get(type)); assert.equal(capture, true); listeners.delete(type);
  } };
  const detach = observeInput(target, (event, prevented) => {
    assert.equal(prevented(), false); event.preventDefault(); assert.equal(prevented(), true);
  });
  listeners.get('wheel')(new Event('wheel', { cancelable: true }));
  detach(); assert.equal(listeners.size, 0);
});

test('physical harness plumbing: real Worker/geometry, bounded input, stop/save, local-only evidence', { timeout: 90000 }, async () => {
  const artifacts = await mkdtemp(join(tmpdir(), 'nnlab-physical-check-'));
  let h, browser;
  try {
    h = await servePhysical({ port: 0, artifacts });
    browser = await chromium.launch({ executablePath: process.env.NNLAB_CHROMIUM || '/opt/google/chrome/chrome', headless: true });
    const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.goto(h.origin);
    assert.match(await page.locator('#system').inputValue(), /Chrome/);
    for (const id of ['performer', 'device', 'system', 'zoom', 'scenario']) await page.locator(`#${id}`).fill('AUTOMATED HARNESS CHECK — NOT PHYSICAL');
    await page.locator('#point').click();
    await page.waitForFunction(() => document.querySelector('.plot-panel')?.dataset.phase === 'ready' && window.__plot.stats().points.length === 1);
    await page.locator('.plot-board').scrollIntoViewIfNeeded();
    // Start without a UI scroll; otherwise starting at the header could move the
    // board between the recorded initial state and the first input.
    await page.locator('#start').evaluate(el => el.click());
    const r = await page.locator('.plot-board').boundingBox();
    await page.mouse.move(r.x + r.width / 4, r.y + r.height / 4); await page.mouse.wheel(0, -300);
    await page.waitForFunction(() => window.__plot.store.getSnapshot().history.undoDepth === 1);
    await page.waitForFunction(() => document.querySelector('.plot-panel').dataset.phase === 'ready');
    // Exercise bounded passive observation; never call these physical input.
    await page.evaluate(() => { for (let i = 0; i < 1300; i++) window.dispatchEvent(new Event('scroll')); });
    await page.locator('#stop').evaluate(el => el.click());
    const before = await page.evaluate(() => window.__plot.store.getSnapshot());
    await page.mouse.wheel(0, -30);
    await page.locator('#notes').fill('Automated plumbing only; no physical result.');
    await page.locator('#save').click(); await page.locator('#record-status').filter({ hasText: 'Збережено локально:' }).waitFor();
    const files = await readdir(artifacts); assert.equal(files.length, 1);
    const report = JSON.parse(await readFile(join(artifacts, files[0]), 'utf8'));
    assert.equal(report.build, h.head); assert.ok(!('token' in report));
    assert.equal(report.events.length, 1200); assert.ok(report.dropped.events >= 100);
    assert.equal(report.final.history.undoDepth, 1); assert.equal(report.final.history.transactionActive, false);
    const wheel = report.events.find(e => e.type === 'wheel');
    assert.equal(wheel.defaultPrevented, true); assert.equal(wheel.mode, 0); assert.equal(wheel.dy, -300);
    const v = report.initial.viewport, factor = 2 ** (-300 / 600);
    const u = (wheel.x - wheel.before.rect.left) / wheel.before.rect.width;
    const w = 1 - (wheel.y - wheel.before.rect.top) / wheel.before.rect.height;
    const ax = v.xMin + u * (v.xMax - v.xMin), ay = v.yMin + w * (v.yMax - v.yMin);
    const expected = { xMin: ax + factor * (v.xMin - ax), xMax: ax + factor * (v.xMax - ax),
      yMin: ay + factor * (v.yMin - ay), yMax: ay + factor * (v.yMax - ay) };
    for (const key of Object.keys(expected)) assert.ok(Math.abs(report.final.viewport[key] - expected[key]) < 1e-10);
    assert.deepEqual(report.final.viewport, before.document.viewport);
    assert.equal(report.finalGeometry.points.length, 1); assert.equal(report.finalGeometry.labels[0].text, 'Фізична точка');
    assert.ok(report.states.some(s => s.history.transactionActive));
    assert.ok(report.environment.ua.includes('Chrome')); assert.equal(report.reason, 'operator');
    const denied = await fetch(`${h.origin}/__physical`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://elsewhere.invalid' }, body: '{}' });
    assert.equal(denied.status, 403);
    assert.equal((await fetch(`${h.origin}/../AGENTS.md`)).status, 404);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: '/tmp/nnlab-e29i-harness-narrow.png', fullPage: true });
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close(); await h?.close(); await rm(artifacts, { recursive: true, force: true });
  }
});
