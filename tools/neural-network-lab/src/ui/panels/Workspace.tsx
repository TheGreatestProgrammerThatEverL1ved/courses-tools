import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { CSSProperties } from 'react';
import type { DocumentStore } from '../../state/index.ts';
import { projectLayout } from './layout.ts';
import { Splitter } from './Splitter.tsx';

function Panel({ id, title, children }: { id: string; title: string; children: string }) {
  return <section className={`panel panel-${id}`} id={`${id}-panel`} aria-labelledby={`${id}-title`}>
    <header className="panel-heading"><h2 id={`${id}-title`}>{title}</h2></header>
    <div className="panel-content"><p className="empty-state">{children}</p></div>
  </section>;
}

export function Workspace({ store }: { store: DocumentStore }) {
  const { workspace: layout } = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const element = useRef<HTMLElement>(null);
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
    <Panel id="functions" title="Функції">Виразів поки немає.</Panel>
    <Splitter {...splitter} split="functions" />
    <Panel id="graphs" title="Графіки">Тут відображатимуться графіки функцій.</Panel>
    <Splitter {...splitter} split="graphs" />
    <div className="right-panels">
      <Panel id="network" title="Нейромережа">Нейромережу ще не створено.</Panel>
      <Splitter {...splitter} split="network" />
      <Panel id="controls" title="Пульт">Параметри мережі з’являться тут.</Panel>
    </div>
  </main>;
}
