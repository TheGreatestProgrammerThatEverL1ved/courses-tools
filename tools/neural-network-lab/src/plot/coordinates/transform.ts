import type { Viewport } from '../../state/document.ts';
import { defaultCoordinates } from './settings.ts';
export const coordinateSettings = (v: Viewport) => v.coordinates ?? defaultCoordinates;
export function axisForward(value: number, scale: 'linear'|'log'): number {
  if (!Number.isFinite(value) || scale === 'log' && value <= 0) return NaN;
  return scale === 'log' ? Math.log10(value) : value;
}
export function axisInverse(value: number, scale: 'linear'|'log'): number {
  const result = scale === 'log' ? 10 ** value : value;
  return Number.isFinite(result) && (scale !== 'log' || result > 0) ? result : NaN;
}
export function displayViewport<T extends Viewport>(v: T): Omit<T,'coordinates'> {
  const { coordinates, ...rest } = v, s = coordinateSettings(v);
  const projected={ ...rest, xMin: axisForward(v.xMin,s.x.scale), xMax: axisForward(v.xMax,s.x.scale),
    yMin: axisForward(v.yMin,s.y.scale), yMax: axisForward(v.yMax,s.y.scale) };
  const extent=v as T&{width?:number;height?:number};
  if(s.grid==='polar'&&extent.width&&extent.height){
    const ux=(v.xMax-v.xMin)/extent.width,uy=(v.yMax-v.yMin)/extent.height,unit=Math.max(ux,uy);
    if(Math.abs(ux-uy)>64*Number.EPSILON*unit){
      const cx=v.xMin/2+v.xMax/2,cy=v.yMin/2+v.yMax/2,hx=unit*extent.width/2,hy=unit*extent.height/2;
      return {...projected,xMin:cx-hx,xMax:cx+hx,yMin:cy-hy,yMax:cy+hy};
    }
  }
  return projected;
}
export function worldViewport(v: Viewport, original: Viewport): Viewport {
  const s = coordinateSettings(original),previous=displayViewport({xMin:original.xMin,xMax:original.xMax,yMin:original.yMin,yMax:original.yMax,coordinates:original.coordinates});
  const inverse=(key:'xMin'|'xMax'|'yMin'|'yMax')=>v[key]===previous[key]?original[key]:axisInverse(v[key],key[0]==='x'?s.x.scale:s.y.scale);
  const result = { xMin: inverse('xMin'), xMax: inverse('xMax'),
    yMin: inverse('yMin'), yMax: inverse('yMax'),
    ...(original.coordinates ? { coordinates: original.coordinates } : {}) };
  if (![result.xMin,result.xMax,result.yMin,result.yMax].every(Number.isFinite)
    || result.xMin >= result.xMax || result.yMin >= result.yMax) throw new RangeError('Неможливе зворотне перетворення координат.');
  const projected=displayViewport(result);
  for(const axis of ['x','y'] as const){
    const min=`${axis}Min` as const,max=`${axis}Max` as const,span=v[max]-v[min];
    const tolerance=Math.min(2**-26,256*Number.EPSILON*Math.max(1,Math.abs(v[min]),Math.abs(v[max]))/span);
    if(!(projected[min]<projected[max])||Math.max(Math.abs(projected[min]-v[min]),Math.abs(projected[max]-v[max]))/span>tolerance)throw new RangeError('Недостатня точність зворотного перетворення координат.');
  }
  return (['xMin','xMax','yMin','yMax'] as const).every(k=>result[k]===original[k])?original:result;
}
export function displayPoint(p: readonly [number,number], v: Viewport): readonly [number,number] {
  const s = coordinateSettings(v); return [axisForward(p[0],s.x.scale),axisForward(p[1],s.y.scale)];
}
export function worldPoint(p: readonly [number,number], v: Viewport): readonly [number,number] {
  const s = coordinateSettings(v); return [axisInverse(p[0],s.x.scale),axisInverse(p[1],s.y.scale)];
}
export function pointToAnchor(p: readonly [number,number], v: Viewport) {
  const d = displayViewport(v), [x,y] = displayPoint(p,v);
  return { u:(x-d.xMin)/(d.xMax-d.xMin), v:(y-d.yMin)/(d.yMax-d.yMin) };
}
export function anchorToPoint(a: Readonly<{u:number;v:number}>, v: Viewport): readonly [number,number] {
  const d=displayViewport(v);return worldPoint([d.xMin+a.u*(d.xMax-d.xMin),d.yMin+a.v*(d.yMax-d.yMin)],v);
}

/** Polar grids preserve the requested mathematical bounds and extend the view
 * symmetrically to maintain equal CSS-pixel units, including after resize. */
export function planeViewport<T extends Viewport&{width:number;height:number}>(v:T):T {
  if(coordinateSettings(v).grid!=='polar')return v;
  return {...v,...worldViewport(displayViewport(v),v)};
}
