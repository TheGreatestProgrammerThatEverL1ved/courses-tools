import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { focusAndReveal } from '../focus/focus.ts';

export const panels = {
  functions: 'Функції',
  graphs: 'Графіки',
  network: 'Нейромережа',
  controls: 'Пульт',
} as const;

export type PanelId = keyof typeof panels;

export function isPanelFocusTarget(target: EventTarget | null) {
  return target instanceof Element && target.matches('.panel-focus-toggle, .keyboard-navigation a');
}

export function usePanelFocus() {
  const [active, setActive] = useState<PanelId>();
  const nextFocus = useRef<HTMLElement | null>(null);
  const previousScroll = useRef<{element: HTMLElement; top: number; left: number}[]>([]);

  const restorePanelScroll = useCallback(() => {
    for (const {element, top, left} of previousScroll.current) {
      element.scrollTop = top;
      element.scrollLeft = left;
    }
    previousScroll.current = [];
  }, []);

  useLayoutEffect(() => {
    if (nextFocus.current) focusAndReveal(nextFocus.current);
    nextFocus.current = null;
  }, [active]);

  return {
    active,
    restorePanelScroll,
    toggle(id: PanelId, trigger: HTMLButtonElement) {
      if (active && active !== id) return;
      if (!active && window.matchMedia('(min-width: 960px)').matches) {
        const workspace = trigger.closest('.workspace');
        previousScroll.current = Array.from(workspace?.querySelectorAll<HTMLElement>('.panel-content') ?? [])
          .map(element => ({element, top: element.scrollTop, left: element.scrollLeft}));
      }
      // Move focus before marking the old panel inert. Its draft editor sees
      // this trigger as relatedTarget instead of an anonymous blur to body.
      trigger.focus({preventScroll: true});
      nextFocus.current = trigger;
      setActive(active ? undefined : id);
    },
    navigate(id: PanelId) {
      const target = document.getElementById(`${id}-panel`);
      if (active && active !== id) {
        if (target?.closest('.workspace[data-panel-busy]')) return;
        nextFocus.current = target;
        setActive(undefined);
      } else {
        focusAndReveal(target);
      }
    },
  };
}

export type PanelFocus = ReturnType<typeof usePanelFocus>;
