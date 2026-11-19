import { displayViewport, displayPoint, worldViewport } from './coordinates/transform.ts';
import type { Viewport } from '../state/index.ts';
import { isViewport } from './sampling/contract.ts';

export type ZoomDirection = 'in' | 'out';

/** Center the accepted point, allowing Float64 roundoff but rejecting visible
 * scale/center loss. The error contract is documented in plot/README.md. */
export function fitPointViewport(viewport: Viewport, point: readonly [number, number],
  extent: Readonly<{ width: number; height: number }>): Viewport {
  if (viewport.coordinates) return worldViewport(fitPointViewport(displayViewport({...viewport,...extent}),displayPoint(point,viewport),extent),viewport);
  const invalid = () => new RangeError('Не вдалося підлаштувати вид до точки: межі або збереження масштабу неможливі з поточною точністю чисел.');
  if (!isViewport({ ...viewport, ...extent }) || !point.every(Number.isFinite)) throw invalid();
  function axis(min: number, max: number, center: number): readonly [number, number] {
    const span = max - min, half = span / 2;
    // A conservative envelope for half/endpoints/span/projection rounding;
    // the absolute term also covers gradual underflow. Never use a tolerance
    // based on large coordinates alone: retain at least 26 geometric bits.
    const roundoff = 8 * Number.EPSILON * Math.max(span, Math.abs(center)) + 4 * Number.MIN_VALUE;
    const tolerance = Math.min(Math.sqrt(Number.EPSILON), roundoff / span);
    const centered = (lo: number, hi: number, width: number) => lo < center && center < hi
      && Math.abs((center - lo) / width - 0.5) <= tolerance;
    // Rounded decimal endpoints need not have an exactly representable
    // midpoint. Recognize their center before recomputing and drifting bounds.
    if (centered(min, max, span)) return [min, max];
    const lo = center - half, hi = center + half;
    const nextSpan = hi - lo;
    if (!(Math.abs(nextSpan - span) / span <= tolerance) || !centered(lo, hi, nextSpan)) throw invalid();
    return [lo, hi];
  }
  const [xMin, xMax] = axis(viewport.xMin, viewport.xMax, point[0]);
  const [yMin, yMax] = axis(viewport.yMin, viewport.yMax, point[1]);
  const candidate = { xMin, xMax, yMin, yMax };
  if (!isViewport({ ...candidate, ...extent })) throw invalid();
  return candidate;
}

/** Translate from the gesture's original bounds, never accumulated moves.
 * Screen Y grows down, so dragging down increases both Y bounds. */
export function panViewport(viewport: Viewport, delta: Readonly<{ x: number; y: number }>,
  extent: Readonly<{ width: number; height: number }>): Viewport {
  if (viewport.coordinates) return worldViewport(panViewport(displayViewport({...viewport,...extent}),delta,extent),viewport);
  const invalid = () => new RangeError('Не вдалося зсунути графік: межі або точність чисел виходять за допустимий діапазон графіка.');
  if (!isViewport({ ...viewport, ...extent }) || !Number.isFinite(delta.x) || !Number.isFinite(delta.y)) throw invalid();
  function axis(min: number, max: number, pixels: number, size: number): readonly [number, number] {
    // Prefer the pixel fraction (exact for common half/quarter drags), but
    // divide span first if that fraction underflows or overflows.
    const units = (max - min) / size;
    const fraction = pixels / size;
    const offset = fraction !== 0 && Number.isFinite(fraction) ? fraction * (max - min) : pixels * units;
    const translate = (bound: number) => Number.isFinite(offset) ? bound + offset
      // A non-representable offset can still have representable endpoints.
      : (bound / 2 + (pixels / 2) * units) * 2;
    return [translate(min), translate(max)];
  }
  const [xMin, xMax] = axis(viewport.xMin, viewport.xMax, -delta.x, extent.width);
  const [yMin, yMax] = axis(viewport.yMin, viewport.yMax, delta.y, extent.height);
  const candidate = { xMin, xMax, yMin, yMax };
  if (!isViewport({ ...candidate, ...extent })) throw invalid();
  return candidate;
}

/** Scale both ranges about their midpoint, without adding large endpoints;
 * divide first if the full span overflows. Validate the entire candidate before
 * the caller dispatches the existing atomic set-viewport command. */
export function zoomViewport(viewport: Viewport, direction: ZoomDirection,
  extent: Readonly<{ width: number; height: number }>): Viewport {
  if (viewport.coordinates) return worldViewport(zoomViewport(displayViewport({...viewport,...extent}),direction,extent),viewport);
  function axis(min: number, max: number): readonly [number, number] {
    const divisor = direction === 'in' ? 4 : 2;
    const span = max - min;
    const offset = Number.isFinite(span) ? span / divisor : max / divisor - min / divisor;
    return direction === 'in' ? [min + offset, max - offset] : [min - offset, max + offset];
  }
  const [xMin, xMax] = axis(viewport.xMin, viewport.xMax);
  const [yMin, yMax] = axis(viewport.yMin, viewport.yMax);
  const candidate = { xMin, xMax, yMin, yMax };
  if (!isViewport({ ...candidate, ...extent })
    || (xMin === viewport.xMin && xMax === viewport.xMax)
    || (yMin === viewport.yMin && yMax === viewport.yMax)) {
    throw new RangeError('Не вдалося змінити масштаб: межі або точність чисел виходять за допустимий діапазон графіка.');
  }
  return candidate;
}
