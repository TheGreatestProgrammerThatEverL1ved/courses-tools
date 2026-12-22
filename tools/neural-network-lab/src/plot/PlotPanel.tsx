import {CurveExplorer} from './CurveExplorer.tsx';
import { PointDragLayer } from './PointDragLayer.tsx';
import { PlaneGrid } from './coordinates/PlaneGrid.tsx';
import { CoordinateControls } from './coordinates/CoordinateControls.tsx';
import { CurveLabelOverlay } from './CurveLabelOverlay.tsx';
import { useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type {RefObject} from 'react';
import type {ReadShuffleContext} from '../calculator/shuffle-command.ts';
import type { DocumentStore } from '../state/index.ts';
import { createComputationScheduler } from '../workers/scheduler.ts';
import { mountPlotBoard } from './board.ts';
import { createPlotSession } from './session.ts';
import type { PlotDisplay } from './session.ts';
import { defaultCurveStyle, defaultPointStyle } from './styles.ts';
import { PointLabelOverlay } from './PointLabelOverlay.tsx';
import { ZoomControls } from './ZoomControls.tsx';
import { mountMousePan } from './pan.ts';
import { mountWheelZoom } from './wheel-zoom.ts';
import { mountTouchNavigation } from './touch-navigation.ts';
import { mountKeyboardPan } from './keyboard-pan.ts';
import { CurveFitControl } from './CurveFitControl.tsx';
import { CURVE_FIT_OPTIONS } from './curve-fit-ui.ts';
import type { CurveFitState } from './curve-fit-command.ts';
import { createViewportLock } from './viewport-lock.ts';
import { frameImages, ImageLayer } from './ImageLayer.tsx';
import { ImageControls, useImageControls } from '../resources/ImageControls.tsx';
import { canCaptureGraph, captureGraph, downloadGraph } from './export.ts';
import type { GraphFormat } from './export.ts';
import { hitClickAction, mountPlotClicks } from './click-actions.ts';
import type { RunPlotAction } from './click-actions.ts';
import { onPauseWorkPlayback, workPlaybackHeld } from '../interaction/boundary.ts';
import { FitTarget } from './FitTarget.tsx';
import { Icon } from '../ui/Icon.tsx';


export function PlotPanel({ store, transactionActive, onCalculation, shuffleContext, runPlotAction }: { store: DocumentStore; transactionActive: boolean; onCalculation?:(state:PlotDisplay)=>void; shuffleContext?:RefObject<ReadShuffleContext|undefined>; runPlotAction:RunPlotAction }) {
  const calculationSink=useRef(onCalculation);calculationSink.current=onCalculation;
  const host = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const boardHost = useRef<HTMLDivElement>(null);
  const instructionsId = useId();
  const session = useRef<ReturnType<typeof createPlotSession> | null>(null);
  const [viewportLock] = useState(createViewportLock);
  const locked = useSyncExternalStore(viewportLock.subscribe, viewportLock.getSnapshot);
  const [panError, setPanError] = useState('');
  const [curveFitState, setCurveFitState] = useState<CurveFitState>({ status: 'idle' });
  const [visual] = useState(() => {
    let snapshot: PlotDisplay = { phase: 'empty', message: 'Введіть вираз у панелі «Функції».', style: defaultCurveStyle, pointStyle: defaultPointStyle, visible: store.getSnapshot().document.expressionVisible, pointLabel: store.getSnapshot().document.pointLabel, curveLabel: store.getSnapshot().document.curveLabel };
    const listeners = new Set<() => void>();
    return { getSnapshot: () => snapshot, subscribe: (listener: () => void) => {
      listeners.add(listener); return () => { listeners.delete(listener); };
    }, publish(next: PlotDisplay) { snapshot = next; for (const listener of listeners) listener(); } };
  });
  const state = useSyncExternalStore(visual.subscribe, visual.getSnapshot);
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const epoch=snapshot.versions.documentEpoch;
  const images=snapshot.document.images;
  const actions=snapshot.document.interaction?.actions;
  const clickImageIds=useMemo(()=>new Set(actions?.flatMap(action=>action.clickSource?.kind==='image'?[action.clickSource.id]:[])),[actions]);
  const {frames:framedImages,projectionError}=useMemo(()=>frameImages(images,snapshot.resources,state.viewport),[images,snapshot.resources,state.viewport]);
  const imageControls=useImageControls(store,epoch,transactionActive,host,()=>visual.getSnapshot().viewport);
  const [exporting,setExporting]=useState(false),[exportError,setExportError]=useState('');
  const exportTask=useRef<AbortController|null>(null),committed=useRef<PlotDisplay|null>(null);
  const clickDocument=useRef(snapshot.document);
  useLayoutEffect(()=>{clickDocument.current=snapshot.document;},[snapshot.document]);
  useLayoutEffect(()=>{
    setExporting(false);setExportError('');
    return ()=>{exportTask.current?.abort();exportTask.current=null;};
  },[store,epoch]);
  useLayoutEffect(()=>setPanError(''),[snapshot.versions.documentEpoch,snapshot.versions.mathRevision,snapshot.versions.inputRevision]);
  const selectedIndex = snapshot.document.items.findIndex(item => item.id === snapshot.session.selectedItemId);
  const selectedItem = snapshot.document.items[selectedIndex];
  const rendererRef = useRef<ReturnType<typeof mountPlotBoard> | null>(null);
  function extent() {
    const rect = host.current?.getBoundingClientRect();
    return { width: Math.floor(rect?.width ?? 0), height: Math.floor(rect?.height ?? 0) };
  }
  useLayoutEffect(() => {
    // JSXGraph owns its host's ARIA attributes and removes described-by nodes
    // on disposal. Keep React's focus target/instructions outside that host.
    const renderer = mountPlotBoard(boardHost.current!);
    rendererRef.current = renderer;
    const current = createPlotSession(store, createComputationScheduler(), next => {
      // Hard fences clear synchronously, before submit-rAF or React commit.
      // Compatible preview and accepted swaps are drawn with their overlays below.
      if(!next.plots?.some(p=>p.point||p.curve||p.preview))renderer.renderScene([],next.viewport);
      visual.publish(next);calculationSink.current?.(next);
      // Clear only the presentation of an earlier operation when its plot is
      // cleared/hidden. Session owns intent validation and cancels pending work;
      // promise completions never write UI state or resurrect old messages.
      if (!next.curve || !next.visible) setCurveFitState({ status: 'idle' });
    }, undefined, { readExtent: extent }, viewportLock);
    session.current = current;
    if(shuffleContext)shuffleContext.current=()=>current.shuffleContext(extent());
    setCurveFitState(current.getCurveFitSnapshot());
    const unsubscribeFit = current.subscribeCurveFit(() => setCurveFitState(current.getCurveFitSnapshot()));
    const pan = mountMousePan(host.current!, store, setPanError, undefined, viewportLock, current.viewportGestures);
    const keyboardPan = mountKeyboardPan(host.current!, store, setPanError, viewportLock);
    const wheel = mountWheelZoom(host.current!, store, setPanError, viewportLock, current.viewportGestures);
    const touch = mountTouchNavigation(host.current!, store, setPanError, viewportLock, current.viewportGestures);
    const clicks=mountPlotClicks(host.current!, (x,y)=>{
      const live=store.getSnapshot(),display=visual.getSnapshot(),actions=live.document.interaction?.actions;
      if(!actions?.some(a=>a.clickSource)||store.isNotifying()||live.history.transactionActive||workPlaybackHeld(store)||
        live.document!==clickDocument.current||display!==committed.current||!display.calculation?.ok||
        display.calculationVersions!==live.versions||display.phase==='waiting'||display.analysisPhase==='waiting'||!display.viewport)return;
      const {width,height}=extent();
      if(display.viewport.width!==width||display.viewport.height!==height)return;
      const action=hitClickAction(host.current!,x,y,actions,live.document,display),source=action?.clickSource;
      if(action&&source)return {actionId:action.id,source,document:live.document,display};
    },runPlotAction);
    const offClickPause=onPauseWorkPlayback(store,clicks.cancel),offClickLock=viewportLock.subscribe(clicks.cancel);
    const observer = new ResizeObserver(entries => {
      clicks.cancel();
      pan.cancel();
      wheel.cancel();
      touch.cancel();
      const { width, height } = entries[0].contentRect;
      current.resize(width, height);
    });
    observer.observe(host.current!);
    return () => { if(shuffleContext)shuffleContext.current=undefined; offClickPause(); offClickLock(); clicks.dispose(); unsubscribeFit(); observer.disconnect(); touch.dispose(); wheel.dispose(); keyboardPan.dispose(); pan.dispose(); current.dispose(); rendererRef.current = null; renderer.dispose(); session.current = null; };
  }, [store, viewportLock, visual, shuffleContext, runPlotAction]);
  useLayoutEffect(() => {
    // useSyncExternalStore prevents tearing; identity additionally fences queued
    // commits from a previous target/mount before they can touch the board.
    if (visual.getSnapshot() !== state) return;
    rendererRef.current?.renderScene(state.plots??[],state.viewport);
    committed.current=state;
    return ()=>{committed.current=null;};
  }, [state, visual, store]);
  const exportEnabled=!transactionActive&&!exporting&&!projectionError&&!!state.viewport&&canCaptureGraph(state,state.viewport);
  function startExport(format:GraphFormat){
    if(exportTask.current)return;
    setExportError('');
    try{
      const size=extent(),live=store.getSnapshot();
      if(live!==snapshot||live.history.transactionActive||visual.getSnapshot()!==state||committed.current!==state||!surface.current
        ||projectionError||!canCaptureGraph(state,size)||(state.phase!=='empty'&&!session.current?.shuffleContext(size)))
        throw Error('Дочекайтеся актуальної побудови графіка.');
      const frame=captureGraph(surface.current,state,framedImages);
      const token=new AbortController(),cancelled=()=>exportTask.current!==token||store.getSnapshot().versions.documentEpoch!==epoch;
      exportTask.current=token;setExporting(true);
      void downloadGraph(frame,format,token.signal,cancelled)
        .catch(error=>{if(!cancelled())setExportError(error instanceof Error?error.message:'Не вдалося експортувати графік.');})
        .finally(()=>{if(!cancelled()){exportTask.current=null;setExporting(false);}});
    }catch(error){setExportError(error instanceof Error?error.message:'Не вдалося експортувати графік.');}
  }
  return <div className="plot-panel" data-phase={state.phase} data-visible={state.visible}
    data-network-updating={state.phase==='waiting'&&!!state.network}
    data-geometry={state.plots?.some(p=>p.preview)?'preview':state.plots?.some(p=>p.point||p.curve)?'accepted':'empty'}
    data-preview-origin={state.preview?.origin.requestId} aria-busy={state.phase === 'waiting'}>
    <div className="plot-surface" ref={surface}>
      <div className="plot-board" ref={host} onPaste={imageControls.onPaste} data-locked={locked} tabIndex={0} role="application" aria-label="Координатна площина графіка" aria-describedby={instructionsId}>
        <ImageLayer key={epoch} images={framedImages} viewport={state.viewport} clickIds={clickImageIds}/>
        <div className="plot-renderer" ref={boardHost} aria-hidden="true" />
        <PlaneGrid viewport={state.viewport}/>
        <PointDragLayer state={state} store={store} report={setPanError}/>
      </div>
      {state.plots?.map(plot=><div key={plot.id} data-plot-item={plot.id} className="plot-item-labels" style={{position:'absolute',left:0,top:0,width:plot.viewport?.width,height:plot.viewport?.height,pointerEvents:'none'}}><PointLabelOverlay display={plot} /><CurveLabelOverlay display={plot} /></div>)}
      {state.analysisPhase&&<div className="plot-analysis" data-analysis-phase={state.analysisPhase}>
        <span role="status">{state.analysisPhase==='waiting'?'Виконується фоновий аналіз…':state.analysisPhase==='cancelled'?'Аналіз скасовано.':'Фоновий аналіз не завершився.'}</span>{' '}
        {state.analysisPhase==='waiting'
          ?<button type="button" onClick={()=>session.current?.cancelAnalysis()}>Скасувати аналіз</button>
          :<button type="button" onClick={()=>session.current?.retryAnalysis()}>Повторити аналіз</button>}
      </div>}
    </div>
    <div className="plot-notice">
      <p id={instructionsId} className="visually-hidden">{locked ? 'Навігацію графіка заблоковано. ' : 'Стрілки рухають графік на 10 пікселів, Shift зі стрілкою — на 40. '}Tab або Shift+Tab — вихід із площини. Коліщатко / Ctrl+коліщатко — масштаб графіка. Shift+коліщатко біля осі масштабує тільки її. Для масштабу сторінки перемістіть курсор за площину. Один палець рухає графік; два — рухають і масштабують. Третій скасовує жест. Для прокрутки сторінки заблокуйте вид або почніть поза площиною. Escape — скасувати жест.</p>
       <FitTarget id={`${instructionsId}-fit-target`}
         row={selectedItem?.kind === 'math' ? snapshot.document.items.slice(0, selectedIndex + 1).filter(item => item.kind === 'math').length : undefined}
         source={selectedItem?.kind === 'math' ? selectedItem.source : undefined}
         linked={selectedItem?.kind === 'math' && !!selectedItem.binding}
         feature={selectedItem?.kind === 'math' ? selectedItem.featureBinding?.symbol : undefined} />
       <div className="plot-navigation">
         <CoordinateControls store={store} viewport={snapshot.document.viewport} disabled={transactionActive || locked}/>
         <label><input type="checkbox" checked={snapshot.document.complexMode===true} disabled={transactionActive}
           onChange={event=>store.dispatch({type:'set-complex-mode',enabled:event.currentTarget.checked})}/> Комплексний режим</label>
        <button type="button" className="plot-lock" aria-label="Блокування виду" aria-pressed={locked}
          title={locked ? 'Розблокувати навігацію графіка' : 'Заблокувати навігацію графіка'}
           onClick={() => viewportLock.setLocked(!viewportLock.getSnapshot())}><Icon name={locked ? 'lock' : 'unlock'} /><span className="visually-hidden">{locked ? 'Вид замкнено' : 'Вид вільний'}</span></button>
        <ZoomControls reportError={setPanError} targetId={`${instructionsId}-fit-target`} disabled={transactionActive || locked}
          zoomAxis={(axis,direction)=>{ session.current?.zoomAxis(axis,direction,extent()); }}
          zoom={direction => { session.current?.zoom(direction, extent()); }} home={() => { session.current?.home(); }}
          canFitPoint={!!session.current?.canFitPoint(extent())} fitPoint={() => { session.current?.fitPoint(extent()); }} />
         <CurveExplorer store={store} host={host} getTarget={()=>session.current?.inspectionTarget()} display={state}/>
         <ImageControls key={epoch} images={images} {...imageControls.props}/>
         <div role="group" aria-label="Завантаження графіка" className="coordinate-controls" aria-busy={exporting}>
           <button type="button" style={{margin:0,minHeight:32}} disabled={!exportEnabled} onClick={()=>startExport('svg')} aria-label="Завантажити графік SVG">SVG</button>{' '}
           <button type="button" style={{margin:0,minHeight:32}} disabled={!exportEnabled} onClick={()=>startExport('png')} aria-label="Завантажити графік PNG">PNG</button>
         </div>
       </div>
      <details className="plot-help"><summary className="plot-wheel-hint" aria-label="Керування графіком" title="Керування графіком">?</summary><p>Коліщатко / Ctrl+коліщатко — масштаб. Shift біля осі — масштаб однієї осі; або оберіть X/Y біля +/−. Один палець — рух, два — масштаб. Escape скасовує жест; блокування виду дозволяє прокручувати сторінку над графіком.</p></details>
       <CurveFitControl navigationError={panError} fallbackRetry={state.phase==='error'?()=>session.current?.retry():undefined} fallbackMessage={`${!state.visible?'Графік приховано. ':''}${state.message}`} targetId={`${instructionsId}-fit-target`} state={curveFitState} available={!!session.current?.canFitCurve()} disabled={transactionActive || locked}
          fit={() => { void session.current?.fitCurve(CURVE_FIT_OPTIONS); }} retry={() => session.current?.retry()} alerts={<>
          {exportError&&<span className="plot-pan-error fit-extra-alert" role="alert">{exportError}</span>}
          {projectionError&&<span className="plot-pan-error fit-extra-alert" role="alert">Зображення не вміщується в числові межі цього виду. Змініть масштаб площини або розмір зображення.</span>}
        </>} />
    </div>
  </div>;
}
