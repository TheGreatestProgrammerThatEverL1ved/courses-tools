import { axisForward, coordinateSettings, displayViewport } from './coordinates/transform.ts';
import type { PlotViewport } from './sampling/contract.ts';
import type { PlotPreview } from './preview.ts';
import { reserveGeometryMatches, reserveLimits, reserveMaxGeometryBytes, reserveViewport } from '../workers/reserve-protocol.ts';
import type { ReserveRequest, ReserveResult, ReserveSnapshot } from '../workers/reserve-protocol.ts';
import { freezeWire } from '../workers/protocol.ts';
import { isLinearRectangle } from './reserve-axis-line.ts';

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
function covers(origin: PlotViewport, target: PlotViewport, inset: number, requireDensity: boolean): boolean {
  const a = displayViewport(origin), b = displayViewport(target);
  const dx = b.xMax - b.xMin, dy = b.yMax - b.yMin;
  return b.xMin >= a.xMin + inset * dx && b.xMax <= a.xMax - inset * dx
    && b.yMin >= a.yMin + inset * dy && b.yMax <= a.yMax - inset * dy
    && (!requireDensity || a.width / (a.xMax - a.xMin) >= b.width / dx
      && a.height / (a.yMax - a.yMin) >= b.height / dy);
}
export const reserveCovers=(origin:PlotViewport,target:PlotViewport,inset=0)=>covers(origin,target,inset,true);

/** Use certified explicit chords only when their unresolved X gaps cover at
 * most one target pixel in total. Still report partial, and never bridge gaps. */
export function reserveFitsPreview(preview: PlotPreview, target: PlotViewport, inset = 0): boolean {
  const certified=preview.kind==='curve'&&preview.topology==='path'&&!preview.partial&&preview.origin.certifiedAxisLine
    &&isLinearRectangle(preview.origin.viewport)&&isLinearRectangle(target);
  if (!covers(preview.origin.viewport,target,inset,!certified)) return false;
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

export type ReserveEntry = Readonly<{ preview: PlotPreview; vertices: number; bytes: number }>;
export function reserveEntry(id: string, preview: PlotPreview, vertices: number): ReserveEntry {
  // Charge the actual retained record, including its own origin, plus a
  // separator. Vertices are the wire-validated count, including boundaries.
  return { preview, vertices, bytes:2*(JSON.stringify([id,preview]).length+1) };
}

export function mergeReserveRows(previous: ReadonlyMap<string,ReserveEntry>, fresh: ReadonlyMap<string,ReserveEntry>, target: PlotViewport) {
  const result=new Map<string,ReserveEntry>();
  let bytes=4,vertices=0; // JSON array brackets, UTF-16 bytes as on the wire.
  function add(id: string, entry: ReserveEntry) {
    if(result.has(id)||bytes+entry.bytes>reserveMaxGeometryBytes||vertices+entry.vertices>reserveLimits.maxVertices)return false;
    result.set(id,entry);bytes+=entry.bytes;vertices+=entry.vertices;return true;
  }
  const fits=(entry:ReserveEntry|undefined)=>entry!==undefined&&reserveFitsPreview(entry.preview,target);
  // Do not evict usable rows just because a subset response omits them.
  for(const [id,entry] of previous)if(fits(entry)&&!fits(fresh.get(id)))add(id,entry);
  for(const [id,entry] of fresh){
    const old=previous.get(id);
    if(fits(entry)&&!add(id,entry)&&old&&fits(old))add(id,old);
  }
  // Preserve compatible off-target rows when space remains, for a later pan.
  for(const [id,entry] of fresh)add(id,entry);
  for(const [id,entry] of previous)add(id,entry);
  return result;
}
