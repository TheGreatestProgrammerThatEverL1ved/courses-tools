import { selectMathItem, requireMathItem } from '../state/index.ts';
import { CURVE_LABEL_MAX_LENGTH } from '../plot/curve-label.ts';
import type { CurveLabel } from '../plot/curve-label.ts';
import { useState } from 'react';
import type { DocumentStore, StoreSnapshot } from '../state/index.ts';
import { selectCanRedo, selectCanUndo } from '../state/index.ts';
import type { CurveStyle } from '../plot/styles.ts';

export function CurveStyleControls({ store, snapshot }: { store: DocumentStore; snapshot: StoreSnapshot }) {
  const [error,setError]=useState('');
  const item=selectMathItem(snapshot);if(!item)return null;const id=item.id,style=item.curveStyle;
  function change(patch: Partial<CurveStyle>) {
    try { store.dispatch({ type: 'set-curve-style', id, style: { ...requireMathItem(store.getSnapshot().document,id).curveStyle, ...patch } }); setError(''); }
    catch (error) { setError((error as Error).message); }
  }
  function changeLabel(patch: Partial<CurveLabel>) {
    try { store.dispatch({ type: 'set-curve-label', id, label: { ...requireMathItem(store.getSnapshot().document,id).curveLabel, ...patch } }); setError(''); }
    catch (error) { setError((error as Error).message); }
  }
  return <details className="curve-style-controls">
    <summary>Вигляд кривої</summary>
    <fieldset disabled={snapshot.history.transactionActive}>
      <legend>Лінія поточного виразу</legend>
      <p className="curve-style-help">Ці налаштування застосовуються до кривої. Стиль точки зберігається окремо.</p>
      <label>Колір лінії<select aria-label="Колір лінії" value={style.color === 'theme' ? 'theme' : 'custom'} onChange={event => change({ color: event.target.value === 'theme' ? 'theme' : '#c74440' })}>
        <option value="theme">Із теми</option><option value="custom">Власний</option>
      </select></label>
      {style.color !== 'theme' && <label>Власний колір<input type="color" value={style.color} onChange={event => change({ color: event.target.value as CurveStyle['color'] })} /></label>}
      <label>Товщина лінії (px)<input type="number" min="1" max="12" step="0.5" value={style.width}
        onChange={event => change({ width: event.target.valueAsNumber })} /></label>
      <label>Непрозорість лінії<input type="range" min="0" max="1" step="0.05" value={style.opacity}
        onChange={event => change({ opacity: event.target.valueAsNumber })} /><output>{Math.round(style.opacity * 100)}%</output></label>
      <label>Стиль лінії<select value={style.line} onChange={event => change({ line: event.target.value as CurveStyle['line'] })}>
        <option value="solid">Суцільна</option><option value="dashed">Штрихова</option><option value="dotted">Крапкова</option>
      </select></label>
      <label>Текст підпису кривої<input type="text" value={item.curveLabel.text} maxLength={CURVE_LABEL_MAX_LENGTH}
        aria-describedby="curve-label-help" onChange={event => changeLabel({ text: event.target.value })} /></label>
      <label><input type="checkbox" checked={item.curveLabel.visible}
        onChange={event => changeLabel({ visible: event.target.checked })} />Показувати підпис кривої</label>
      <p id="curve-label-help" className="curve-style-help">До {CURVE_LABEL_MAX_LENGTH} символів (емодзі може займати два місця). Порожній підпис не показується.</p>
      <div className="style-history">
        <button type="button" aria-label="Скасувати останню зміну документа" title="Скасувати останню зміну документа" disabled={!selectCanUndo(snapshot)} onClick={() => store.undo()}>Скасувати</button>
        <button type="button" aria-label="Повторити останню зміну документа" title="Повторити останню зміну документа" disabled={!selectCanRedo(snapshot)} onClick={() => store.redo()}>Повторити</button>
      </div>
    </fieldset>
    {error && <p className="expression-message" role="alert">{error}</p>}
  </details>;
}
