import { bindingExists, bindingLabel } from '../../network/bindings.ts';
import { NetworkControls } from '../network/NetworkControls.tsx';
import { NetworkDiagram } from '../network/NetworkDiagram.tsx';
import { ParameterInspector } from '../network/ParameterInspector.tsx';
import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { CSSProperties, ReactNode, RefObject } from 'react';
import type { DocumentStore } from '../../state/index.ts';
import { projectLayout } from './layout.ts';
import { Splitter } from './Splitter.tsx';
import { Inspector } from '../Inspector.tsx';
import { CalculatorList } from '../../calculator/CalculatorList.tsx';
import type {ReadShuffleContext} from '../../calculator/shuffle-command.ts';
import type { PlotDisplay } from '../../plot/session.ts';
import { ActivationHelp } from '../../calculator/ActivationHelp.tsx';
import { PlotPanel } from '../../plot/PlotPanel.tsx';
import { PointStyleControls } from '../../calculator/PointStyleControls.tsx';
import { ExpressionVisibilityControls } from '../../calculator/ExpressionVisibilityControls.tsx';
import { CurveStyleControls } from '../../calculator/CurveStyleControls.tsx';
import { InteractionPanel } from '../../interaction/InteractionPanel.tsx';
import type { RunPlotAction } from '../../plot/click-actions.ts';

function Panel({ id, title, children, panelRef }: {
  id: string; title: string; children: ReactNode; panelRef?: RefObject<HTMLElement | null>;
}) {
  return <section className={`panel panel-${id}`} id={`${id}-panel`} aria-labelledby={`${id}-title`} tabIndex={-1} ref={panelRef}>
    <h2 className="visually-hidden" id={`${id}-title`}>{title}</h2>
    <div className="panel-content">{children}</div>
  </section>;
}

export function Workspace({ store }: { store: DocumentStore }) {
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const selectedItem=snapshot.document.items.find(i=>i.id===snapshot.session.selectedItemId);
  const selectedNumber=snapshot.document.items.filter(i=>i.kind==='math').findIndex(i=>i.id===selectedItem?.id)+1;
  const selectedLabel=selectedItem?.kind==='math'?(selectedItem.binding?bindingExists(snapshot.document.network,selectedItem.binding)?bindingLabel(snapshot.document.network!,selectedItem.binding):'missing-source':selectedItem.source):'';
  const { workspace: layout } = snapshot;
  const [calculation,setCalculation]=useState<PlotDisplay>();
  const calculationRef=useRef<PlotDisplay|undefined>(undefined);
  const readCalculation=useCallback(()=>calculationRef.current,[]);
  const receiveCalculation=useCallback((value:PlotDisplay)=>{calculationRef.current=value;setCalculation(value);},[]);
  const plotActionRef=useRef<RunPlotAction|undefined>(undefined);
  const runPlotAction=useCallback<RunPlotAction>(request=>plotActionRef.current?.(request),[]);
  const shuffleContext=useRef<ReadShuffleContext|undefined>(undefined);
  const readShuffleContext=useCallback(()=>shuffleContext.current?.(),[]);
  const element = useRef<HTMLElement>(null);
  const networkPanel = useRef<HTMLElement>(null);
  const [inspectorOpener, setInspectorOpener] = useState<HTMLElement | null>(null);
  const [extent, setExtent] = useState({ width: 0, height: 0 });
  const [desktop, setDesktop] = useState(() => window.matchMedia('(min-width: 960px)').matches);

  useLayoutEffect(() => {
    const media = window.matchMedia('(min-width: 960px)');
    const updateMode = () => setDesktop(media.matches);
    media.addEventListener('change', updateMode);
    const observer = new ResizeObserver(entries => {
      const { width, height } = entries[0].contentRect;
      setExtent(previous => previous.width === width && previous.height === height ? previous : { width, height });
    });
    observer.observe(element.current!);
    return () => { observer.disconnect(); media.removeEventListener('change', updateMode); };
  }, []);

  const projected = projectLayout(layout, extent);
  const style = {
    '--functions-width': `${projected.columns[0]}px`, '--graphs-width': `${projected.columns[1]}px`,
    '--network-height': `${projected.network}px`,
  } as CSSProperties;
  const splitter = { store, layout, extent, enabled: desktop };

  return <main className="workspace" aria-label="Робочий простір" ref={element} style={style}>
    <p id="resize-help" className="visually-hidden">
      Перетягніть межу або скористайтеся стрілками. Крок 10 пікселів, із Shift — 40.
      Home та End — граничні розміри. Escape скасовує перетягування.
    </p>
    <Panel id="functions" title="Функції"><InteractionPanel key={`interaction-${snapshot.versions.documentEpoch}`} store={store} snapshot={snapshot} readDisplay={readCalculation} calculation={calculation} plotActionRef={plotActionRef} /><CalculatorList key={snapshot.versions.documentEpoch} store={store} snapshot={snapshot} calculation={calculation} readShuffleContext={readShuffleContext} /><p className="selected-style-target visually-hidden">{selectedNumber?`Вигляд рядка ${selectedNumber}: ${selectedLabel||"порожній"}`:"Оберіть формулу для налаштування вигляду"}</p><ExpressionVisibilityControls store={store} snapshot={snapshot} /><CurveStyleControls store={store} snapshot={snapshot} /><PointStyleControls store={store} snapshot={snapshot} /><ActivationHelp /></Panel>
    <Splitter {...splitter} split="functions" />
    <Panel id="graphs" title="Графіки"><PlotPanel store={store} transactionActive={snapshot.history.transactionActive} onCalculation={receiveCalculation} shuffleContext={shuffleContext} runPlotAction={runPlotAction} /></Panel>
    <Splitter {...splitter} split="graphs" />
    <div className="right-panels">
      <Panel id="network" title="Нейромережа" panelRef={networkPanel}>
        <NetworkDiagram store={store} snapshot={snapshot} calculation={calculation} />
        <button className="inspector-opener" type="button" aria-haspopup="dialog"
          onClick={event => setInspectorOpener(event.currentTarget)}>Відкрити інспектор</button>
      </Panel>
      <Splitter {...splitter} split="network" />
      <Panel id="controls" title="Пульт"><NetworkControls key={`network-controls-${snapshot.versions.documentEpoch}`} store={store} snapshot={snapshot} /><ParameterInspector key={`parameter-inspector-${snapshot.versions.documentEpoch}`} store={store} snapshot={snapshot} calculation={calculation} /></Panel>
    </div>
    {inspectorOpener && <Inspector title="Інспектор" returnFocus={inspectorOpener} fallbackFocus={networkPanel}
      onClose={() => setInspectorOpener(null)}>
      <ParameterInspector key={`parameter-inspector-${snapshot.versions.documentEpoch}`} expanded store={store} snapshot={snapshot} calculation={calculation} />
    </Inspector>}
  </main>;
}
