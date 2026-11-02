import { isViewport } from '../../../src/plot/sampling/contract.ts';
import type { PlotViewport } from '../../../src/plot/sampling/contract.ts';

export type SamplingPlan = Readonly<{
  displayTarget: PlotViewport; samplingViewport: PlotViewport;
  factor: 1 | 2 | 3; requestedFactor: 1 | 2 | 3;
  policy: 'centered-spans/equal-px-world/production-default/0.5';
  fallback?: 'numeric-or-dimension-limit' | 'scale-roundoff';
}>;

// Both spans and integer pixel dimensions grow together. The sampler therefore
// sees the same px/world and tolerance, but a 4x/9x world rectangle. No budget
// increase, cap, clamp or retry with a smaller hidden expansion.
export function samplingPlan(v: PlotViewport, factor: 1 | 2 | 3): SamplingPlan {
  const policy = 'centered-spans/equal-px-world/production-default/0.5' as const;
  const base = {displayTarget: v, requestedFactor: factor, policy};
  if (factor === 1) return Object.freeze({...base, samplingViewport: v, factor});
  const dx = (v.xMax - v.xMin) * (factor - 1) / 2;
  const dy = (v.yMax - v.yMin) * (factor - 1) / 2;
  const expanded = Object.freeze({xMin: v.xMin-dx, xMax: v.xMax+dx,
    yMin: v.yMin-dy, yMax: v.yMax+dy, width: v.width*factor, height: v.height*factor});
  const fallback = !isViewport(expanded) ? 'numeric-or-dimension-limit'
    : expanded.width/(expanded.xMax-expanded.xMin) < v.width/(v.xMax-v.xMin)
      || expanded.height/(expanded.yMax-expanded.yMin) < v.height/(v.yMax-v.yMin) ? 'scale-roundoff' : undefined;
  return Object.freeze({...base, samplingViewport: fallback ? v : expanded, factor: fallback ? 1 : factor, ...(fallback ? {fallback} : {})});
}
