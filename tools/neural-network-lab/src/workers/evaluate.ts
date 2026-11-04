import { drawableRows } from '../calculator/drawable.ts';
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
    const candidates=snapshot.plot.automatic&&result.ok?drawableRows(result.value):snapshot.plot.curves;
    if(snapshot.plot.automatic&&candidates.length>PLOT_LIMITS.maxCurves)return {result,geometry:{automatic:true as const,viewport:snapshot.plot.viewport,limits:meter!.limits,curves:[],diagnostic:{code:'operation-budget' as const,message:'Перевищено чинний ліміт 8 одночасних побудов. Зменште кількість графічних рядків.'}}};
    for (const candidate of candidates) {
      const row={id:candidate.id,source:candidate.source};
      if (cancelled()) return undefined;
      const remaining = Math.floor(meter!.limits.maxTimeMs - (performance.now() - meter!.start));
      if (remaining < 1) {
        if('kind' in candidate&&candidate.kind==='point'){curves.push({...row,result:{ok:false,diagnostic:{code:'operation-budget',message:'Вичерпано часовий бюджет побудови точки.'}}});continue;}
        curves.push({ ...row, result: { ok: true, value: { status: 'budget-exhausted', segments: [],
          gaps: [{ xMin: snapshot.plot.viewport.xMin, xMax: snapshot.plot.viewport.xMax, reason: 'time' }], diagnostics: [],
          stats: { evaluations: 0, vertices: 0, depth: 0, yields: 0, elapsedMs: 0 }, tolerancePx: 0.5 } } });
        continue;
      }
      // Exactly once per curve/request, with the current authoritative sources.
      const prepared = calculator.preparePlot(row, snapshot.rows, budget(remaining));
      let sampled: PlotGeometry['curves'][number]['result'];
      if (prepared.ok && prepared.value.kind === 'point') {
        if (performance.now() - meter!.start >= meter!.limits.maxTimeMs
          || meter!.evaluations >= meter!.limits.maxEvaluations || meter!.vertices >= meter!.limits.maxVertices) {
          sampled = { ok: false, diagnostic: { code: 'operation-budget', message: 'Вичерпано бюджет побудови точки.' } };
        } else {
          meter!.evaluations++; meter!.vertices++;
          sampled = { ok: true, value: { kind: 'point', coordinates: prepared.value.coordinates } };
        }
      } else if (prepared.ok && prepared.value.kind === 'explicit-curve') {
        sampled = { ok: true, value: await sampleExplicitCurve(prepared.value,
          snapshot.plot.viewport, snapshot.plot.budget, { cancelled }, meter) };
      } else if (!prepared.ok) sampled = prepared;
      else throw new Error('Невідомий тип побудови.');
      if (cancelled()) return undefined;
      curves.push({ ...row, result: sampled });
    }
    const geometry: PlotGeometry = { ...(snapshot.plot.automatic?{automatic:true as const}:{}), viewport: snapshot.plot.viewport, limits: meter!.limits, curves };
    if (JSON.stringify(geometry).length * 2 > PLOT_LIMITS.maxGeometryBytes) {
      for (let i = 0; i < curves.length; i++) {
        const row = curves[i];
        if (!row.result.ok) continue;
        if ('kind' in row.result.value) {
          curves[i] = { ...row, result: { ok: false, diagnostic: { code: 'operation-budget', message: 'Перевищено розмір геометрії.' } } };
          continue;
        }
        curves[i] = { ...row, result: { ok: true, value: { ...row.result.value, status: 'budget-exhausted', segments: [],
          gaps: [{ xMin: snapshot.plot.viewport.xMin, xMax: snapshot.plot.viewport.xMax, reason: 'message' }],
          stats: { ...row.result.value.stats, vertices: 0 } } } };
      }
    }
    return { result, geometry };
  };
}
