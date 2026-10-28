import type { DocumentStore, Viewport } from '../state/index.ts';
import type { ViewportLock } from './viewport-lock.ts';

/** A capability belongs to one coordinator generation, never just a pointer ID. */
export type ViewportGesture = Readonly<{ generation: number; epoch: number; viewport: Viewport }>;
type Reservation = { token: ViewportGesture; startRevision: number; live: boolean; opened: boolean; cancelled: boolean; cleanup: () => void };

/** Only viewport transactions. Input controllers own their geometry and frames;
 * the session owns this coordinator and pending curve-fit cancellation. */
export function createViewportGesture(store: DocumentStore, lock: ViewportLock, cancelFit: () => unknown,
  defer: (callback: () => void) => void = queueMicrotask) {
  let generation = 0, disposed = false;
  let active: Reservation | undefined;
  // A revoked reservation can retain rollback authority until notification ends.
  // Watching its transaction boundary prevents touching a newer foreign one.
  const retiring = new Set<Reservation>();
  function sameTransaction(r: Reservation) {
    const s = store.getSnapshot();
    return r.live && r.opened && s.history.transactionActive && s.versions.documentEpoch === r.token.epoch;
  }
  function revoke(r: Reservation) {
    if (active === r) active = undefined; // Fence before capture/listener cleanup.
    r.cleanup();
  }
  function rollback(r: Reservation) {
    if (store.isNotifying()) { defer(() => rollback(r)); return; }
    retiring.delete(r);
    const canRollback = sameTransaction(r);
    r.live = false;
    if (canRollback) store.cancelTransaction();
    if (disposed && !retiring.size) unsubscribe();
  }
  function cancel(token: ViewportGesture | undefined = active?.token) {
    const r = active;
    if (!r || r.token !== token) return;
    r.cancelled = true;
    // Register the retiring identity BEFORE cleanup, which can call observers.
    retiring.add(r);
    revoke(r);
    rollback(r);
  }
  function owned(token: ViewportGesture) {
    const r = active;
    return !!r && r.token === token && !disposed && !lock.getSnapshot() && sameTransaction(r);
  }
  const unsubscribe = store.subscribe(snapshot => {
    for (const r of [...retiring, ...(active ? [active] : [])]) {
      if (snapshot.versions.documentEpoch !== r.token.epoch || (r.opened && !snapshot.history.transactionActive)
        || (!r.opened && snapshot.versions.viewportRevision !== r.startRevision)) {
        r.live = false;
        if (active === r) revoke(r);
      }
    }
    // No store writes here, including from cleanup reentrancy.
  });
  const unsubscribeLock = lock.subscribe(() => {
    if (!lock.getSnapshot()) return;
    for (const r of retiring) r.cancelled = true;
    cancel();
  });
  return {
    begin(cleanup: () => void): ViewportGesture | undefined {
      const snapshot = store.getSnapshot();
      if (disposed || active || retiring.size || lock.getSnapshot() || store.isNotifying() || snapshot.history.transactionActive) return;
      const token = Object.freeze({ generation: ++generation, epoch: snapshot.versions.documentEpoch, viewport: snapshot.document.viewport });
      const r: Reservation = { token, startRevision: snapshot.versions.viewportRevision, live: true, opened: false, cancelled: false, cleanup };
      active = r; // Reserve before fit cancellation can synchronously notify.
      cancelFit();
      if (active !== r || disposed || lock.getSnapshot() || store.getSnapshot().versions.documentEpoch !== token.epoch
        || store.getSnapshot().history.transactionActive || store.isNotifying()) {
        cancel(token); return;
      }
      r.opened = true; // begin publishes synchronously.
      try { store.beginTransaction(); }
      catch (error) { r.live = false; cancel(token); throw error; }
      if (!owned(token)) return;
      return token;
    },
    owned,
    preview(token: ViewportGesture, viewport: Viewport, inputCurrent: () => boolean = () => true): boolean {
      if (!owned(token) || store.isNotifying()) return false;
      // Explicitly cancel before the first update as well as before begin.
      cancelFit();
      if (!owned(token) || store.isNotifying() || !inputCurrent()) return false;
      store.updateTransaction({ type: 'set-viewport', viewport });
      return owned(token);
    },
    finish(token: ViewportGesture): boolean {
      if (!owned(token) || store.isNotifying()) return false;
      const r = active!;
      retiring.add(r);
      revoke(r);
      // Cleanup can lock/dispose or externally finish and open another transaction.
      retiring.delete(r);
      const canCommit = sameTransaction(r) && !r.cancelled && !disposed && !lock.getSnapshot();
      if (!canCommit) { rollback(r); return false; }
      r.live = false;
      return store.commitTransaction();
    },
    cancel,
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const r of retiring) r.cancelled = true;
      unsubscribeLock(); cancel();
      if (!retiring.size) unsubscribe();
    },
  };
}
export type ViewportGestureCoordinator = ReturnType<typeof createViewportGesture>;
