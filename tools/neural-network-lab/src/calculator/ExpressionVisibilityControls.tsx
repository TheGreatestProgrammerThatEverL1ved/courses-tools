import { selectMathItem } from '../state/index.ts';
import { useState } from 'react';
import type { DocumentStore, StoreSnapshot } from '../state/index.ts';
import { selectCanRedo, selectCanUndo } from '../state/index.ts';

export function ExpressionVisibilityControls({ store, snapshot }: { store: DocumentStore; snapshot: StoreSnapshot }) {
  const [error,setError]=useState('');
  const item=selectMathItem(snapshot);if(!item)return null;
  return <div className="expression-visibility-controls">
    <fieldset disabled={snapshot.history.transactionActive}>
      <legend className="visually-hidden">Видимість поточного виразу</legend>
      <div className="expression-visibility-row">
        <label><input type="checkbox" checked={item.visible} aria-describedby="expression-visibility-help"
          onChange={event => {
            try { store.dispatch({ type: 'set-expression-visible', id:item.id, visible: event.target.checked }); setError(''); }
            catch (error) { setError((error as Error).message); }
          }} />Показувати графік</label>
        <div className="style-history">
          <button type="button" aria-label="Скасувати останню зміну документа" title="Скасувати останню зміну документа" disabled={!selectCanUndo(snapshot)} onClick={() => store.undo()}>↶</button>
          <button type="button" aria-label="Повторити останню зміну документа" title="Повторити останню зміну документа" disabled={!selectCanRedo(snapshot)} onClick={() => store.redo()}>↷</button>
        </div>
      </div>
      <p id="expression-visibility-help">{item.visible ? 'Графік увімкнено.' : 'Графік приховано.'} Вираз обчислюється.</p>
    </fieldset>
    {error && <p className="expression-message" role="alert">{error}</p>}
  </div>;
}
