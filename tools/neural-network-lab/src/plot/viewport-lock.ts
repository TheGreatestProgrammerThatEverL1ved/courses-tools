/** Ephemeral UI mode shared by every navigation controller in one plot.
 * Publish the fence before observers cancel gestures or asynchronous intents.
 * It never enters the mathematical document or its history. */
export function createViewportLock() {
  let locked = false;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => locked,
    setLocked(value: boolean) {
      if (locked === value) return;
      locked = value;
      for (const listener of [...listeners]) {
        if (listeners.has(listener)) listener();
      }
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
export type ViewportLock = ReturnType<typeof createViewportLock>;
