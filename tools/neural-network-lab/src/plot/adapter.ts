import type { PlotViewport, Point } from './sampling/contract.ts';
import type { NumericPoint } from '../math/contract.ts';
import { copyCurveStyle, curveAttributes, defaultCurveStyle, sameCurveStyle } from './styles.ts';
import { copyPointStyle, defaultPointStyle, pointAttributes, samePointStyle } from './styles.ts';
import type { PointStyle } from './styles.ts';
import type { CurveStyle } from './styles.ts';

export interface NumericObject { readonly rendNode?: Element; setAttribute(attributes: Record<string, unknown>): unknown }

export interface NumericBoard<T = unknown> {
  create(kind: 'curve' | 'point', parents: [number[], number[]] | [number, number], attributes: Record<string, unknown>): T;
  removeObject(object: T): unknown;
  suspendUpdate(): unknown;
  unsuspendUpdate(): unknown;
  resizeContainer(width: number, height: number, keepCss: boolean): unknown;
  setBoundingBox(box: [number, number, number, number], keepAspect: boolean): unknown;
}

/** Only trusted numerical geometry (accepted or a clipped visual preview)
 * crosses this boundary. Copies isolate immutable data from JSXGraph arrays. */
export function numericSegments(segments: readonly (readonly Point[])[]): [number[], number[]][] {
  return segments.map(segment => {
    if (segment.length < 2 || segment.some(([x, y], i) => !Number.isFinite(x) || !Number.isFinite(y)
      || (i > 0 && x <= segment[i - 1][0]))) throw new RangeError('Некоректний числовий сегмент.');
    return [segment.map(p => p[0]), segment.map(p => p[1])];
  });
}

export function createNumericRenderer<T extends NumericObject>(board: NumericBoard<T>, free: () => void, itemId?:string) {
  let objects: T[] = [], disposed = false;
  let currentGeometry: readonly (readonly Point[])[] | NumericPoint | undefined, currentViewport: PlotViewport | undefined;
  let currentStyle = defaultCurveStyle, currentPointStyle = defaultPointStyle;
  let currentVisible = true;
  function clear() { for (const object of objects) board.removeObject(object); objects = []; }
  return {
    render(geometry: readonly (readonly Point[])[] | NumericPoint, viewport?: PlotViewport, style: CurveStyle = defaultCurveStyle, pointStyle: PointStyle = defaultPointStyle, visible = true) {
      if (disposed) return;
      if (typeof visible !== 'boolean') throw new TypeError('Видимість графіка має бути boolean.');
      const validatedStyle = copyCurveStyle(style);
      const validatedPointStyle = copyPointStyle(pointStyle);
      if (geometry === currentGeometry && viewport === currentViewport) {
        const isPoint = 'kind' in geometry;
        const styleChanged = isPoint ? !samePointStyle(currentPointStyle, validatedPointStyle) : !sameCurveStyle(currentStyle, validatedStyle);
        if (styleChanged || currentVisible !== visible) {
          const attributes: Record<string, unknown> = styleChanged ? (isPoint ? pointAttributes(validatedPointStyle) : curveAttributes(validatedStyle)) : {};
          if (currentVisible !== visible) attributes.visible = visible;
          board.suspendUpdate();
          try { for (const object of objects) object.setAttribute(attributes); }
          finally { board.unsuspendUpdate(); }
        }
        currentStyle = validatedStyle; currentPointStyle = validatedPointStyle; currentVisible = visible;
        return;
      }
      const point = 'kind' in geometry ? geometry : undefined;
      if (point && (point.kind !== 'point' || !Array.isArray(point.coordinates) || point.coordinates.length !== 2
        || !point.coordinates.every(n => typeof n === 'number' && Number.isFinite(n)))) throw new RangeError('Некоректна числова точка.');
      const data = point ? [] : numericSegments(geometry as readonly (readonly Point[])[]);
      board.suspendUpdate();
      try {
        clear();
        if (viewport) {
          // setBoundingBox re-reads the container's DOM dimensions. Keep the
          // inner renderer at the exact integer extent used by sampling and
          // labels, even when its outer host has a fractional CSS rectangle.
          board.resizeContainer(viewport.width, viewport.height, false);
          board.setBoundingBox([viewport.xMin, viewport.yMax, viewport.xMax, viewport.yMin], false);
        }
        for (const parents of data) objects.push(board.create('curve', parents, {
          name: '', ...curveAttributes(validatedStyle), visible,
          highlight: false, fixed: true, withLabel: false,
          doAdvancedPlot: false, doAdvancedPlotOld: false, RDPsmoothing: false,
        }));
        if (point) objects.push(board.create('point', [...point.coordinates], {
          // Setting face again makes JSXGraph replace the SVG node, even for the same face.
          name: '', face: 'o', sizeUnit: 'screen', cssClass: 'numeric-plot-point', ...pointAttributes(validatedPointStyle), visible,
          highlight: false, fixed: true, withLabel: false, showInfobox: false,
        }));
        if(itemId)for(const object of objects)object.rendNode?.setAttribute('data-item-id',itemId);
        currentGeometry = geometry; currentViewport = viewport; currentStyle = validatedStyle; currentPointStyle = validatedPointStyle;
        currentVisible = visible;
      } finally { board.unsuspendUpdate(); }
    },
    dispose() { if (disposed) return; disposed = true; clear(); free(); },
  };
}
