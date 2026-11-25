import { axisForward, coordinateSettings, displayViewport } from './coordinates/transform.ts';
import type { PlotViewport } from './sampling/contract.ts';
import type { PlotPreview } from './preview.ts';
import { reserveGeometryMatches, reserveViewport } from '../workers/reserve-protocol.ts';
import type { ReserveRequest, ReserveResult, ReserveSnapshot } from '../workers/reserve-protocol.ts';
import { freezeWire } from '../workers/protocol.ts';

export type ReserveWorker = Pick<Worker, 'postMessage' | 'addEventListener' | 'removeEventListener' | 'terminate'>;
const createWorker = (): ReserveWorker => new Worker(new URL('../workers/reserve.worker.ts', import.meta.url), { type: 'module' });
let sequence = 0;

/** One disposable Worker per attempt; no queue, handshake or dependency on exact. */
export function createReserveLane(factory = createWorker) {
  let active: { stop(): void } | undefined;
  function cancel() {
    const job = active;
    active = undefined; // Fence even a callback already queued by the old Worker.
    job?.stop();
  }
  return {
    cancel,
    start(snapshot: ReserveSnapshot, receive: (requestId: string, geometry: NonNullable<ReserveResult['geometry']>) => void) {
      if (active) return;
      const viewport = reserveViewport(snapshot.plot.viewport);
      if (!viewport) return;
      const requestId = `reserve/${++sequence}`;
      try {
        const worker = factory();
        const job = { stop() {
          clearTimeout(deadline);
          worker.removeEventListener('error', fail);
          worker.removeEventListener('messageerror', fail);
          worker.removeEventListener('message', onMessage);
          worker.terminate();
        } };
        const deadline = setTimeout(() => { if (active === job) cancel(); }, 1800);
        active = job;
        const fail = (event: Event) => { event.preventDefault(); if (active === job) cancel(); };
        const onMessage = (event: MessageEvent<Partial<ReserveResult> | null>) => {
          const reply = event.data;
          if (active !== job || reply?.type !== 'reserve-result' || reply.requestId !== requestId) return;
          cancel();
          if (reserveGeometryMatches(reply.geometry, viewport, snapshot.plot.curves)) receive(requestId, freezeWire(reply.geometry));
        };
        worker.addEventListener('error', fail);
        worker.addEventListener('messageerror', fail);
        worker.addEventListener('message', onMessage);
        worker.postMessage({ type: 'reserve', requestId, snapshot } satisfies ReserveRequest);
      } catch { cancel(); } // Optional lane cannot surface an exact error or retry.
    },
  };
}

/** Full target containment and no reduction from the reserved pixel density.
 * The optional inset avoids re-centering after every tiny settled movement. */
export function reserveCovers(origin: PlotViewport, target: PlotViewport, inset = 0): boolean {
  const a = displayViewport(origin), b = displayViewport(target);
  const dx = b.xMax - b.xMin, dy = b.yMax - b.yMin;
  return b.xMin >= a.xMin + inset * dx && b.xMax <= a.xMax - inset * dx
    && b.yMin >= a.yMin + inset * dy && b.yMax <= a.yMax - inset * dy
    && a.width / (a.xMax - a.xMin) >= b.width / dx
    && a.height / (a.yMax - a.yMin) >= b.height / dy;
}

/** Use certified explicit chords only when their unresolved X gaps cover at
 * most one target pixel in total. Still report partial, and never bridge gaps. */
export function reserveFitsPreview(preview: PlotPreview, target: PlotViewport): boolean {
  if (!reserveCovers(preview.origin.viewport,target)) return false;
  if (preview.kind !== 'curve' || !preview.partial) return true;
  const d=displayViewport(target), scale=coordinateSettings(target).x.scale;
  let width=0;
  for (const gap of preview.gaps) {
    if (gap.reason === 'domain' || gap.reason === 'offscreen') continue;
    if (gap.reason !== 'depth') return false;
    const a=axisForward(gap.xMin,scale),b=axisForward(gap.xMax,scale);
    if (!Number.isFinite(a)||!Number.isFinite(b)) return false;
    width+=Math.max(0,Math.min(b,d.xMax)-Math.max(a,d.xMin));
  }
  return width/(d.xMax-d.xMin)*target.width <= 1;
}
