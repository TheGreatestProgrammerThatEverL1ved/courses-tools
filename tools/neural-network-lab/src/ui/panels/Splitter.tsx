import { useLayoutEffect, useRef } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import type { DocumentStore, WorkspaceLayout } from '../../state/index.ts';
import { resizeLayout, splitRange } from './layout.ts';
import type { Extent, Split } from './layout.ts';

type Drag = {
  pointerId: number;
  element: HTMLDivElement;
  start: number;
  latest: number;
  layout: WorkspaceLayout;
  frame: number | null;
};

export function Splitter({ store, layout, extent, split, enabled }: {
  store: DocumentStore; layout: WorkspaceLayout; extent: Extent; split: Split; enabled: boolean;
}) {
  const drag = useRef<Drag | null>(null);
  const horizontal = split === 'network';
  const range = splitRange(layout, extent, split);

  function finish(cancel: boolean) {
    const current = drag.current;
    if (!current) return;
    drag.current = null;
    if (current.frame !== null) cancelAnimationFrame(current.frame);
    delete current.element.dataset.dragging;
    if (cancel) store.setWorkspaceLayout(current.layout);
    if (current.element.hasPointerCapture(current.pointerId)) current.element.releasePointerCapture(current.pointerId);
  }

  // Resize екрана / зміна режиму / unmount скасовує стару геометрію жесту.
  useLayoutEffect(() => () => finish(true), [extent.width, extent.height, enabled, store]);

  const coordinate = (event: PointerEvent) => horizontal ? event.clientY : event.clientX;
  function applyPosition(current: Drag) {
    store.setWorkspaceLayout(resizeLayout(current.layout, extent, split, current.latest - current.start));
  }
  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (!enabled || !event.isPrimary || event.button !== 0 || drag.current) return;
    event.preventDefault();
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture(event.pointerId);
    event.currentTarget.dataset.dragging = 'true';
    drag.current = {
      pointerId: event.pointerId, element: event.currentTarget, start: coordinate(event),
      latest: coordinate(event), layout: store.getSnapshot().workspace, frame: null,
    };
  }
  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    // Захист від пропущеного pointerup при виході за вікно браузера.
    if (event.buttons === 0) { finish(false); return; }
    current.latest = coordinate(event);
    if (current.frame === null) current.frame = requestAnimationFrame(() => {
      current.frame = null;
      if (drag.current === current) applyPosition(current);
    });
  }
  function onPointerUp(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    current.latest = coordinate(event);
    applyPosition(current); // Остання координата не чекає наступного кадру.
    finish(false);
  }
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape' && drag.current) {
      event.preventDefault(); finish(true); return;
    }
    if (!enabled || drag.current || event.altKey || event.ctrlKey || event.metaKey) return;
    const current = store.getSnapshot().workspace;
    const limits = splitRange(current, extent, split);
    const step = event.shiftKey ? 40 : 10;
    let delta: number;
    if (event.key === (horizontal ? 'ArrowUp' : 'ArrowLeft')) delta = -step;
    else if (event.key === (horizontal ? 'ArrowDown' : 'ArrowRight')) delta = step;
    else if (event.key === 'Home') delta = limits.min - limits.value;
    else if (event.key === 'End') delta = limits.max - limits.value;
    else return;
    event.preventDefault();
    store.setWorkspaceLayout(resizeLayout(current, extent, split, delta));
  }

  return <div
    className={`splitter splitter-${horizontal ? 'horizontal' : 'vertical'}`}
    role="separator" tabIndex={enabled ? 0 : -1}
    aria-orientation={horizontal ? 'horizontal' : 'vertical'}
    aria-labelledby={`${split}-title`} aria-controls={`${split}-panel`}
    aria-describedby="resize-help"
    aria-valuemin={Math.round(range.min)} aria-valuemax={Math.round(range.max)}
    aria-valuenow={Math.round(range.value)}
    aria-valuetext={`${horizontal ? 'Висота' : 'Ширина'}: ${Math.round(range.value)} пікселів`}
    onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
    onPointerCancel={event => { if (drag.current?.pointerId === event.pointerId) finish(true); }}
    onLostPointerCapture={event => { if (drag.current?.pointerId === event.pointerId) finish(true); }}
    onKeyDown={onKeyDown}
  />;
}
