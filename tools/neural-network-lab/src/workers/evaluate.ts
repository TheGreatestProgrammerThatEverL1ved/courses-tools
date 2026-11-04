import { computeNetwork, networkCurve } from '../network/compute.ts';
import { bindingExists } from '../network/bindings.ts';
import type { CalculatorResult, CalculatorDocument, EvaluatedRow } from '../calculator/dependencies.ts';
import { sampleNumericalCurve } from '../plot/sampling/explicit.ts';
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
  return async (snapshot: ComputeSnapshot, cancelled: () => boolean):Promise<{result:CalculatorResult<CalculatorDocument>;geometry?:PlotGeometry;network?:import('../network/compute.ts').NetworkFrame}|undefined> => {
    const meter = snapshot.plot ? createSamplingMeter(snapshot.plot.budget) : undefined;
    const budget = (remaining: number) => ({ ...snapshot.budget,
      maxTimeMs: Math.min(snapshot.budget?.maxTimeMs ?? REAL_LIMITS.maxTimeMs, Math.max(1, remaining)),
      maxDocumentTimeMs: Math.min(snapshot.budget?.maxDocumentTimeMs ?? DOCUMENT_LIMITS.maxDocumentTimeMs, Math.max(1, remaining)) });
    const network=snapshot.network?computeNetwork(snapshot.network):undefined;
    const bindings=new Map(snapshot.network?.bindings.map(b=>[b.rowId,b.binding]));
    const ordinary=calculator.evaluate(snapshot.rows.filter(r=>!bindings.has(r.id)),meter?budget(meter.limits.maxTimeMs):snapshot.budget);
    const evaluated=new Map(ordinary.ok?ordinary.value.rows.map(r=>[r.id,r]):[]);
    const result:CalculatorResult<CalculatorDocument>=ordinary.ok?{ok:true,value:{symbols:ordinary.value.symbols,rows:snapshot.rows.map(row=>{
      const binding=bindings.get(row.id);if(!binding)return evaluated.get(row.id)!;
      const exists=bindingExists(snapshot.network?.model,binding);
      return {...row,kind:'curve',parameters:[],dependencies:[],result:exists?{ok:true,value:{kind:'function',symbol:'y',parameters:['x']}}:{ok:false,diagnostic:{code:'dependency-error',message:'missing-source: джерело мережі видалено.'}}} as EvaluatedRow;
    })}}:ordinary;
    if (!snapshot.plot) return { result, ...(network?{network}:{}) };
    const curves: PlotGeometry['curves'][number][] = [];
    const candidates=snapshot.plot.automatic&&result.ok?drawableRows(result.value):snapshot.plot.curves;
    if(snapshot.plot.automatic&&candidates.length>PLOT_LIMITS.maxCurves)return {result,...(network?{network}:{}),geometry:{automatic:true as const,viewport:snapshot.plot.viewport,limits:meter!.limits,curves:[],diagnostic:{code:'operation-budget' as const,message:'Перевищено чинний ліміт 8 одночасних побудов. Зменште кількість графічних рядків.'}}};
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
      const binding=bindings.get(row.id),model=snapshot.network?.model;
      if(binding&&model){
        curves.push({...row,result:{ok:true,value:await sampleNumericalCurve(networkCurve(model,binding),snapshot.plot.viewport,meter!,{cancelled})}});
        if(cancelled())return undefined;
        continue;
      }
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
    return { result, geometry, ...(network?{network}:{}) };
  };
}
