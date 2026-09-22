import { useId, useLayoutEffect, useRef } from 'react';
import type { ReactNode, RefObject } from 'react';
import { canFocus, focusAndReveal, tabStops } from './focus/focus.ts';

// Mount відкриває один modal; onClose просить власника прибрати його з дерева.
export function Inspector({ title, children, onClose, returnFocus, fallbackFocus }: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  returnFocus: HTMLElement;
  fallbackFocus: RefObject<HTMLElement | null>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    closeButton.current!.focus({ preventScroll: true });
    element.scrollTop = 0;
    return () => {
      element.close();
      // Після видалення DOM батька; StrictMode cleanup/setup не краде фокус у нового modal.
      queueMicrotask(() => {
        if (element.isConnected && element.open) return;
        focusAndReveal(canFocus(returnFocus) ? returnFocus : fallbackFocus.current);
      });
    };
  }, [returnFocus, fallbackFocus]);

  return <dialog ref={dialog} className="inspector" aria-labelledby={titleId} aria-modal="true"
    onCancel={event => { event.preventDefault(); onClose(); }}
    onClose={() => { if (!dialog.current?.open) onClose(); }}
    onKeyDown={event => {
      if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;
      const stops = tabStops(event.currentTarget);
      const first = stops[0], last = stops.at(-1);
      if (event.shiftKey && (document.activeElement === first || !stops.includes(document.activeElement as HTMLElement))) {
        event.preventDefault(); last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault(); first?.focus();
      }
    }}>
    <header className="inspector-heading">
      <h2 id={titleId}>{title}</h2>
      <button type="button" ref={closeButton} onClick={onClose}>Закрити</button>
    </header>
    <div className="inspector-content">{children}</div>
  </dialog>;
}
