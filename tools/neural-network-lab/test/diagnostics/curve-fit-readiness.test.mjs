import assert from 'node:assert/strict';
import test from 'node:test';
import { createReadinessDiagnostics } from '../browser/curve-fit-readiness.mjs';
import { FIT_DIAGNOSTIC_TIMEOUT_MS } from '../browser/fit-diagnostics.mjs';

test('g-ready captures the current case before cleanup and preserves the exact primary error', async () => {
  const order = [], evidence = {}, original = new Error('ready timeout');
  const state = { source: 'second source', phase: 'waiting', disposed: false };
  const page = { on() {}, async evaluate() { order.push('read'); return { ...state }; } };
  let captured;
  const d = createReadinessDiagnostics('/unused', evidence, async (_path, json) => {
    order.push('write'); captured = JSON.parse(json);
  });
  const child = { name: 'failure matrix' };
  d.attach(page, child); d.case(page, 'first source'); d.case(page, 'second source');
  let attempts = 0;
  await assert.rejects(d.scenario(child, () => d.ready(page, () => { attempts++; throw original; })), e => e === original);
  assert.deepEqual(captured.stage, { operation: 'g-ready', scenario: 'failure matrix', caseIndex: 1,
    requestedSource: 'second source', trigger: 'ready-failure' });
  assert.deepEqual(captured.diagnostic, state);
  assert.equal(captured.error.message, original.message);
  await d.cleanupPage(page,
    () => { order.push('dispose'); state.disposed = true; throw new Error('dispose error'); },
    () => { order.push('close'); throw new Error('page close error'); });
  await d.cleanupAll({}, () => { order.push('browser.close'); throw new Error('browser close error'); });
  assert.equal(attempts, 1);
  assert.deepEqual(order, ['read', 'write', 'dispose', 'close', 'browser.close']);
  assert.deepEqual(evidence.cleanupErrors.map(e => e.message), ['dispose error', 'page close error', 'browser close error']);
  assert.equal(original.message, 'ready timeout');
});

test('g parent cancellation waits for the single bounded read before close; late ready rejection keeps identity', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const evidence = {}, original = new Error('parent timeout'), controller = new AbortController();
  let rejectReady, resumeRead, reads = 0, writes = 0, closed = false;
  const page = { on() {}, evaluate() { reads++; return new Promise(resolve => { resumeRead = resolve; }); } };
  const d = createReadinessDiagnostics('/unused', evidence, async () => { writes++; });
  const child = { name: 'cancelled matrix', signal: controller.signal };
  d.attach(page, child); d.case(page, '1/x');
  const waiting = assert.rejects(d.ready(page, () => new Promise((_resolve, reject) => { rejectReady = reject; })), e => e === original);
  controller.abort(original);
  const cleanup = d.cleanupAll(child, () => { closed = true; });
  await Promise.resolve();
  assert.equal(reads, 1); assert.equal(closed, false);
  t.mock.timers.tick(FIT_DIAGNOSTIC_TIMEOUT_MS - 1); await Promise.resolve();
  assert.equal(closed, false);
  t.mock.timers.tick(1); await cleanup; assert.equal(closed, true);
  rejectReady(original); await waiting;
  resumeRead({ source: 'late state' }); await Promise.resolve(); await Promise.resolve();
  assert.equal(reads, 1); assert.equal(writes, 0);
  await d.cleanupPage(page, () => { throw new Error('closed page'); });
  assert.equal(evidence.cleanupErrors.at(-1).message, 'closed page');
});

test('g cleanup still reports failures when no primary error exists and attempts every action', async () => {
  const evidence = {}, first = new Error('cleanup assertion'), page = { on() {} };
  const d = createReadinessDiagnostics('/unused', evidence);
  d.attach(page, { name: 'passing scenario' });
  let closed = false;
  await assert.rejects(d.cleanupPage(page, () => { throw first; }, () => { closed = true; }), e => e === first);
  assert.equal(closed, true);
  assert.equal(evidence.cleanupErrors.length, 1);
});
