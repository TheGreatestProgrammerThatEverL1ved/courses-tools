import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { diagnosed, fitDiagnosticDestination, installFitTrace, preserveFitFailure, FIT_DIAGNOSTIC_TIMEOUT_MS } from '../browser/fit-diagnostics.mjs';

test('failed wait is attempted once; one read, no release/retry, identical original error', async () => {
  const original = new Error('original wait timeout');
  let attempts = 0, reads = 0;
  const page = { async evaluate() { reads++; return { pending: true }; } };
  await assert.rejects(diagnosed(page, 'applied', () => { attempts++; throw original; }), error => error === original);
  assert.equal(attempts, 1); assert.equal(reads, 1);
  assert.equal(original.message, 'original wait timeout');
});

for (const fault of ['transport', 'write']) test(`diagnostic ${fault} failure preserves original wait error`, async () => {
  const original = new Error('original wait timeout');
  const page = { on() {}, async evaluate() { if (fault === 'transport') throw new Error('page closed'); return { pending: true }; } };
  fitDiagnosticDestination(page, '/unused');
  await assert.rejects(preserveFitFailure(page, 'applied', original, async () => { throw new Error('disk full'); }), error => error === original);
});

test('browser diagnostic read preserves held messages, session identity, snapshot and events', () => {
  let delivered = 0, now = 0;
  const held = Object.assign(() => { delivered++; }, { metadata: { requestId: 'r1' } });
  const snapshot = Object.freeze({ pending: 'intent-1', viewportRevision: 3 });
  const context = { performance: { now: () => ++now }, document: { querySelector: () => undefined, addEventListener() {} },
    addEventListener() {}, window: { __fitWire: { held: [held], records: [] } } };
  runInNewContext(`(${installFitTrace})();`, context);
  const trace = context.window.__fitTrace;
  trace.register(() => snapshot); trace.record('before');
  const first = trace.read(), second = trace.read();
  assert.equal(first.sessions[0], snapshot); assert.equal(second.sessions[0], snapshot);
  assert.equal(context.window.__fitWire.held[0], held); assert.equal(delivered, 0);
  assert.deepEqual(first.events, second.events); assert.equal(first.events.length, 1);
});

for (const operation of ['read', 'write']) test(`hung ${operation} is bounded by one diagnostic deadline and preserves original error`, async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const original = new Error('original timeout');
  let reads = 0, writes = 0, resumeRead;
  const page = { on() {}, async evaluate() {
    reads++;
    return operation === 'read' ? new Promise(resolve => { resumeRead = resolve; }) : { pending: true };
  } };
  fitDiagnosticDestination(page, '/unused');
  const failure = preserveFitFailure(page, 'applied', original, () => { writes++; return new Promise(() => {}); });
  const rejected = assert.rejects(failure, error => error === original);
  await Promise.resolve(); await Promise.resolve();
  t.mock.timers.tick(FIT_DIAGNOSTIC_TIMEOUT_MS);
  await rejected;
  assert.equal(reads, 1); assert.equal(writes, operation === 'read' ? 0 : 1);
  if (resumeRead) {
    resumeRead({ late: true }); await Promise.resolve(); await Promise.resolve();
    assert.equal(writes, 0, 'expired read cannot start a late write');
  }
  assert.equal(original.message, 'original timeout');
});

test('read and write share one total deadline; a late write failure does not replace original error', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const original = new Error('original timeout');
  let resumeRead, rejectWrite, signal;
  const page = { on() {}, evaluate: () => new Promise(resolve => { resumeRead = resolve; }) };
  fitDiagnosticDestination(page, '/unused');
  const rejected = assert.rejects(preserveFitFailure(page, 'recovery click', original, (_path, _json, options) => {
    signal = options.signal;
    return new Promise((_resolve, reject) => { rejectWrite = reject; });
  }), error => error === original);
  t.mock.timers.tick(FIT_DIAGNOSTIC_TIMEOUT_MS - 1);
  resumeRead({ pending: true }); await Promise.resolve(); await Promise.resolve();
  assert.equal(signal.aborted, false);
  t.mock.timers.tick(1); await rejected; assert.equal(signal.aborted, true);
  rejectWrite(new Error('late disk failure')); await Promise.resolve();
});
