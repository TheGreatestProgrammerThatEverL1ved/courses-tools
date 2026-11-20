import { createCalculatorRuntime } from '../../calculator/dependencies.ts';
import type { PreparedExplicitCurve } from '../../calculator/dependencies.ts';
import type { Diagnostic, Result } from '../../math/contract.ts';
import { samplingLimits } from './contract.ts';
import type { DomainInterval, DomainPiece, Point, SamplingBudget, SamplingControl, SamplingRange } from './contract.ts';
import { createDomainAnalysis } from './domain.ts';

/** Обидва залишки <= absoluteTolerance + relativeTolerance * (u-l).
 * Скінченні absoluteTolerance >= 0, 0 <= relativeTolerance < 1;
 * принаймні один допуск додатний. Жодного прихованого масштабу або padding. */
export interface BoundsAccuracy {
  readonly absoluteTolerance: number;
  readonly relativeTolerance: number;
}
export interface BoundsInterval { readonly xMin: number; readonly xMax: number }
export type BoundsBudgetReason = 'evaluations' | 'vertices' | 'depth' | 'time' | 'intervals' | 'point-budget';
export type BoundsUnresolvedReason = 'resolution' | 'nonfinite-arithmetic' | 'inconsistent-bounds' | 'point-runtime';
interface BoundsBase {
  readonly interval: BoundsInterval;
  readonly accuracy: BoundsAccuracy;
  /** Завжди повне неперетинне покриття I; uncertain не вилучається. */
  readonly coverage: readonly DomainPiece[];
  /** Усі частини встановлено valid/invalid; ще не означає достатню точність. */
  readonly coverageComplete: boolean;
  readonly probes: readonly Point[];
  readonly stats: Readonly<{ evaluations: number; enclosures: number; astChecks: number;
    records: number; depth: number; yields: number; elapsedMs: number }>;
}
export type EstimatedCurveBounds = BoundsBase & (
  | { readonly status: 'estimated'; readonly bounds: SamplingRange; readonly sampleBounds: SamplingRange;
    readonly residuals: SamplingRange; readonly tolerance: number; readonly coverageComplete: true }
  | { readonly status: 'empty-domain'; readonly coverageComplete: true }
  | { readonly status: 'unresolved'; readonly reason: BoundsUnresolvedReason; readonly diagnostic?: Diagnostic }
  | { readonly status: 'budget-exhausted'; readonly reason: BoundsBudgetReason; readonly diagnostic?: Diagnostic }
  | { readonly status: 'cancelled' }
);
/** Worker може включити preparation у той самий deadline й використати
 * власний екземпляр чинного runtime. Алгоритм і standalone defaults незмінні. */
export interface BoundsExecution {
  readonly startTime: number;
  readonly runtime: Pick<ReturnType<typeof createCalculatorRuntime>, 'evaluateExplicitCurve'>;
}
class BoundsStop extends Error {
  readonly status: 'unresolved' | 'budget-exhausted' | 'cancelled';
  readonly reason?: BoundsBudgetReason | BoundsUnresolvedReason;
  readonly diagnostic?: Diagnostic;
  constructor(status: BoundsStop['status'], reason?: BoundsStop['reason'], diagnostic?: Diagnostic) {
    super(status); this.status = status; this.reason = reason; this.diagnostic = diagnostic;
  }
}
const unknown = (): DomainPiece['enclosure'] => ({ domain: 'uncertain', range: [-Infinity, Infinity], slope: [-Infinity, Infinity] });
const midpoint = (a: number, b: number) => Number.isFinite(b - a) ? a + (b - a) / 2 : a / 2 + b / 2;
const yieldTask = () => new Promise<void>(resolve => setTimeout(resolve, 0));

/** Y-незалежний estimator E2.9d.2c. Підготовка вже завершена caller'ом.
 * Bounds — widened Float64 estimates спільного domain ядра, не сертифікат.
 * Немає viewport, transport, другого point evaluator або глобального solver. */
