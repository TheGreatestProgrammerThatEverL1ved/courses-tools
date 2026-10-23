import { useState } from 'react';
import type { DocumentStore } from '../state/index.ts';
import { defaultViewport } from '../state/index.ts';
import { zoomViewport } from './viewport.ts';
import type { ZoomDirection } from './viewport.ts';

export function ZoomControls({ store, extent, disabled, canFitPoint, fitPoint }: {
  store: DocumentStore; extent: () => { width: number; height: number }; disabled: boolean;
  canFitPoint: boolean; fitPoint: () => void;
}) {
  const [error, setError] = useState('');
  function zoom(direction: ZoomDirection) {
    try {
      const viewport = zoomViewport(store.getSnapshot().document.viewport, direction, extent());
      store.dispatch({ type: 'set-viewport', viewport });
      setError('');
    } catch (error) { setError((error as Error).message); }
  }
  function home() {
    store.dispatch({ type: 'set-viewport', viewport: defaultViewport });
    setError('');
  }
  function fit() {
    if (!canFitPoint) return;
    try { fitPoint(); setError(''); }
    catch (error) { setError((error as Error).message); }
  }
  return <>
    <fieldset className="plot-zoom" disabled={disabled}>
      <legend className="visually-hidden">Масштаб графіка</legend>
      <button type="button" aria-label="Збільшити масштаб" title="Збільшити масштаб удвічі" onClick={() => zoom('in')}>+</button>
      <button type="button" aria-label="Зменшити масштаб" title="Зменшити масштаб удвічі" onClick={() => zoom('out')}>−</button>
      <button type="button" aria-label="Початковий вид" title="Початковий вид" onClick={home}>⌂</button>
      <button type="button" aria-label="Підлаштувати вид до точки" title="Підлаштувати вид до точки" aria-disabled={!canFitPoint} onClick={fit}>⊙</button>
    </fieldset>
    {error && <p className="plot-zoom-error" role="alert">{error}</p>}
  </>;
}
