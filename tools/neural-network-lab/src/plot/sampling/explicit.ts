import { coordinateSettings, displayViewport, axisForward, axisInverse } from '../coordinates/transform.ts';
import { createCalculatorRuntime } from '../../calculator/dependencies.ts';
import type { PreparedExplicitCurve } from '../../calculator/dependencies.ts';
import type { Diagnostic, Result } from '../../math/contract.ts';
import { createDomainCheck } from './domain.ts';
import { isViewport, samplingLimits, SAMPLING_POLICY } from './contract.ts';
import type { GapReason, NumericalCurve, PlotViewport, Point, SampledCurve, SamplingBudget, SamplingControl, SamplingGap, SamplingRange } from './contract.ts';

class SamplingStop extends Error {
  readonly reason: GapReason;
  constructor(reason: GapReason) { super(reason); this.reason = reason; }
}
/** One meter may cover every curve in a frame, including preparation time. */
export function createSamplingMeter(budget: SamplingBudget = {}) {
  const limits = samplingLimits(budget), start = performance.now();
  return { limits, start, evaluations: 0, vertices: 0, intervals: 0 };
}
export type SamplingMeter = ReturnType<typeof createSamplingMeter>;
const yieldTask = () => new Promise<void>(resolve => setTimeout(resolve, 0));

/** Endpoint cones for f minus the candidate chord. For every interior t,
 * max(e0+L*t, e1-U*(h-t)) <= error(t) <= min(e0+U*t, e1-L*(h-t)).
 * Their extrema occur at endpoints or at the intersection of the two lines.
 * Secant bounds also cover continuous corners without requiring a derivative
 * at the corner itself. Unknown bounds cannot certify an edge. */
export function slopeErrorBound(e0: number, e1: number, h: number, slope: SamplingRange, chordSlope: number) {
  const lo = slope[0] - chordSlope, hi = slope[1] - chordSlope;
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return Infinity;
  const endpoints = Math.max(Math.abs(e0), Math.abs(e1));
  if (lo >= 0 || hi <= 0) return endpoints;
  const clamp = (t: number) => Math.max(0, Math.min(h, t));
  const upperAt = clamp((e1 - e0 - lo * h) / (hi - lo));
  const lowerAt = clamp((e0 - e1 + hi * h) / (hi - lo));
  return Math.max(endpoints, Math.min(e0 + hi * upperAt, e1 - lo * (h - upperAt)),
    -Math.max(e0 + lo * lowerAt, e1 - hi * (h - lowerAt)));
}

/** Internal numeric kernel. All plotted values come from the supplied trusted
 * evaluator. It is never created from user text or passed over the protocol.
 */
