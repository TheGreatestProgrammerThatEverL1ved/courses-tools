import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { test } from 'node:test';
import { createSamplingTiming, TIMING_CAPS } from '../browser/scheduler-fixture/sampling-timing.ts';
import { samplingDiagnosticsPlugin } from '../browser/sampling-diagnostics.mjs';

const request = { type: 'evaluate', sessionId: 'session-7', requestId: '1/1', documentEpoch: 1, mathRevision: 1,
  inputRevision: 0, viewportRevision: 0, snapshot: { rows: [], plot: { curves: [{ id: 'curve',
    source: 'sigmoid(10000(x-0.10))-sigmoid(10000(x-0.12))' }] } } };

test('one authoritative identity; shared meter, stages, refusal and cooperative wall intervals on one clock', () => {
  let time = 5;
  const r = createSamplingTiming(() => time);
  r.begin({ ...request, requestId: '1/2' }); assert.equal(r.finish(), undefined);
  r.begin(request); time = 10;
  r.meter({ start: 8, limits: { maxTimeMs: 1500 } }); r.mark('document-start');
  time = 70; r.mark('document-end'); r.mark('preparation-start');
  time = 150; r.mark('preparation-end'); r.mark('sampling-start');
  const ticket = r.yieldRequest(); time = 1450; r.yieldReturn(ticket);
  time = 1510; r.refusal('domain-check', { start: 8, limits: { maxTimeMs: 1500 }, evaluations: 433, vertices: 103, intervals: 0 });
  time = 1511; r.refusal('later-check', { start: 8, limits: { maxTimeMs: 1500 } }); r.mark('sampling-end');
  const report = r.finish();
  assert.deepEqual(report.request, { sessionId: 'session-7', requestId: '1/1', documentEpoch: 1, mathRevision: 1, inputRevision: 0, viewportRevision: 0 });
  assert.deepEqual(report.meter, { start: 8, maxTimeMs: 1500 });
  assert.equal(report.refusal.sharedElapsedMs, 1502); assert.equal(report.refusal.location, 'domain-check');
  assert.equal(report.yields.totalWallMs, 1300); assert.equal(report.yields.maxWallMs, 1300);
  assert.deepEqual(report.yields.first[0], { index: 1, requestedAt: 150, returnedAt: 1450, wallMs: 1300 });
  assert.equal(report.phases.at(-1).phase, 'request-end'); assert.equal(report.phases.at(-1).at, 1511);
  r.begin(request); assert.equal(r.finish(), undefined, 'one report per Worker, no later identity collision');
  r.yieldReturn(ticket); assert.equal(report.yields.returned, 1, 'late callbacks do not mutate published report');
});

test('recorder bounds first/top yield samples and phases while retaining exact aggregate counts', () => {
  let time = 0, total = 0;
  const r = createSamplingTiming(() => time); r.begin(request);
  for (let i = 1; i <= 10000; i++) {
    const ticket = r.yieldRequest(); time += i % 101; total += i % 101; r.yieldReturn(ticket); r.mark('extra');
  }
  const report = r.finish();
  assert.equal(report.yields.requested, 10000); assert.equal(report.yields.returned, 10000);
  assert.equal(report.yields.totalWallMs, total); assert.equal(report.yields.maxWallMs, 100);
  assert.equal(report.yields.first.length, TIMING_CAPS.firstYields);
  assert.equal(report.yields.largest.length, TIMING_CAPS.largestYields);
  assert.ok(report.yields.largest.every(y => y.wallMs === 100));
  assert.equal(report.phases.length, TIMING_CAPS.phases); assert.ok(report.droppedPhases > 0);
});

test('fixture-only transforms parse and preserve original clocks, timer, budget and mathematical conditions', async () => {
  const plugin = samplingDiagnosticsPlugin();
  for (const path of ['workers/compute.worker.ts', 'workers/evaluate.ts', 'plot/sampling/explicit.ts']) {
    const source = await readFile(new URL(`../../src/${path}`, import.meta.url), 'utf8');
    const result = plugin.transform(source, `/tool/src/${path}`);
    assert.doesNotThrow(() => stripTypeScriptTypes(result.code));
    assert.equal((result.code.match(/performance\.now\(\)/g) ?? []).length, (source.match(/performance\.now\(\)/g) ?? []).length);
    if (path.endsWith('explicit.ts')) {
      assert.ok(result.code.includes('const yieldTask = () => new Promise<void>(resolve => setTimeout(resolve, 0));'));
      assert.equal((result.code.match(/await yieldTask\(\)/g) ?? []).length, 2);
      assert.equal((result.code.match(/samplingTiming\.yieldReturn/g) ?? []).length, 2);
      for (const condition of ['performance.now() - meter.start >= limits.maxTimeMs', 'performance.now() - meter.start >= meter.limits.maxTimeMs'])
        assert.ok(result.code.includes(condition));
    }
  }
  assert.equal(plugin.transform('untouched', '/tool/src/plot/touch-navigation.ts'), undefined);
  assert.throws(() => plugin.transform('changed upstream implementation', '/tool/src/workers/evaluate.ts'), /anchor changed/);
});
