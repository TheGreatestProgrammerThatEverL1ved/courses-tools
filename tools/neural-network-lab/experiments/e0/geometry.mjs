import { network, activations } from './math.mjs';

// Контрольні функції мають відомі межі областей. Загальний аналіз розривів — E6.
export function sample(fn, intervals, count = 1024) {
  return intervals.map(([a, b]) => {
    const x = new Float64Array(count + 1), y = new Float64Array(count + 1);
    for (let i = 0; i <= count; i++) {
      x[i] = a + (b - a) * i / count;
      y[i] = fn(x[i]);
      if (!Number.isFinite(y[i])) throw Error('invalid-geometry');
    }
    return { x, y };
  });
}
export function geometryProbe() {
  const curves = [
    { name: '1/x', segments: sample(x => 1 / x, [[-4, -.02], [.02, 4]]) },
    { name: 'tan(x)', segments: sample(Math.tan, [[-4, -Math.PI / 2 - .02], [-Math.PI / 2 + .02, Math.PI / 2 - .02], [Math.PI / 2 + .02, 4]]) },
    { name: 'sqrt(x)', segments: sample(Math.sqrt, [[0, 5]]) },
    { name: 'y: дві сигмоїди', segments: sample(x => network(x).y, [[-4, 6]]) },
    { name: 'h₁', segments: sample(x => activations.sigmoid(5 * x - 5), [[-4, 6]]) },
    { name: 'h₂', segments: sample(x => activations.sigmoid(5 * x - 15), [[-4, 6]]) },
    { name: 'Identity: y=10', segments: sample(x => network(x, { activation: 'identity' }).y, [[-4, 6]]) },
    { name: 'piecewise', segments: [...sample(() => -1, [[-4, -.001]]), ...sample(() => 1, [[0, 6]])] }
  ];
  for (let i = curves.length; i < 20; i++) curves.push({ name: `sin(x)+${i / 5}`, segments: sample(x => Math.sin(x) + i / 5, [[-4, 6]]) });
  return { curves, polygon: [[-4, -4], [-4, 6], [6, 6]], vertices: curves.reduce((n, c) => n + c.segments.reduce((m, s) => m + s.x.length, 0), 0) };
}
export const logCoordinate = x => { if (!(x > 0)) throw Error('log-domain'); return Math.log10(x); };
export const inverseLogCoordinate = u => 10 ** u;
