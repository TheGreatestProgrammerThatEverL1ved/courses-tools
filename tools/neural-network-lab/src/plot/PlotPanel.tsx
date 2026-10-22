import { CurveLabelOverlay } from './CurveLabelOverlay.tsx';
import { useLayoutEffect, useRef, useState } from 'react';
import type { DocumentStore } from '../state/index.ts';
import { createComputationScheduler } from '../workers/scheduler.ts';
import { mountPlotBoard } from './board.ts';
import { createPlotSession } from './session.ts';
import type { PlotDisplay } from './session.ts';
import { defaultCurveStyle, defaultPointStyle } from './styles.ts';
import { PointLabelOverlay } from './PointLabelOverlay.tsx';
import { ZoomControls } from './ZoomControls.tsx';
import { mountMousePan } from './pan.ts';

export function PlotPanel({ store, transactionActive }: { store: DocumentStore; transactionActive: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const session = useRef<ReturnType<typeof createPlotSession> | null>(null);
  const [panError, setPanError] = useState('');
  const [state, setState] = useState<PlotDisplay>({ phase: 'empty', message: 'Введіть вираз у панелі «Функції».', style: defaultCurveStyle, pointStyle: defaultPointStyle, visible: store.getSnapshot().document.expressionVisible, pointLabel: store.getSnapshot().document.pointLabel, curveLabel: store.getSnapshot().document.curveLabel });
  useLayoutEffect(() => {
    const renderer = mountPlotBoard(host.current!);
    const current = createPlotSession(store, createComputationScheduler(), next => {
      renderer.render(next.point ?? next.curve?.segments ?? [], next.viewport, next.style, next.pointStyle, next.visible);
      setState(next);
    });
    session.current = current;
    const pan = mountMousePan(host.current!, store, setPanError);
    const observer = new ResizeObserver(entries => {
      pan.cancel();
      const { width, height } = entries[0].contentRect;
      current.resize(width, height);
    });
    observer.observe(host.current!);
    return () => { observer.disconnect(); pan.dispose(); current.dispose(); renderer.dispose(); session.current = null; };
  }, [store]);
  return <div className="plot-panel" data-phase={state.phase} data-visible={state.visible} aria-busy={state.phase === 'waiting'}>
    <div className="plot-surface">
      <div className="plot-board" ref={host} role="img" aria-label="Координатна площина графіка" />
      <PointLabelOverlay display={state} />
      <CurveLabelOverlay display={state} />
    </div>
    <div className="plot-notice">
      <ZoomControls store={store} disabled={transactionActive} extent={() => {
        const { width, height } = host.current!.getBoundingClientRect();
        return { width: Math.floor(width), height: Math.floor(height) };
      }} />
      {panError && <p className="plot-pan-error" role="alert">{panError}</p>}
      <p role="status">{!state.visible && 'Графік приховано. '}{state.message}</p>
      {state.phase === 'error' && <button onClick={() => session.current?.retry()}>Повторити побудову</button>}
    </div>
  </div>;
}
