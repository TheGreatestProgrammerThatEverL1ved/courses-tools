// Test-only observations; policy and production files remain unchanged.
export function persistentInstrumentation() {
  const replace = (code, from, to) => {
    if (code.split(from).length !== 2) throw Error(`L1 instrumentation drift: ${from}`);
    return code.replace(from, to);
  };
  return { name: 'reserve-persistent-observation', enforce: 'pre', transform(code, id) {
    if (id.endsWith('/workers/compute.worker.ts')) {
      code = replace(code, 'const evaluate = createSnapshotEvaluator();',
        'const runtimeStart = performance.now();\nconst evaluate = createSnapshotEvaluator();\nconst runtimeMs = performance.now()-runtimeStart;');
      code = replace(code, 'const outcome = await evaluate(snapshot, () => work.cancelled);',
        'const evaluationStart = performance.now();\nlet preparationMs = 0;\nglobalThis.__reservePrepared = ms => { preparationMs += ms; };\nconst outcome = await evaluate(snapshot, () => work.cancelled);\nconst evaluationMs = performance.now()-evaluationStart;');
      code = replace(code, 'scope.postMessage(response);',
        'scope.postMessage({ ...response, __experiment: { runtimeMs, preparationMs, evaluationMs } });');
    }
    if (id.endsWith('/workers/evaluate.ts')) {
      code = replace(code, 'const prepared = calculator.preparePlot',
        'const preparationStart = performance.now();\nconst prepared = calculator.preparePlot');
      code = replace(code, 'let sampled: PlotGeometry',
        'globalThis.__reservePrepared?.(performance.now()-preparationStart);\nlet sampled: PlotGeometry');
    }
    return code;
  }};
}
