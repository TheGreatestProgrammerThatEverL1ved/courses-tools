import assert from 'node:assert/strict';
import { test } from 'node:test';
import { projectPreview } from '../../src/plot/preview.ts';
import type { PlotPreview } from '../../src/plot/preview.ts';

test('certified reserve axis is clipped to the target before its screen transform', () => {
  const viewport = { xMin: -20, xMax: 20, yMin: -20, yMax: 20, width: 1902, height: 477 };
  const base: PlotPreview = {
    kind: 'curve', topology: 'path', segments: [[[0, -20], [0, 20]]], gaps: [], diagnostics: [], partial: false,
    origin: { key: 'exact', source: 'x=0', requestId: 'reserve/1', sessionId: 'reserve/1', viewport,
      certifiedAxisLine: { axis: 'x', value: 0 } },
  };
  const target = { ...viewport, yMin: -1e-305, yMax: 1e-305 };
  const scale = target.height / (target.yMax - target.yMin);
  assert.equal(Number.isFinite(scale), true);
  assert.equal(Number.isFinite(base.segments[0][1][1] * scale), false, 'wide origin ends would overflow');
  const shown = projectPreview(base, target);
  assert.equal(shown.kind, 'curve');
  assert.deepEqual(shown.segments, [[[0, target.yMin], [0, target.yMax]]]);
  const screenY = shown.segments[0].map(([, y]) => (target.yMax - y) * scale);
  assert.equal(screenY[1], 0);
  assert.ok(Math.abs(screenY[0] - target.height) < 1e-10);
  const offscreen = projectPreview(base, { ...target, xMin: 1, xMax: 2 });
  assert.equal(offscreen.kind, 'curve');
  assert.deepEqual(offscreen.segments, []);
});
