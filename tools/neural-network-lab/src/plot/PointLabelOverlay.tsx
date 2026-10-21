import type { PlotDisplay } from './session.ts';
import { pointLabelScreenPosition } from './point-label-position.ts';

export function PointLabelOverlay({ display }: { display: PlotDisplay }) {
  const { point, viewport: v, pointLabel: label, pointStyle, visible } = display;
  if (!visible || !label.visible || !label.text || !point || !v) return null;
  const [x, y] = point.coordinates;
  if (x < v.xMin || x > v.xMax || y < v.yMin || y > v.yMax) return null;
  // Linear axes, keepAspect=false, no navigation: same transform as JSXGraph
  // 1.13.3 Coords.usr2screen. Use only the accepted point AND its viewport.
  const [sx, sy] = pointLabelScreenPosition(point.coordinates, v);
  const gap = pointStyle.size + 8;
  const right = sx > v.width / 2, above = sy > v.height / 2;
  return <span className="plot-point-label" style={{
    ...(right ? { right: v.width - sx + gap } : { left: sx + gap }),
    ...(above ? { bottom: v.height - sy + gap } : { top: sy + gap }),
    maxWidth: Math.max(1, (right ? sx : v.width - sx) - gap - 4),
    maxHeight: Math.max(1, (above ? sy : v.height - sy) - gap - 4),
  }}>{label.text}</span>;
}