export async function estimateExplicitCurveBounds(prepared: PreparedExplicitCurve, interval: BoundsInterval,
  accuracy: BoundsAccuracy, budget: SamplingBudget = {}, control: SamplingControl = {}, execution?: BoundsExecution): Promise<EstimatedCurveBounds> {
  if (!interval || ![interval.xMin, interval.xMax].every(Number.isFinite) || interval.xMin >= interval.xMax) {
    throw new RangeError('Потрібний скінченний X-інтервал xMin < xMax.');
  }
  if (!accuracy || ![accuracy.absoluteTolerance, accuracy.relativeTolerance].every(Number.isFinite)
    || accuracy.absoluteTolerance < 0 || accuracy.relativeTolerance < 0 || accuracy.relativeTolerance >= 1
    || (accuracy.absoluteTolerance === 0 && accuracy.relativeTolerance === 0)) throw new RangeError('Некоректна точність bounds.');
  // Capture before the first task yield; caller mutations cannot change a run.
  interval = { xMin: interval.xMin, xMax: interval.xMax };
  accuracy = { absoluteTolerance: accuracy.absoluteTolerance, relativeTolerance: accuracy.relativeTolerance };
  const now = performance.now();
  if (execution && (!Number.isFinite(execution.startTime) || execution.startTime < 0 || execution.startTime > now)) {
    throw new RangeError('Початок спільного deadline має бути вже зафіксованим часом.');
  }
  const limits = samplingLimits(budget), start = execution?.startTime ?? now;
  let evaluations = 0, enclosures = 0, astChecks = 0, records = 1, depth = 0, yields = 0;
  let chunkStart = start, chunkWork = 0;
  const check = () => {
    if (control.cancelled?.()) throw new BoundsStop('cancelled');
    if (performance.now() - start >= limits.maxTimeMs) throw new BoundsStop('budget-exhausted', 'time');
  };
  const checkpoint = async () => {
    check();
    if (chunkWork >= limits.maxChunkEvaluations || performance.now() - chunkStart >= limits.maxChunkMs) {
      await yieldTask(); yields++; check(); chunkWork = 0; chunkStart = performance.now();
    }
  };
  const analysis = createDomainAnalysis(prepared.rawAst, work => {
    check(); chunkWork++;
    if (work === 'enclosure') {
      if (enclosures >= limits.maxIntervals) throw new BoundsStop('budget-exhausted', 'intervals');
      enclosures++;
    } else astChecks++;
  }, prepared.limits, {}, 'x', prepared.complexMode);
  const runtime = execution?.runtime ?? createCalculatorRuntime();
  interface Leaf { piece: DomainPiece; depth: number; probed: boolean }
  let leaves: Leaf[] = [{ piece: { interval: { ...interval, xMinClosed: true, xMaxClosed: true }, enclosure: unknown() }, depth: 0, probed: false }];
  const cache = new Map<number, Result<Point>>();
  let l = Infinity, u = -Infinity;
  const storage = (leafCount: number, probeCount = cache.size) => {
    if (leafCount + probeCount > limits.maxVertices) throw new BoundsStop('budget-exhausted', 'vertices');
    records = Math.max(records, leafCount + probeCount);
  };
  const evaluate = (x: number) => {
    check(); chunkWork++;
    const cached = cache.get(x);
    if (cached) return cached;
    if (evaluations >= limits.maxEvaluations) throw new BoundsStop('budget-exhausted', 'evaluations');
    storage(leaves.length, cache.size + 1); evaluations++;
    const point = runtime.evaluateExplicitCurve(prepared, x, {
      maxTimeMs: Math.min(prepared.limits.maxTimeMs, Math.max(1, Math.floor(limits.maxTimeMs - (performance.now() - start)))),
    });
    check();
    if (!point.ok && point.diagnostic.code.endsWith('-budget')) throw new BoundsStop('budget-exhausted', 'point-budget', point.diagnostic);
    const result: Result<Point> = point.ok ? { ok: true, value: [x, point.value] } : point;
    cache.set(x, result);
    if (point.ok) { l = Math.min(l, point.value); u = Math.max(u, point.value); }
    return result;
  };
  const finite = (piece: DomainPiece) => piece.enclosure.domain === 'valid' && piece.enclosure.range.every(Number.isFinite);
  const complete = () => leaves.every(({ piece }) => piece.enclosure.domain === 'invalid' || finite(piece));
  const base = (): BoundsBase => ({ interval, accuracy, coverage: leaves.map(leaf => leaf.piece), coverageComplete: complete(),
    probes: [...cache.values()].flatMap(p => p.ok ? [p.value] : []),
    stats: { evaluations, enclosures, astChecks, records, depth, yields, elapsedMs: Math.max(0, performance.now() - start) } });
  try {
    await yieldTask(); yields++; check(); chunkStart = performance.now();
    // partition accepts CLOSED intervals. Only use it once, on the original I.
    // Children below go through enclose with their inherited openness intact.
    const pieces = analysis.partition(interval.xMin, interval.xMax);
    storage(pieces.length);
    leaves = pieces.map(piece => ({ piece, depth: 0, probed: false }));
    await checkpoint();
    // Prove independence from the complete prepared RAW tree, including every
    // WithArguments child. Do not trust symbols metadata, simplified trees,
    // equal probes or rounded-zero slopes. Charge this pass to the same meter,
    // after partition establishes wire-valid coverage/enclosure accounting.
    let independentOfX = true;
    const pending = [prepared.rawAst];
    while (pending.length) {
      check(); astChecks++; chunkWork++;
      const node = pending.pop()!;
      if (node === 'x') { independentOfX = false; break; }
      if (Array.isArray(node)) for (let i = node.length - 1; i >= 1; i--) pending.push(node[i]);
      await checkpoint();
    }
    for (;;) {
      for (const leaf of leaves) {
        if (!leaf.probed && leaf.piece.enclosure.domain !== 'invalid') {
          const { xMin: a, xMax: b, xMinClosed, xMaxClosed } = leaf.piece.interval;
          const m = midpoint(a, b);
          // Never probe an excluded endpoint, even if rounding collapses m.
          const xs = [ ...(xMinClosed ? [a] : []), ...(a < m && m < b ? [m] : []), ...(xMaxClosed && b !== a ? [b] : []) ];
          for (const x of xs) {
            const value = evaluate(x);
            if (!value.ok && finite(leaf.piece)) throw new BoundsStop('unresolved', 'point-runtime', value.diagnostic);
            await checkpoint();
          }
          leaf.probed = true;
        }
        chunkWork++; await checkpoint();
      }
      let L = Infinity, U = -Infinity, allKnown = true, anyValid = false;
      for (const leaf of leaves) {
        let { piece } = leaf;
        if (independentOfX && finite(piece) && l <= u) {
          // The shared point runtime has checked the full raw domain under
          // captured limits. No x in this deterministic tree means its finite
          // Float64 value k is identical throughout every proven valid piece.
          // Tighten only those pieces; invalid/uncertain domains stay intact.
          if (l !== u || !(piece.enclosure.range[0] <= l && u <= piece.enclosure.range[1]))
            throw new BoundsStop('unresolved', 'inconsistent-bounds');
          piece = { ...piece, enclosure: { ...piece.enclosure, range: [l, u] } };
          leaf.piece = piece;
        }
        if (piece.enclosure.domain !== 'invalid') {
          if (!finite(piece)) allKnown = false;
          else { anyValid = true; L = Math.min(L, piece.enclosure.range[0]); U = Math.max(U, piece.enclosure.range[1]); }
        }
        chunkWork++; await checkpoint();
      }
      if (allKnown && !anyValid) return { ...base(), status: 'empty-domain', coverageComplete: true };
      let tolerance = 0;
      if (l <= u) {
        tolerance = accuracy.absoluteTolerance + accuracy.relativeTolerance * (u - l);
        if (!Number.isFinite(tolerance)) throw new BoundsStop('unresolved', 'nonfinite-arithmetic');
      }
      if (allKnown && l <= u) {
        if (!(L <= l && u <= U)) throw new BoundsStop('unresolved', 'inconsistent-bounds');
        const residuals: SamplingRange = [l - L, U - u];
        if (residuals.every(r => Number.isFinite(r) && r <= tolerance)) {
          return { ...base(), status: 'estimated', coverageComplete: true, bounds: [L, U], sampleBounds: [l, u], residuals, tolerance };
        }
      }
      // Unknown domain/bounds first, then the largest remaining extremum gap;
      // sorted leaves and strict > comparisons break ties by increasing x.
      let selected = -1, priority = -Infinity;
      for (let i = 0; i < leaves.length; i++) {
        const piece = leaves[i].piece;
        if (piece.enclosure.domain !== 'invalid') {
          const score = !finite(piece) || l > u ? Infinity : Math.max(l - piece.enclosure.range[0], piece.enclosure.range[1] - u);
          if (score > priority) { selected = i; priority = score; }
        }
        chunkWork++; await checkpoint();
      }
      const leaf = leaves[selected], { xMin: a, xMax: b } = leaf.piece.interval, m = midpoint(a, b);
      if (!(a < m && m < b)) throw new BoundsStop('unresolved', 'resolution');
      if (leaf.depth >= limits.maxDepth) throw new BoundsStop('budget-exhausted', 'depth');
      storage(leaves.length + 1);
      const left: DomainInterval = { ...leaf.piece.interval, xMax: m, xMaxClosed: true };
      const right: DomainInterval = { ...leaf.piece.interval, xMin: m, xMinClosed: false };
      // Commit both children together. A stop between passes keeps the parent
      // covering the entire unprocessed region, never a hole in diagnostics.
      const leftPiece = { interval: left, enclosure: analysis.enclose(left) };
      await checkpoint();
      const rightPiece = { interval: right, enclosure: analysis.enclose(right) };
      await checkpoint();
      depth = Math.max(depth, leaf.depth + 1);
      leaves.splice(selected, 1, { piece: leftPiece, depth: leaf.depth + 1, probed: false }, { piece: rightPiece, depth: leaf.depth + 1, probed: false });
    }
  } catch (error) {
    if (!(error instanceof BoundsStop)) throw error;
    const shared = base();
    if (error.status === 'cancelled') return { ...shared, status: 'cancelled' };
    if (error.status === 'budget-exhausted') return { ...shared, status: 'budget-exhausted', reason: error.reason as BoundsBudgetReason, ...(error.diagnostic ? { diagnostic: error.diagnostic } : {}) };
    return { ...shared, status: 'unresolved', reason: error.reason as BoundsUnresolvedReason, ...(error.diagnostic ? { diagnostic: error.diagnostic } : {}) };
  }
}
