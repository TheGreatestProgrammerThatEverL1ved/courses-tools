import assert from 'node:assert/strict';
import type { PlotViewport, SampledCurve } from '../../src/plot/sampling/contract.ts';

const base: PlotViewport = { xMin: -2, xMax: 2, yMin: -0.1, yMax: 1.1, width: 800, height: 600 };
const placements = [
  { center: 0.11, scale: 10000, viewport: base },
  { center: 0.17321, scale: 40000, viewport: { ...base, width: 1100, height: 720 } },
  { center: -0.41713, scale: 2500, viewport: { ...base, xMin: -3, xMax: 1, yMin: -0.5, yMax: 2.5, height: 900 } },
  { center: 0.102371, scale: 1000000, viewport: { ...base, xMin: 0.1001, xMax: 0.1051, width: 1300 } },
];

// Independent expectations: tanh identity for sigmoid and direct parabola.
// Probe positions are chosen from the peak, never from sampler vertices.
export const peakCases = placements.flatMap(({ center, scale, viewport }, i) => {
  const left = center - 100 / scale, right = center + 100 / scale;
  const sigmoid = (x: number) => (Math.tanh(scale * (x - left) / 2) - Math.tanh(scale * (x - right) / 2)) / 2;
  const relu = (x: number) => Math.max(0, 1 - scale * (x - center) ** 2);
  return [
    { name: `sigmoid peak ${i}`, center, viewport, expected: sigmoid,
      source: i === 0 ? 'sigmoid(10000(x-0.10))-sigmoid(10000(x-0.12))'
        : `sigmoid(${scale}(x-(${left})))-sigmoid(${scale}(x-(${right})))`,
      probes: [center, ...[left, right].flatMap(edge => [-8, -3.7, -1.1, 0, 0.31, 1.7, 4.3, 8].map(z => edge + z / scale))] },
    { name: `relu peak ${i}`, center, viewport, expected: relu,
      source: i === 0 ? 'relu(1-10000(x-0.11)^2)' : `relu(1-${scale}(x-(${center}))^2)`,
      probes: [0, -1.1, -0.999, -0.91, -0.73, -0.37, 0.23, 0.61, 0.87, 0.999, 1.1].map(z => center + z / Math.sqrt(scale)) },
  ];
});

export function peakError(g: SampledCurve, fixture: typeof peakCases[number]) {
  const { expected, viewport, probes, name } = fixture;
  let maxError = 0;
  for (const x of probes) {
    let interpolated: number | undefined;
    for (const segment of g.segments) for (let i = 1; i < segment.length; i++) {
      const [a, ya] = segment[i - 1], [b, yb] = segment[i];
      if (a <= x && x <= b) { const t = (x - a) / (b - a); interpolated = ya * (1 - t) + yb * t; }
    }
    assert.notEqual(interpolated, undefined, `${name}: missing geometry at ${x}; ${g.status}`);
    const error = Math.abs(expected(x) - interpolated!) * viewport.height / (viewport.yMax - viewport.yMin);
    maxError = Math.max(maxError, error);
    assert.ok(error <= 0.505, `${name}: ${error} px at independent x=${x}`);
  }
  return maxError;
}
