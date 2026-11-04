import { useState } from 'react';
import type { ZoomDirection } from './viewport.ts';

export function ZoomControls({ zoom, zoomAxis, home, targetId, reportError, disabled, canFitPoint, fitPoint }: {
  zoom: (direction: ZoomDirection) => void; zoomAxis: (axis:'x'|'y',direction:ZoomDirection)=>void; home: () => void; disabled: boolean;
  canFitPoint: boolean; fitPoint: () => void; targetId?:string; reportError:(message:string)=>void;
}) {
  const [axis,setAxis]=useState<'both'|'x'|'y'>('both');
  const scale=(direction:ZoomDirection)=>axis==='both'?zoom(direction):zoomAxis(axis,direction);
  function navigate(action: () => void) {
    try {
      action();
      reportError('');
    } catch (error) { reportError((error as Error).message); }
  }
  function fit() {
    if (!canFitPoint) return;
    try { fitPoint(); reportError(''); }
    catch (error) { reportError((error as Error).message); }
  }
  return <>
    <fieldset className="plot-zoom" disabled={disabled}>
      <legend className="visually-hidden">Масштаб графіка</legend>
      <select aria-label="Вісь масштабу" value={axis} onChange={event=>setAxis(event.target.value as typeof axis)}><option value="both">XY</option><option value="x">X</option><option value="y">Y</option></select>
      <button type="button" aria-label="Збільшити масштаб" title="Збільшити масштаб удвічі" onClick={() => navigate(() => scale('in'))}>+</button>
      <button type="button" aria-label="Зменшити масштаб" title="Зменшити масштаб удвічі" onClick={() => navigate(() => scale('out'))}>−</button>
      <button type="button" aria-label="Початковий вид" title="Початковий вид" onClick={() => navigate(home)}>⌂</button>
      <button type="button" aria-label="Підлаштувати вид до точки" title="Підлаштувати вид до точки" aria-describedby={targetId} aria-disabled={!canFitPoint} onClick={fit}>⊙</button>
    </fieldset>
  </>;
}
