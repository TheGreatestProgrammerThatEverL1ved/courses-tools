import { createCalculatorRuntime } from '../calculator/dependencies.ts';
import { DOCUMENT_LIMITS } from '../calculator/limits.ts';
import { REAL_LIMITS } from '../math/contract.ts';
import { createSamplingMeter, sampleExplicitCurve } from '../plot/sampling/explicit.ts';
import { PLOT_LIMITS } from '../plot/sampling/contract.ts';
import type { ComputeSnapshot, PlotGeometry } from './protocol.ts';

/** Worker-owned runtime. No preparation cache outlives its authoritative request. */
export function createSnapshotEvaluator() {
  const calculator = createCalculatorRuntime();
  return async (snapshot: ComputeSnapshot, cancelled: () => boolean) => {
    const meter = snapshot.plot ? createSamplingMeter(snapshot.plot.budget) : undefined;
    const budget = (remaining: number) => ({ ...snapshot.budget,
      maxTimeMs: Math.min(snapshot.budget?.maxTimeMs ?? REAL_LIMITS.maxTimeMs, Math.max(1, remaining)),
      maxDocumentTimeMs: Math.min(snapshot.budget?.maxDocumentTimeMs ?? DOCUMENT_LIMITS.maxDocumentTimeMs, Math.max(1, remaining)) });
    const result = calculator.evaluate(snapshot.rows, meter ? budget(meter.limits.maxTimeMs) : snapshot.budget);
    if (!snapshot.plot) return { result };
    const curves: PlotGeometry['curves'][number][] = [];
    for (const row of snapshot.plot.curves) {
      if (cancelled()) return undefined;
      const remaining = Math.floor(meter!.limits.maxTimeMs - (performance.now() - meter!.start));
      if (remaining < 1) {
        curves.push({ ...row, result: { ok: true, value: { status: 'budget-exhausted', segments: [],
          gaps: [{ xMin: snapshot.plot.viewport.xMin, xMax: snapshot.plot.viewport.xMax, reason: 'time' }], diagnostics: [],
          stats: { evaluations: 0, vertices: 0, depth: 0, yields: 0, elapsedMs: 0 }, tolerancePx: 0.5 } } });
        continue;
      }
      // Exactly once per curve/request, with the current authoritative sources.
      const prepared = calculator.prepareExplicitCurve(row, snapshot.rows, budget(remaining));
      const sampled = prepared.ok ? { ok: true as const, value: await sampleExplicitCurve(prepared.value,
        snapshot.plot.viewport, snapshot.plot.budget, { cancelled }, meter) } : prepared;
      if (cancelled()) return undefined;
      curves.push({ ...row, result: sampled });
    }
    const geometry: PlotGeometry = { viewport: snapshot.plot.viewport, limits: meter!.limits, curves };
    if (JSON.stringify(geometry).length * 2 > PLOT_LIMITS.maxGeometryBytes) {
      for (let i = 0; i < curves.length; i++) {
        const row = curves[i];
        if (!row.result.ok) continue;
        curves[i] = { ...row, result: { ok: true, value: { ...row.result.value, status: 'budget-exhausted', segments: [],
          gaps: [{ xMin: snapshot.plot.viewport.xMin, xMax: snapshot.plot.viewport.xMax, reason: 'message' }],
          stats: { ...row.result.value.stats, vertices: 0 } } } };
      }
    }
    return { result, geometry };
  };
}
