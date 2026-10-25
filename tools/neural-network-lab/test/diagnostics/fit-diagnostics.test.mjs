import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { diagnosed, fitDiagnosticDestination, installFitTrace, preserveFitFailure } from '../browser/fit-diagnostics.mjs';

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
  const context = { performance: { now: () => ++now }, document: { querySelector: () => undefined },
    addEventListener() {}, window: { __fitWire: { held: [held], records: [] } } };
  runInNewContext(`(${installFitTrace})();`, context);
  const trace = context.window.__fitTrace;
  trace.register(() => snapshot); trace.record('before');
  const first = trace.read(), second = trace.read();
  assert.equal(first.sessions[0], snapshot); assert.equal(second.sessions[0], snapshot);
  assert.equal(context.window.__fitWire.held[0], held); assert.equal(delivered, 0);
  assert.deepEqual(first.events, second.events); assert.equal(first.events.length, 1);
});
