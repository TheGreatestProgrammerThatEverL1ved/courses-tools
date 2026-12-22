import { useId, useRef, type ReactNode } from 'react';
import type { CurveFitState } from './curve-fit-command.ts';
import { curveFitMessage } from './curve-fit-ui.ts';

export function CurveFitControl({ targetId, navigationError, fallbackMessage, fallbackRetry, alerts, state, available, disabled, fit, retry }: {
  navigationError?:string; fallbackRetry?:()=>void; fallbackMessage?:string; targetId?:string; state: CurveFitState; available: boolean; disabled: boolean; fit: () => void; retry: () => void;
  alerts?: ReactNode;
}) {
  const messageId = useId(), message = curveFitMessage(state);
  const button = useRef<HTMLButtonElement>(null);
  return <div className="plot-curve-fit" data-status={state.status}>
    <fieldset disabled={disabled}>
      <legend className="visually-hidden">Підгонка кривої</legend>
      <button ref={button} type="button" aria-disabled={!available} aria-describedby={[targetId,messageId].filter(Boolean).join(' ')}
        onClick={() => { if (available) fit(); }}>Підлаштувати Y до кривої на поточному X</button>
    </fieldset>
    <p id={messageId} role="status" aria-live="polite" aria-atomic="true"
      className={state.status === 'failed' ? 'plot-fit-error' : undefined}>
      {alerts}<span data-fit-message>{!navigationError&&message}</span>{navigationError?<span className="plot-zoom-error plot-pan-error" role="alert">{navigationError}</span>:!message&&fallbackMessage}{!message&&fallbackRetry&&<button type="button" onClick={fallbackRetry}>Повторити побудову</button>}{state.status === 'failed' && state.failure && <button type="button" onClick={() => { retry(); button.current?.focus(); }}>Відновити обчислення</button>}
    </p>
  </div>;
}