export async function sampleNumericalCurve(curve: NumericalCurve, viewport: PlotViewport, meter: SamplingMeter,
  control: SamplingControl = {}): Promise<SampledCurve> {
  if (!isViewport(viewport)) throw new RangeError('Некоректний viewport.');
  const coordinates=coordinateSettings(viewport);
  if (coordinates.x.scale==='log'||coordinates.y.scale==='log') {
    const displayed=displayViewport(viewport), ln10=Math.LN10;
    const xBack=(x:number)=>x===displayed.xMin?viewport.xMin:x===displayed.xMax?viewport.xMax:axisInverse(x,coordinates.x.scale);
    const rawValues=new Map<number,number>();
    const product=(a:SamplingRange,b:SamplingRange):SamplingRange=>{
      const values=[a[0]*b[0],a[0]*b[1],a[1]*b[0],a[1]*b[1]];
      return values.every(Number.isFinite)?[Math.min(...values),Math.max(...values)]:[-Infinity,Infinity];
    };
    const sampled=await sampleNumericalCurve({
      evaluate(x,remaining) {
        const result=curve.evaluate(xBack(x),remaining);if(!result.ok)return result;
        const value=axisForward(result.value,coordinates.y.scale);
        if(Number.isFinite(value))rawValues.set(x,result.value);
        return Number.isFinite(value)?{ok:true,value}:{ok:false,diagnostic:{code:'domain-error',message:'Логарифмічна вісь не відображає недодатні значення.',reason:'log-coordinate'}};
      },
      enclose(a,b) {
        const lo=xBack(a),hi=xBack(b),e=curve.enclose(lo,hi);
        if(coordinates.y.scale==='log'&&e.range[1]<=0)return {...e,domain:'invalid'};
        if(coordinates.y.scale==='log'&&e.range[0]<=0)return {...e,domain:'uncertain',range:[-Infinity,Infinity],slope:[-Infinity,Infinity]};
        const range:SamplingRange=[axisForward(e.range[0],coordinates.y.scale),axisForward(e.range[1],coordinates.y.scale)];
        let slope=e.slope;
        if(coordinates.x.scale==='log')slope=product(slope,[ln10*lo,ln10*hi]);
        if(coordinates.y.scale==='log')slope=product(slope,[1/(ln10*e.range[1]),1/(ln10*e.range[0])]);
        return {...e,range,slope};
      },
    },displayed,meter,control);
    return {...sampled,segments:sampled.segments.map(s=>s.map(([x])=>[xBack(x),rawValues.get(x)!] as const)),
      gaps:sampled.gaps.map(g=>({...g,xMin:xBack(g.xMin),xMax:xBack(g.xMax)}))};
  }

  const { limits } = meter, start = performance.now();
  const before = { evaluations: meter.evaluations, vertices: meter.vertices };
  let yields = 0, depth = 0, unresolved = false, depthLimited = false, stopped: GapReason | undefined;
  let chunkStart = performance.now(), chunkEvaluations = meter.evaluations;
  const segments: Point[][] = [], gaps: SamplingGap[] = [], diagnostics: Diagnostic[] = [];
  const cache = new Map<number, Result<number>>();
  const stack = [{ a: viewport.xMin, b: viewport.xMax, depth: 0 }];
  let cursor = viewport.xMin;
  const check = () => {
    if (control.cancelled?.()) throw new SamplingStop('cancelled');
    if (performance.now() - meter.start >= limits.maxTimeMs) throw new SamplingStop('time');
  };
  const evaluate = (x: number): Result<number> => {
    check();
    const known = cache.get(x);
    if (known) return known;
    if (meter.evaluations >= limits.maxEvaluations) throw new SamplingStop('evaluations');
    meter.evaluations++;
    const result = curve.evaluate(x, Math.max(1, Math.floor(limits.maxTimeMs - (performance.now() - meter.start))));
    check();
    if (result.ok && !Number.isFinite(result.value)) throw new Error('nonfinite-numerical-kernel');
    if (!result.ok && diagnostics.length < 8 && !diagnostics.some(d => d.code === result.diagnostic.code && d.reason === result.diagnostic.reason)) diagnostics.push(result.diagnostic);
    cache.set(x, result);
    return result;
  };
  const gap = (a: number, b: number, reason: GapReason) => {
    if (meter.intervals >= limits.maxIntervals - 1) throw new SamplingStop('intervals');
    meter.intervals++;
    gaps.push({ xMin: a, xMax: b, reason });
    if (reason === 'depth') depthLimited = true;
    if (reason !== 'domain' && reason !== 'offscreen') unresolved = true;
  };
  try {
    // A task boundary, not Promise.resolve(): a cancel/message may run here.
    await yieldTask(); yields++; check();
    while (stack.length) {
      check();
      const interval = stack.pop()!, { a, b } = interval;
      cursor = a; depth = Math.max(depth, interval.depth);
      const { domain } = curve.enclose(a, b);
      check();
      if (domain === 'invalid') {
        // Obtain the local typed cause from the same runtime, even when the
        // entire interval can be excluded without constructing any vertices.
        evaluate(a + (b - a) / 2);
        gap(a, b, 'domain');
      } else if (domain === 'outside') gap(a, b, 'offscreen');
      else {
        const xs = [a, a + (b - a) / 4, a + (b - a) / 2, a + (b - a) * 0.75, b];
        const values = xs.map(evaluate);
        const finite = values.every(value => value.ok);
        const ys = values.map(value => value.ok ? value.value : NaN);
        const pixelHeight = viewport.height / (viewport.yMax - viewport.yMin);
        const error = Math.max(...ys.slice(1, 4).map((y, i) => Math.abs(y - (ys[0] * (1 - (i + 1) / 4) + ys[4] * (i + 1) / 4)) * pixelHeight));
        const jump = Math.max(...ys.slice(1).map((y, i) => Math.abs(y - ys[i]) * pixelHeight));
        const width = (b - a) / (viewport.xMax - viewport.xMin) * viewport.width;
        const candidate = domain === 'valid' && finite && error <= SAMPLING_POLICY.tolerancePx * 0.75
          && width <= SAMPLING_POLICY.maxSpanPx && jump <= viewport.height * 2;
        // Probe agreement alone cannot exclude a peak between probes. Bound
        // every quarter against the candidate chord using the same raw AST.
        // Secant-slope endpoint cones bound deviation from the full chord;
        // range bounds provide an independent fallback.
        const bounded = candidate && xs.slice(0, -1).every((left, i) => {
          check();
          const right = xs[i + 1], enclosed = curve.enclose(left, right);
          check();
          if (enclosed.domain !== 'valid' && enclosed.domain !== 'outside') return false;
          const chordLeft = ys[0] * (1 - i / 4) + ys[4] * i / 4;
          const chordRight = ys[0] * (1 - (i + 1) / 4) + ys[4] * (i + 1) / 4;
          const rangeError = Math.max(Math.abs(enclosed.range[0] - Math.max(chordLeft, chordRight)),
            Math.abs(enclosed.range[1] - Math.min(chordLeft, chordRight)));
          const slopeError = slopeErrorBound(ys[i] - chordLeft, ys[i + 1] - chordRight,
            right - left, enclosed.slope, (ys[4] - ys[0]) / (b - a));
          const rounding = Number.EPSILON * 64 * Math.max(Math.abs(ys[i]), Math.abs(ys[i + 1]),
            Math.abs(enclosed.range[0]), Math.abs(enclosed.range[1]));
          return (Math.min(rangeError, slopeError) + rounding) * pixelHeight <= SAMPLING_POLICY.tolerancePx * 0.75;
        });
        if (bounded) {
          // Leave y unclamped. Viewport sets sampling error, never f(x).
          const last = segments.at(-1);
          const joins = last?.at(-1)?.[0] === a;
          const count = joins ? 1 : 2;
          if (meter.vertices + count > limits.maxVertices) throw new SamplingStop('vertices');
          meter.vertices += count;
          if (joins) last!.push([b, ys[4]]);
          else segments.push([[a, ys[0]], [b, ys[4]]]);
        } else if (interval.depth >= limits.maxDepth || xs[2] === a || xs[2] === b) {
          gap(a, b, interval.depth >= limits.maxDepth ? 'depth' : 'unresolved');
        } else {
          stack.push({ a: xs[2], b, depth: interval.depth + 1 }, { a, b: xs[2], depth: interval.depth + 1 });
        }
      }
      cursor = stack.at(-1)?.a ?? viewport.xMax;
      if (stack.length && (meter.evaluations - chunkEvaluations >= limits.maxChunkEvaluations || performance.now() - chunkStart >= limits.maxChunkMs)) {
        await yieldTask(); yields++; check();
        chunkStart = performance.now(); chunkEvaluations = meter.evaluations;
      }
    }
  } catch (error) {
    if (!(error instanceof SamplingStop)) throw error;
    stopped = error.reason;
    // One final interval covers current and every still unprocessed interval.
    if (cursor < viewport.xMax) gaps.push({ xMin: cursor, xMax: viewport.xMax, reason: stopped });
  }
  const cancelled = stopped === 'cancelled';
  return {
    status: cancelled ? 'cancelled' : stopped || depthLimited ? 'budget-exhausted' : unresolved ? 'unresolved' : 'sampled',
    segments: cancelled ? [] : segments, gaps, diagnostics,
    stats: { evaluations: meter.evaluations - before.evaluations, vertices: cancelled ? 0 : meter.vertices - before.vertices,
      depth, yields, elapsedMs: Math.max(0, performance.now() - start) }, tolerancePx: SAMPLING_POLICY.tolerancePx,
  };
}

/** Public prepared-curve API: exactly the E2.7a evaluator, no per-sample parse. */
export async function sampleExplicitCurve(prepared: PreparedExplicitCurve, viewport: PlotViewport,
  budget: SamplingBudget = {}, control: SamplingControl = {}, meter = createSamplingMeter(budget)): Promise<SampledCurve> {
  const runtime = createCalculatorRuntime();
  const check = () => {
    if (performance.now() - meter.start >= meter.limits.maxTimeMs) throw new SamplingStop('time');
  };
  return sampleNumericalCurve({
    evaluate: (x, remainingMs) => runtime.evaluateExplicitCurve(prepared, x, { maxTimeMs: Math.min(prepared.limits.maxTimeMs, remainingMs) }),
    enclose: createDomainCheck(prepared.rawAst, check, viewport, prepared.limits, prepared.complexMode),
  }, viewport, meter, control);
}
