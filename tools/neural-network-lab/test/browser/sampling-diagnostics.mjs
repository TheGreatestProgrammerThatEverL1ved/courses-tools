import { fileURLToPath } from 'node:url';
import { relative } from 'node:path';

const recorder = fileURLToPath(new URL('./scheduler-fixture/sampling-timing.ts', import.meta.url));
const tool = fileURLToPath(new URL('../../', import.meta.url));
function replace(source, anchor, replacement, count = 1) {
  if (source.split(anchor).length !== count + 1) throw new Error(`Sampling diagnostic anchor changed: ${anchor}`);
  return source.replaceAll(anchor, replacement);
}
/** Applied ONLY to sampling fixture Worker builds. No production hooks/API.
 * Original branches, performance.now calls, yields and all budgets stay intact. */
export function samplingDiagnosticsPlugin(onGraph = () => {}) {
  return { name: 'test-only-sampling-timing', enforce: 'pre', transform(source, id) {
    id = id.split('?')[0];
    let out = source;
    if (id.endsWith('/src/workers/compute.worker.ts')) {
      out = replace(out, '    const outcome = await evaluate(snapshot, () => work.cancelled);',
        '    samplingTiming.begin(message);\n    const outcome = await evaluate(snapshot, () => work.cancelled);');
      out = replace(out, '    scope.postMessage(response);',
        "    const timing = samplingTiming.finish();\n    if (timing) { try { scope.postMessage({ type: 'sampling-diagnostic', timing }); } catch {} }\n    scope.postMessage(response);");
      out = replace(out, '    // postMessage/неочікуваний збій',
        "    const timing = samplingTiming.finish();\n    if (timing) { try { scope.postMessage({ type: 'sampling-diagnostic', timing }); } catch {} }\n    // postMessage/неочікуваний збій");
    } else if (id.endsWith('/src/workers/evaluate.ts')) {
      out = replace(out, '    const budget = (remaining: number)',
        "    if (meter) samplingTiming.meter(meter);\n    samplingTiming.mark('document-start');\n    const budget = (remaining: number)");
      out = replace(out, '    if (!snapshot.plot) return seal({ result, ...(network?{network}:{}) });',
        "    samplingTiming.mark('document-end');\n    if (!snapshot.plot) return seal({ result, ...(network?{network}:{}) });");
      out = replace(out, '      if (remaining < 1) {',
        "      if (remaining < 1) {\n        samplingTiming.refusal('before-preparation', meter!);");
      out = replace(out, '      const prepared = calculator.preparePlot(resolved.rows.find(r=>r.id===row.id)??row, resolved.rows, budget(remaining));',
        "      samplingTiming.mark('preparation-start');\n      const prepared = calculator.preparePlot(resolved.rows.find(r=>r.id===row.id)??row, resolved.rows, budget(remaining));\n      samplingTiming.mark('preparation-end');");
      out = replace(out, "        sampled = { ok: true, value: await sampleExplicitCurve(prepared.value,",
        "        samplingTiming.mark('sampling-call-start');\n        sampled = { ok: true, value: await sampleExplicitCurve(prepared.value,");
      out = replace(out, '          snapshot.plot.viewport, snapshot.plot.budget, { cancelled }, meter) };',
        "          snapshot.plot.viewport, snapshot.plot.budget, { cancelled }, meter) };\n        samplingTiming.mark('sampling-call-end');");
    } else if (id.endsWith('/src/plot/sampling/explicit.ts')) {
      out = replace(out, '  const { limits } = meter, start = performance.now();',
        "  const { limits } = meter, start = performance.now();\n  samplingTiming.mark('sampling-start', start);");
      for (const [condition, location] of [['limits.maxTimeMs', 'numerical-check'], ['meter.limits.maxTimeMs', 'domain-check']]) {
        const anchor = `if (performance.now() - meter.start >= ${condition}) throw new SamplingStop('time');`;
        out = replace(out, anchor, `if (performance.now() - meter.start >= ${condition}) { samplingTiming.refusal('${location}', meter${location === 'numerical-check' ? ', cursor' : ''}); throw new SamplingStop('time'); }`);
      }
      out = replace(out, 'await yieldTask(); yields++; check();',
        'const diagnosticYield = samplingTiming.yieldRequest();\n    await yieldTask(); samplingTiming.yieldReturn(diagnosticYield); yields++; check();', 2);
      out = replace(out, "  const cancelled = stopped === 'cancelled';",
        "  samplingTiming.mark('sampling-end');\n  const cancelled = stopped === 'cancelled';");
    } else return;
    return { code: `import { samplingTiming } from ${JSON.stringify(recorder)};\n${out}`, map: null };
  }, generateBundle(_options, bundle) {
    const entries = Object.values(bundle).filter(v => v.type === 'chunk' && v.isEntry).map(v => v.facadeModuleId?.split('?')[0]);
    if (!entries.some(id => id?.endsWith('/src/workers/compute.worker.ts'))) return;
    const modules = [...this.getModuleIds()].filter(id => id.startsWith(tool + 'src/')).map(id => relative(tool, id)).sort();
    onGraph({ entries: entries.map(id => relative(tool, id)), modules });
  } };
}
