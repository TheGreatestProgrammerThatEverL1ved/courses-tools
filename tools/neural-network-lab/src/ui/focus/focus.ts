// Лише звичайний DOM одного інспектора; вкладені dialogs і додатні tabIndex не підтримуються.
export function canFocus(element: HTMLElement | null): element is HTMLElement {
  return !!element?.isConnected && !element.closest('[inert], [hidden]')
    && !element.matches(':disabled') && element.getClientRects().length > 0
    && getComputedStyle(element).visibility === 'visible';
}

export function focusAndReveal(element: HTMLElement | null) {
  if (!canFocus(element)) return;
  element.focus({ preventScroll: true });
  element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

export function tabStops(container: HTMLElement) {
  return [...container.querySelectorAll<HTMLElement>(
    'button, input, select, textarea, a[href], [tabindex], [contenteditable="true"], summary',
  )].filter(element => element.tabIndex >= 0 && canFocus(element));
}
