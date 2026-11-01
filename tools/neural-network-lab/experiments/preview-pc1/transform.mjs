// Test-only instrumentation of the actual production modules, fail closed on drift.
export function instrumentation() {
  const replace = (s, a, b) => {
    if (s.split(a).length !== 2) throw Error(`PC1 transform drift: ${a}`);
    return s.replace(a, b);
  };
  return { name: 'pc1-only', enforce: 'pre', transform(code, id) {
    if (id.endsWith('/sampling/explicit.ts')) {
      code = replace(code, 'await yieldTask(); yields++; check();\n        chunkStart',
        'globalThis.__pc1?.progress(segments, gaps, cursor);\n        await yieldTask(); yields++; check();\n        chunkStart');
    }
    if (id.endsWith('/workers/evaluate.ts')) {
      code = replace(code, 'const prepared = calculator.preparePlot', 'const prepStart = performance.now();\n      const prepared = calculator.preparePlot');
      code = replace(code, 'let sampled: PlotGeometry', 'globalThis.__pc1?.prepared(performance.now() - prepStart);\n      let sampled: PlotGeometry');
    }
    return code;
  }};
}
