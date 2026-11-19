import { displayViewport, displayPoint } from './coordinates/transform.ts';
import type { PlotViewport, Point } from './sampling/contract.ts';

function screenDistance(distance: number, span: number, pixels: number): number {
  // isViewport guarantees finite positive span and pixels/span. Normalize
  // before multiplying; below one pixel, use the scale first so a tiny
  // normalized fraction cannot underflow before multiplication by pixels.
  return distance < span / pixels ? distance * (pixels / span) : (distance / span) * pixels;
}

/** Accepted isViewport viewport and a finite point within its bounds.
 * Linear axes, keepAspect=false; returns pixels without clamping or mutation. */
export function pointLabelScreenPosition([x, y]: Point, viewport: PlotViewport): Point {
  if (viewport.coordinates) return pointLabelScreenPosition(displayPoint([x,y],viewport),displayViewport(viewport));
  return [
    screenDistance(x - viewport.xMin, viewport.xMax - viewport.xMin, viewport.width),
    screenDistance(viewport.yMax - y, viewport.yMax - viewport.yMin, viewport.height),
  ];
}
