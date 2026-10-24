import { useId, useRef } from 'react';
import type { CurveFitState } from './curve-fit-command.ts';
import { curveFitMessage } from './curve-fit-ui.ts';

export function CurveFitControl({ state, available, disabled, fit, retry }: {
  state: CurveFitState; available: boolean; disabled: boolean; fit: () => void; retry: () => void;
}) {
  const messageId = useId(), message = curveFitMessage(state);
  const button = useRef<HTMLButtonElement>(null);
  return <div className="plot-curve-fit" data-status={state.status}>
    <fieldset disabled={disabled}>
      <legend className="visually-hidden">Підгонка кривої</legend>
      <button ref={button} type="button" aria-disabled={!available} aria-describedby={messageId}
        onClick={() => { if (available) fit(); }}>Підлаштувати Y до кривої на поточному X</button>
      {state.status === 'failed' && state.failure && <button type="button" onClick={() => { retry(); button.current?.focus(); }}>Відновити обчислення</button>}
    </fieldset>
    <p id={messageId} role={message ? 'status' : undefined} aria-live="polite" aria-atomic="true"
      className={state.status === 'failed' ? 'plot-fit-error' : undefined}>{message}</p>
  </div>;
}
