import { selectMathItem, requireMathItem } from '../state/index.ts';
import { useState } from 'react';
import type { DocumentStore, StoreSnapshot } from '../state/index.ts';
import { selectCanRedo, selectCanUndo } from '../state/index.ts';
import type { PointStyle } from '../plot/styles.ts';
import { POINT_LABEL_MAX_LENGTH } from '../plot/point-label.ts';
import type { PointLabel } from '../plot/point-label.ts';

export function PointStyleControls({ store, snapshot }: { store: DocumentStore; snapshot: StoreSnapshot }) {
  const [error,setError]=useState('');
  const item=selectMathItem(snapshot);if(!item)return null;const id=item.id,style=item.pointStyle;
  function change(patch: Partial<PointStyle>) {
    try { store.dispatch({ type: 'set-point-style', id, style: { ...requireMathItem(store.getSnapshot().document,id).pointStyle, ...patch } }); setError(''); }
    catch (error) { setError((error as Error).message); }
  }
  function changeLabel(patch: Partial<PointLabel>) {
    try { store.dispatch({ type: 'set-point-label', id, label: { ...requireMathItem(store.getSnapshot().document,id).pointLabel, ...patch } }); setError(''); }
    catch (error) { setError((error as Error).message); }
  }
  return <details className="point-style-controls">
    <summary>Вигляд точки</summary>
    <fieldset disabled={snapshot.history.transactionActive}>
      <legend>Маркер поточного виразу</legend>
      <p className="curve-style-help">Ці налаштування застосовуються до точки або всіх маркерів її набору. Лінія з’єднання використовує вигляд кривої.</p>
      <label>Колір точки<select value={style.color === 'theme' ? 'theme' : 'custom'} onChange={event => change({ color: event.target.value === 'theme' ? 'theme' : '#c74440' })}>
        <option value="theme">Із теми</option><option value="custom">Власний</option>
      </select></label>
      {style.color !== 'theme' && <label>Власний колір точки<input type="color" value={style.color} onChange={event => change({ color: event.target.value as PointStyle['color'] })} /></label>}
      <label>Розмір точки (px)<input type="number" min="1" max="20" step="0.5" value={style.size}
        onChange={event => change({ size: event.target.valueAsNumber })} /></label>
      <label>Непрозорість точки<input type="range" min="0" max="1" step="0.05" value={style.opacity}
        onChange={event => change({ opacity: event.target.valueAsNumber })} /><output>{Math.round(style.opacity * 100)}%</output></label>
      <label>Маркер точки<select value={style.marker} onChange={event => change({ marker: event.target.value as PointStyle['marker'] })}>
        <option value="filled">Заповнений круг</option><option value="open">Порожній круг</option>
      </select></label>
      <label><input type="checkbox" checked={!!item.connectPoints} onChange={event=>{try{store.dispatch({type:'set-point-connections',id,enabled:event.target.checked});setError('');}catch(e){setError((e as Error).message);}}}/>З’єднати точки набору</label>
      <label>Текст підпису точки<input type="text" value={item.pointLabel.text} maxLength={POINT_LABEL_MAX_LENGTH}
        aria-describedby="point-label-help" onChange={event => changeLabel({ text: event.target.value })} /></label>
      <label><input type="checkbox" checked={item.pointLabel.visible}
        onChange={event => changeLabel({ visible: event.target.checked })} />Показувати підпис точки</label>
      <p id="point-label-help" className="curve-style-help">До {POINT_LABEL_MAX_LENGTH} символів (емодзі може займати два місця). Порожній підпис не показується.</p>
      <div className="style-history">
        <button type="button" aria-label="Скасувати останню зміну документа" title="Скасувати останню зміну документа" disabled={!selectCanUndo(snapshot)} onClick={() => store.undo()}>Скасувати</button>
        <button type="button" aria-label="Повторити останню зміну документа" title="Повторити останню зміну документа" disabled={!selectCanRedo(snapshot)} onClick={() => store.redo()}>Повторити</button>
      </div>
    </fieldset>
    {error && <p className="expression-message" role="alert">{error}</p>}
  </details>;
}
