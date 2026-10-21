import { useMemo } from 'react';
import type { PlotDisplay } from './session.ts';
import { curveLabelScreenPosition } from './curve-label-position.ts';

export function CurveLabelOverlay({ display }: { display: PlotDisplay }) {
  const { curve, viewport: v, curveLabel: label, visible, phase } = display;
  // Label-only updates reuse this placement and the accepted geometry references.
  const anchor = useMemo(() => curve && v ? curveLabelScreenPosition(curve.segments, v) : undefined, [curve, v]);
  if (!visible || !label.visible || !label.text || !anchor || !v
    || (phase !== 'ready' && phase !== 'partial')) return null;
  const [sx, sy] = anchor, gap = 8;
  const right = sx > v.width / 2, above = sy > v.height / 2;
  return <span className="plot-curve-label" style={{
    ...(right ? { right: v.width - sx + gap } : { left: sx + gap }),
    ...(above ? { bottom: v.height - sy + gap } : { top: sy + gap }),
    maxWidth: Math.max(1, (right ? sx : v.width - sx) - gap - 4),
    maxHeight: Math.max(1, (above ? sy : v.height - sy) - gap - 4),
  }}>{label.text}</span>;
}
