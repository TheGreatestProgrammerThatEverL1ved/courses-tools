import { displayViewport, worldViewport, coordinateSettings } from './coordinates/transform.ts';
import type { Viewport } from '../state/index.ts';
import { isViewport } from './sampling/contract.ts';
import { exact, rounded, add, sub, mul, div, abs, compare } from './viewport-exact.ts';

export type RendererExtent = Readonly<{ width: number; height: number }>;
/** Normalized renderer coordinates: u rightwards, v upwards; may be outside. */
export type ViewportAnchor = Readonly<{ u: number; v: number }>;
export type ClientRect = Readonly<{ left: number; top: number; width: number; height: number }>;
const invalid = () => new RangeError('Не вдалося перетворити вид: некоректні дані, межі або недостатня точність чисел.');
const one = exact(1);
const validExtent = (extent: RendererExtent) => extent && isViewport({
  xMin: -1, xMax: 1, yMin: -1, yMax: 1, ...extent,
});
const validAnchor = (a: ViewportAnchor) => a && Number.isFinite(a.u) && Number.isFinite(a.v);

/** P2, no event access or accumulation. Caller reads deltaMode before deltaY. */
export function normalizeWheelDelta(deltaMode: number, deltaY: number, rendererHeight: number): number {
  if (![0, 1, 2].includes(deltaMode) || !Number.isFinite(deltaY)
    || !validExtent({ width: 1, height: rendererHeight })) throw invalid();
  const result = deltaY * (deltaMode === 0 ? 1 : deltaMode === 1 ? 16 : rendererHeight);
  if (!Number.isFinite(result) || (deltaY !== 0 && result === 0)) throw invalid();
  return result;
}

/** Span factor for an already accumulated CSS-pixel delta. No clamp. */
export function wheelScale(totalDelta: number): number {
  if (!Number.isFinite(totalDelta)) throw invalid();
  // Reduce the exponent first: D-integer*600 is exact (Sterbenz, or integer=0).
  // Dividing a large D by 600 first would lose low exponent bits before exp2.
  const integer = Math.trunc(totalDelta / 600), power = 2 ** integer;
  if (!(power > 0) || !Number.isFinite(power)) throw invalid();
  const fractionalFactor = 2 ** ((totalDelta - integer * 600) / 600);
  const scale = power * fractionalFactor;
  if (!(scale > 0) || !Number.isFinite(scale) || (totalDelta !== 0 && scale === 1)) throw invalid();
  // Subnormal factors can lose a large fraction of the requested zoom while
  // remaining positive. Compare in MIN_VALUE units, where exp2 is normal.
  // 32ε is the minimum geometry envelope; exact subnormal powers still pass.
  if (scale < 2 ** -1022) {
    const idealUnits = (2 ** (integer + 1074)) * fractionalFactor;
    if (Math.abs((scale / Number.MIN_VALUE - idealUnits) / idealUnits) > 32 * Number.EPSILON) throw invalid();
  }
  return scale;
}

/** px=(client-left)*W/rect.width; u=px/W. Cancel W exactly before
 * evaluating, so fractional layout and DPR cannot introduce a second scale. */
export function clientToViewportAnchor(client: Readonly<{ x: number; y: number }>,
  rect: ClientRect, extent: RendererExtent): ViewportAnchor {
  if (!client || !rect || !validExtent(extent)
    || ![client.x, client.y, rect.left, rect.top, rect.width, rect.height].every(Number.isFinite)
    || rect.width <= 0 || rect.height <= 0
    || Math.floor(rect.width) !== extent.width || Math.floor(rect.height) !== extent.height) throw invalid();
  const u = rounded(div(sub(exact(client.x), exact(rect.left)), exact(rect.width)));
  const v = rounded(sub(one, div(sub(exact(client.y), exact(rect.top)), exact(rect.height))));
  if (!Number.isFinite(u) || !Number.isFinite(v)) throw invalid();
  return { u, v };
}

/** P1: initial world anchor is attached to the current normalized anchor.
 * All four bounds are checked before returning; RangeError is atomic failure.
 * Error envelope and exact-real interpretation: VIEWPORT_NAVIGATION_CONTRACT. */
