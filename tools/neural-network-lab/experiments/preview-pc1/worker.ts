import { clipSegments } from '../../src/plot/clip.ts';
import { ranges, contains } from './coverage.ts';
import { createSnapshotEvaluator } from '../../src/workers/evaluate.ts';
import { isComputeResponse, isComputeSnapshot } from '../../src/workers/protocol.ts';
import { samplingLimits, PLOT_LIMITS } from '../../src/plot/sampling/contract.ts';
const evaluate = createSnapshotEvaluator();
let active: any;
const bytes = (v: unknown) => JSON.stringify(v).length * 2;
self.onmessage = async ({ data: m }) => {
  if (m.type === 'ack') {
    if (active && m.key === active.key && m.sequence === active.inflight) active.inflight = 0;
    return;
  }
  if (m.type === 'cancel') {
    if (active?.key === m.key) active.cancelled = true;
    return;
  }
  if (active || !isComputeSnapshot(m.snapshot)) throw Error('bad experimental request');
  const w = active = { ...m, cancelled: false, sequence: 0, inflight: 0, cumulative: 0, disabled: false };
  const metrics = { callbacks: 0, disabledSkips: 0, copies: 0, accountingAttempts: 0, attempts: 0, rejections: 0, coverageRejections: 0, gate: 0, preparation: 0, snapshot: 0, post: 0, accounting: 0, emissions: 0, geometryBytes: 0, envelopeBytes: 0 };
  const started = performance.now();
  (globalThis as any).__pc1 = {
    prepared(ms: number) { metrics.preparation += ms; },
    progress(segments: any, gaps: any, cursor: number) {
      metrics.callbacks++;
      if (w.disabled) { metrics.disabledSkips++; return; }
      if (!m.cap || w.cancelled || w.inflight || w.disabled || w.sequence >= m.cap
        || metrics.attempts >= (m.attemptCap ?? 4) || !segments.length) return;
      const viewport = m.snapshot.plot.viewport;
      if (m.mode === 'coverage' && cursor < Math.max(viewport.xMin + (viewport.xMax-viewport.xMin)/2,
        ...(m.oldRanges ?? []).map(r=>r[1]))) return;
      metrics.attempts++;
      if (m.mode === 'coverage') {
        const start = performance.now();
        const safe = contains(ranges(clipSegments(segments, viewport)), m.oldRanges ?? []);
        metrics.gate += performance.now()-start;
        if (!safe) { metrics.coverageRejections++; w.disabled = true; return; }
      }
      let t = performance.now();
      // Includes the verified prefix of the currently OPEN segment. Never share mutable arrays.
      metrics.copies++;
      const geometry = structuredClone({ viewport: m.snapshot.plot.viewport,
        limits: samplingLimits(), curves: [{ ...m.snapshot.plot.curves[0], result: { ok: true,
          value: { status: 'unresolved', segments, gaps: [...gaps, {xMin: cursor, xMax: m.snapshot.plot.viewport.xMax, reason: 'unresolved'}], diagnostics: [], tolerancePx: 0.5,
            stats: { evaluations: 0, vertices: segments.flat().length, depth: 0, yields: 0, elapsedMs: 0 } } } }] });
      metrics.snapshot += performance.now() - t;
      t = performance.now();
      metrics.accountingAttempts++;
      const gb = bytes(geometry);
      const envelope = { type: 'progress', key: m.key, sequence: w.sequence + 1,
        provenance: 'worker-progress', geometry, unprocessed: [cursor, m.snapshot.plot.viewport.xMax] };
      const eb = bytes(envelope);
      metrics.accounting += performance.now() - t;
      if (gb > PLOT_LIMITS.maxGeometryBytes || w.cumulative + gb > m.byteCap) {
        metrics.rejections++; w.disabled = true; return;
      }
      w.sequence++; w.inflight = w.sequence; w.cumulative += gb;
      metrics.emissions++; metrics.geometryBytes += gb; metrics.envelopeBytes += eb;
      t = performance.now(); self.postMessage(envelope); metrics.post += performance.now() - t;
    }
  };
  const outcome = await evaluate(m.snapshot, () => w.cancelled);
  const final = { type: 'result', sessionId: 'pc1', requestId: 'pc1-final', documentEpoch: 1,
    mathRevision: 1, inputRevision: 0, viewportRevision: 1, ...outcome };
  if (outcome && !isComputeResponse(final)) throw Error('invalid final');
  self.postMessage({ type: w.cancelled ? 'cancelled' : 'final', key: m.key, outcome,
    metrics, elapsed: performance.now() - started, finalBytes: outcome ? bytes(outcome) : 0 });
  active = undefined; // Final NEVER waits for ACK.
};
