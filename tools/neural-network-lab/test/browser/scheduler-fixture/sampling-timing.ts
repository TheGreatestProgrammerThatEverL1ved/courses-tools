import type { ComputeRequest } from '../../../src/workers/protocol.ts';

export const TIMING_CAPS = Object.freeze({ phases: 24, firstYields: 16, largestYields: 8 });
const target = 'sigmoid(10000(x-0.10))-sigmoid(10000(x-0.12))';
type Meter = { start: number; limits: { maxTimeMs: number }; evaluations: number; vertices: number; intervals: number };
type Yield = { index: number; requestedAt: number; returnedAt: number; wallMs: number };
export type SamplingTimingReport = {
  clock: 'Worker performance.now';
  request: Pick<ComputeRequest, 'sessionId' | 'requestId' | 'documentEpoch' | 'mathRevision' | 'inputRevision' | 'viewportRevision'>;
  phases: { phase: string; at: number }[]; droppedPhases: number;
  meter?: { start: number; maxTimeMs: number };
  refusal?: { location: string; at: number; sharedElapsedMs: number; maxTimeMs: number;
    evaluations: number; vertices: number; intervals: number; cursor?: number };
  yields: { requested: number; returned: number; totalWallMs: number; maxWallMs: number; first: Yield[]; largest: Yield[] };
};

/** Test-only, one authoritative peak request per Worker. No timers or clock
 * replacement. Between-yield wall time is NOT CPU time (descheduling is possible). */
export function createSamplingTiming(now: () => number = () => performance.now()) {
  let active: SamplingTimingReport | undefined, used = false;
  function mark(phase: string, at?: number) {
    if (!active) return;
    if (active.phases.length === TIMING_CAPS.phases) { active.droppedPhases++; return; }
    active.phases.push({ phase, at: at ?? now() });
  }
  return {
    begin(request: ComputeRequest) {
      if (used || request.requestId !== '1/1' || request.snapshot.plot?.curves.length !== 1
        || request.snapshot.plot.curves[0].source !== target) return;
      used = true;
      const { sessionId, requestId, documentEpoch, mathRevision, inputRevision, viewportRevision } = request;
      active = { clock: 'Worker performance.now', request: { sessionId, requestId, documentEpoch, mathRevision, inputRevision, viewportRevision },
        phases: [], droppedPhases: 0, yields: { requested: 0, returned: 0, totalWallMs: 0, maxWallMs: 0, first: [], largest: [] } };
      mark('request-start');
    },
    mark,
    meter(meter: Meter) {
      if (!active) return;
      active.meter = { start: meter.start, maxTimeMs: meter.limits.maxTimeMs };
      mark('shared-meter-start', meter.start);
    },
    refusal(location: string, meter: Meter, cursor?: number) {
      if (!active || active.refusal) return;
      const at = now();
      active.refusal = { location, at, sharedElapsedMs: at - meter.start, maxTimeMs: meter.limits.maxTimeMs,
        evaluations: meter.evaluations, vertices: meter.vertices, intervals: meter.intervals, cursor };
    },
    yieldRequest() {
      if (!active) return;
      return { index: ++active.yields.requested, requestedAt: now() };
    },
    yieldReturn(ticket: { index: number; requestedAt: number } | undefined) {
      if (!active || !ticket) return;
      const returnedAt = now(), wallMs = returnedAt - ticket.requestedAt;
      const entry = { ...ticket, returnedAt, wallMs }, y = active.yields;
      y.returned++; y.totalWallMs += wallMs; y.maxWallMs = Math.max(y.maxWallMs, wallMs);
      if (y.first.length < TIMING_CAPS.firstYields) y.first.push(entry);
      y.largest.push(entry); y.largest.sort((a, b) => b.wallMs - a.wallMs || a.index - b.index);
      if (y.largest.length > TIMING_CAPS.largestYields) y.largest.pop();
    },
    finish() {
      if (!active) return;
      mark('request-end'); const report = active; active = undefined; return report;
    },
  };
}
export const samplingTiming = createSamplingTiming();
