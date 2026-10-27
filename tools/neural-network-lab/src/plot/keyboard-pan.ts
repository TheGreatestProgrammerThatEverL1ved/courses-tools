import type { DocumentStore } from '../state/index.ts';
import { panViewport } from './viewport.ts';
import type { ViewportLock } from './viewport-lock.ts';

/** Each keydown (including repeat) is an independent document command.
 * Keep the listener local and require focus on the host itself. */
export function mountKeyboardPan(host: HTMLDivElement, store: DocumentStore, report: (message: string) => void, viewportLock?: ViewportLock) {
  function key(event: KeyboardEvent) {
    if (viewportLock?.getSnapshot() || event.target !== host || host.ownerDocument.activeElement !== host
      || event.defaultPrevented || event.isComposing || event.ctrlKey || event.altKey || event.metaKey
      || store.getSnapshot().history.transactionActive) return;
    const step = event.shiftKey ? 40 : 10;
    let x = 0, y = 0;
    switch (event.key) {
      case 'ArrowLeft': x = -step; break;
      case 'ArrowRight': x = step; break;
      case 'ArrowUp': y = -step; break;
      case 'ArrowDown': y = step; break;
      default: return;
    }
    event.preventDefault();
    try {
      const { width, height } = host.getBoundingClientRect();
      const viewport = panViewport(store.getSnapshot().document.viewport, { x, y },
        { width: Math.floor(width), height: Math.floor(height) });
      store.dispatch({ type: 'set-viewport', viewport });
      report('');
    } catch (error) { report((error as Error).message); }
  }
  host.addEventListener('keydown', key);
  return { dispose() { host.removeEventListener('keydown', key); } };
}
