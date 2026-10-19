import assert from 'node:assert/strict';
import type { SampledCurve } from '../../src/plot/sampling/contract.ts';

// Independent binary64 references for the existing E2.3 operation order:
// the integer tokens coincide; the decimal residual is 2^-55 (not zero).
export const powerCases = [
  { name: 'integer cancellation', exponent: '9007199254740993-9007199254740992', numeric: 0,
    atThree: 1, yMin: 0.5, yMax: 1.5, probes: [2, 2.123, 2.5, 2.987, 3] },
  { name: 'decimal cancellation', exponent: '(0.1+0.2-0.3)*10000000000000000+1', numeric: 1 + 1e16 / 2 ** 55,
    atThree: 4.069574518871745, yMin: 3.5, yMax: 4.5, probes: [2.7, 2.731, 2.89, 2.987, 3] },
].map(f => ({ ...f, source: `x^{${f.exponent}}`,
  viewport: { xMin: 2, xMax: 3, yMin: f.yMin, yMax: f.yMax, width: 800, height: 600 },
  expected: (x: number) => Math.exp(f.numeric * Math.log(x)),
}));

export function powerForms(f: typeof powerCases[number]) {
  return [
    { name: 'direct', source: f.source, rows: [] },
    { name: 'scalar', source: 'x^a', rows: [{ id: 'a', source: `a=${f.exponent}` }] },
    { name: 'function', source: 'f(x)', rows: [{ id: 'a', source: `a=${f.exponent}` }, { id: 'f', source: 'f(t)=t^a' }] },
    { name: 'exponent function', source: 'x^{f(1)}', rows: [{ id: 'f', source: `f(t)=t*(${f.exponent})` }] },
  ];
}

export function powerError(g: SampledCurve, f: typeof powerCases[number]) {
  assert.equal(g.status, 'sampled');
  assert.ok(g.stats.evaluations > 0);
  assert.ok(g.gaps.every(gap => gap.reason === 'offscreen'));
  let maximum = 0;
  for (const x of f.probes) {
    let y: number | undefined;
    for (const segment of g.segments) for (let i = 1; i < segment.length; i++) {
      const [a, ya] = segment[i - 1], [b, yb] = segment[i];
      if (a <= x && x <= b) y = ya + (yb - ya) * (x - a) / (b - a);
    }
    assert.notEqual(y, undefined, `${f.name}: missing visible geometry at ${x}`);
    maximum = Math.max(maximum, Math.abs(y! - f.expected(x)) * f.viewport.height / (f.viewport.yMax - f.viewport.yMin));
  }
  assert.ok(maximum <= 0.505, `${f.name}: ${maximum} px`);
  return maximum;
}
