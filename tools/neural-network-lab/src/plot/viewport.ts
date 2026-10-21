import type { Viewport } from '../state/index.ts';
import { isViewport } from './sampling/contract.ts';

export type ZoomDirection = 'in' | 'out';

/** Scale both ranges about their midpoint, without adding large endpoints;
 * divide first if the full span overflows. Validate the entire candidate before
 * the caller dispatches the existing atomic set-viewport command. */
export function zoomViewport(viewport: Viewport, direction: ZoomDirection,
  extent: Readonly<{ width: number; height: number }>): Viewport {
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
