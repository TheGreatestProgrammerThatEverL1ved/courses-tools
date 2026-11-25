import assert from 'node:assert/strict';
import { test } from 'node:test';
import { completeReserveFamily, sameReserveBranches } from '../../src/plot/reserve-family.ts';
import type { SampledCurve } from '../../src/plot/sampling/contract.ts';
import { createNumericRenderer } from '../../src/plot/adapter.ts';
import { projectPreview } from '../../src/plot/preview.ts';

const viewport = { xMin: 0, xMax: 4, yMin: -1, yMax: 3, width: 400, height: 140 };
const curve: SampledCurve = {
  topology: 'path', status: 'sampled', tolerancePx: 0.5, gaps: [], diagnostics: [],
  stats: { vertices: 6, evaluations: 0, depth: 0, yields: 0, elapsedMs: 0 },
  segments: [[[0, 0], [2, 2]], [[0, 0], [4, 8]], [[2, 2], [4, 4]]],
  branchKeys: ['A', 'B', 'A'], elementIndices: [0, 1, 0], elementPositions: [0, 1, 0],
};

test('reserve family certifies full individual X coverage even with a shared origin point and offscreen Y', () => {
  assert.equal(completeReserveFamily(curve, viewport), true);
  assert.equal(completeReserveFamily({ ...curve, segments: [[[0, 0], [2, 2]], [[0, 0], [3, 6]], [[2, 2], [4, 4]]] }, viewport), false);
  assert.equal(completeReserveFamily({ ...curve, segments: [[[0, 0], [2, 2]], [[0, 0], [4, 8]], [[2, 3], [4, 5]]] }, viewport), false);
  assert.equal(completeReserveFamily({ ...curve, elementIndices: [0, 1, 2] }, viewport), false);
  assert.equal(completeReserveFamily({ ...curve, elementPositions: [0, 1, 2] }, viewport), false);
  assert.equal(completeReserveFamily({ ...curve, gaps: [{ xMin: 1, xMax: 2, reason: 'domain' }] }, viewport), false);
  assert.equal(sameReserveBranches(curve, { branchKeys: ['A'], elementIndices: [0], elementPositions: [0] }), false);
});

test('unstyled keyed paths do not join at a common endpoint in the renderer', () => {
  const rendered: [number[], number[]][] = [];
  const board = {
    create(_kind: string, points: [number[], number[]] | [number, number]) {
      rendered.push(points as [number[], number[]]);
      return { setAttribute() {} };
    },
    removeObject() {}, suspendUpdate() {}, unsuspendUpdate() {}, resizeContainer() {}, setBoundingBox() {},
  };
  const renderer = createNumericRenderer(board, () => {});
  renderer.render([[[0, 0], [4, 4]], [[0, 0], [4, 8]]], viewport,
    undefined, undefined, true, { topology: 'path', branchKeys: ['A', 'B'] });
  assert.deepEqual(rendered, [[[0, 4, NaN, 0, 4], [0, 4, NaN, 0, 8]]]);
  renderer.dispose();
});

test('reserve family clips each branch and its presentation metadata independently', () => {
  const shown = projectPreview({
    kind: 'curve', topology: 'path', partial: false, segments: curve.segments,
    branchKeys: curve.branchKeys, elementIndices: curve.elementIndices, elementPositions: curve.elementPositions,
    gaps: [], diagnostics: [],
    origin: { key: 'exact', source: 'family', requestId: 'reserve/1', sessionId: 'reserve/1', viewport, reserveFamily: true },
  }, { ...viewport, xMin: 1, xMax: 3, yMin: 1, yMax: 2.5 });
  assert.equal(shown.kind, 'curve');
  assert.deepEqual(shown.segments, [[[1, 1], [2, 2]], [[1, 2], [1.25, 2.5]], [[2, 2], [2.5, 2.5]]]);
  assert.deepEqual(shown.branchKeys, ['A', 'B', 'A']);
  assert.deepEqual(shown.elementIndices, [0, 1, 0]);
  assert.deepEqual(shown.elementPositions, [0, 1, 0]);
});
