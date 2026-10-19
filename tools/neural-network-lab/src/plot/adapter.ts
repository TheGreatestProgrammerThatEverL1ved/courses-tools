import type { PlotViewport, Point } from './sampling/contract.ts';

export interface NumericBoard<T = unknown> {
  create(kind: 'curve', parents: [number[], number[]], attributes: Record<string, unknown>): T;
  removeObject(object: T): unknown;
  suspendUpdate(): unknown;
  unsuspendUpdate(): unknown;
  resizeContainer(width: number, height: number, keepCss: boolean): unknown;
  setBoundingBox(box: [number, number, number, number], keepAspect: boolean): unknown;
}

/** Only trusted, accepted numerical geometry crosses this boundary. Copies
 * isolate frozen Worker publications from JSXGraph's mutable data arrays. */
export function numericSegments(segments: readonly (readonly Point[])[]): [number[], number[]][] {
  return segments.map(segment => {
    if (segment.length < 2 || segment.some(([x, y], i) => !Number.isFinite(x) || !Number.isFinite(y)
      || (i > 0 && x <= segment[i - 1][0]))) throw new RangeError('Некоректний числовий сегмент.');
    return [segment.map(p => p[0]), segment.map(p => p[1])];
  });
}

export function createNumericRenderer<T>(board: NumericBoard<T>, free: () => void) {
  let objects: T[] = [], disposed = false;
  function clear() { for (const object of objects) board.removeObject(object); objects = []; }
  return {
    render(segments: readonly (readonly Point[])[], viewport?: PlotViewport) {
      if (disposed) return;
      const data = numericSegments(segments);
      board.suspendUpdate();
      try {
        clear();
        if (viewport) {
          board.resizeContainer(viewport.width, viewport.height, true);
          board.setBoundingBox([viewport.xMin, viewport.yMax, viewport.xMax, viewport.yMin], false);
        }
        for (const parents of data) objects.push(board.create('curve', parents, {
          name: '', strokeColor: 'var(--color-focus)', strokeWidth: 2,
          highlight: false, fixed: true, withLabel: false,
          doAdvancedPlot: false, doAdvancedPlotOld: false, RDPsmoothing: false,
        }));
      } finally { board.unsuspendUpdate(); }
    },
    dispose() { if (disposed) return; disposed = true; clear(); free(); },
  };
}