export function transformViewport(viewport: Viewport, initial: ViewportAnchor, current: ViewportAnchor,
  scale: number, extent: RendererExtent, selectedAxis?: 'x' | 'y'): Viewport {
  if (viewport?.coordinates) return worldViewport(transformViewport(displayViewport({...viewport,...extent}),initial,current,scale,extent,selectedAxis),viewport);
  if (!viewport || !validExtent(extent) || !isViewport({ ...viewport, ...extent })
    || !validAnchor(initial) || !validAnchor(current) || !(scale > 0) || !Number.isFinite(scale)) throw invalid();
  if (scale === 1 && initial.u === current.u && initial.v === current.v) return viewport;
  function axis(min: number, max: number, a0: number, a1: number): readonly [number, number] {
    const lo = exact(min), hi = exact(max), span = sub(hi, lo);
    const anchor = add(lo, mul(exact(a0), span)), desiredSpan = mul(exact(scale), span);
    const low = rounded(sub(anchor, mul(exact(a1), desiredSpan)));
    const high = rounded(add(anchor, mul(sub(one, exact(a1)), desiredSpan)));
    if (!Number.isFinite(low) || !Number.isFinite(high) || !(low < high)) throw invalid();
    const l = exact(low), h = exact(high), range = sub(h, l);
    if (scale !== 1 && compare(range, span) === 0) throw invalid();
    const ratios = [one, div(abs(lo), span), div(abs(hi), span), div(abs(anchor), span),
      div(abs(l), range), div(abs(h), range), div(abs(anchor), range)];
    const magnitude = ratios.reduce((a, b) => compare(a, b) >= 0 ? a : b);
    const envelope = add(mul(exact(32 * Number.EPSILON), magnitude), div(exact(8 * Number.MIN_VALUE), range));
    const cap = exact(2 ** -26), tolerance = compare(envelope, cap) < 0 ? envelope : cap;
    const scaleError = abs(sub(div(range, desiredSpan), one));
    const anchorError = abs(sub(div(sub(anchor, l), range), exact(a1)));
    if (compare(scaleError, tolerance) > 0 || compare(anchorError, tolerance) > 0) throw invalid();
    return [low, high];
  }
  const [xMin, xMax] = selectedAxis === 'y' ? [viewport.xMin, viewport.xMax] : axis(viewport.xMin, viewport.xMax, initial.u, current.u);
  const [yMin, yMax] = selectedAxis === 'x' ? [viewport.yMin, viewport.yMax] : axis(viewport.yMin, viewport.yMax, initial.v, current.v);
  const candidate = { xMin, xMax, yMin, yMax };
  if (!isViewport({ ...candidate, ...extent })) throw invalid();
  return candidate;
}

/** Visible axes only; distances use CSS pixels, including fractional layout. */
export function wheelAxis(viewport: Viewport, client: Readonly<{x:number;y:number}>, rect: ClientRect): 'x'|'y'|undefined {
  if (![client.x,client.y,rect.left,rect.top,rect.width,rect.height].every(Number.isFinite)
    || rect.width<=0 || rect.height<=0 || client.x<rect.left || client.x>rect.left+rect.width || client.y<rect.top || client.y>rect.top+rect.height) return;
  const settings=coordinateSettings(viewport);
  if(viewport.coordinates)viewport=displayViewport({...viewport,width:Math.floor(rect.width),height:Math.floor(rect.height)});
  const dx=settings.x.visible&&viewport.yMin<=0&&viewport.yMax>=0 ? Math.abs(client.y-rect.top-viewport.yMax/(viewport.yMax-viewport.yMin)*rect.height) : Infinity;
  const dy=settings.y.visible&&viewport.xMin<=0&&viewport.xMax>=0 ? Math.abs(client.x-rect.left+viewport.xMin/(viewport.xMax-viewport.xMin)*rect.width) : Infinity;
  if (Math.min(dx,dy)>12) return;
  return dx<=dy?'x':'y';
}
