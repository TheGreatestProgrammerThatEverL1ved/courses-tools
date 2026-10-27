import { useState } from 'react';
import type { ZoomDirection } from './viewport.ts';

export function ZoomControls({ zoom, home, disabled, canFitPoint, fitPoint }: {
  zoom: (direction: ZoomDirection) => void; home: () => void; disabled: boolean;
  canFitPoint: boolean; fitPoint: () => void;
}) {
  const [error, setError] = useState('');
  function navigate(action: () => void) {
    try {
      action();
      setError('');
    } catch (error) { setError((error as Error).message); }
  }
  function fit() {
    if (!canFitPoint) return;
    try { fitPoint(); setError(''); }
    catch (error) { setError((error as Error).message); }
  }
  return <>
    <fieldset className="plot-zoom" disabled={disabled}>
      <legend className="visually-hidden">Масштаб графіка</legend>
      <button type="button" aria-label="Збільшити масштаб" title="Збільшити масштаб удвічі" onClick={() => navigate(() => zoom('in'))}>+</button>
      <button type="button" aria-label="Зменшити масштаб" title="Зменшити масштаб удвічі" onClick={() => navigate(() => zoom('out'))}>−</button>
      <button type="button" aria-label="Початковий вид" title="Початковий вид" onClick={() => navigate(home)}>⌂</button>
      <button type="button" aria-label="Підлаштувати вид до точки" title="Підлаштувати вид до точки" aria-disabled={!canFitPoint} onClick={fit}>⊙</button>
    </fieldset>
    {error && <p className="plot-zoom-error" role="alert">{error}</p>}
  </>;
}
