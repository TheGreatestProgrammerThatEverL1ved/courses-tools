import { createComputationScheduler } from '../../src/workers/scheduler.ts';
import { mountPlotBoard } from '../../src/plot/board.ts';
import { clipSegments } from '../../src/plot/clip.ts';
import { check } from '../preview-pc1/fixtures.ts';
import { Reserve, halo, bytes, intervals, length } from './cache.ts';

const now = () => performance.now();
const assert = (ok, message) => { if (!ok) throw Error(message); };
const style = { color: '#ff0000', width: 2, opacity: 1, line: 'solid' } as const;
const renderer = mountPlotBoard(document.querySelector('#persistent-board') as HTMLDivElement);
const snapshot = (source, viewport) => ({ rows: [], plot: { curves: [{ id: 'editor-expression', source }], viewport } });
const entry = p => {
  const curve = p.geometry.curves[0];
  assert(curve.result.ok && !('kind' in curve.result.value), 'expected sampled curve');
  return { requestId: p.metadata.requestId, viewport: p.geometry.viewport, ...curve.result.value };
};
const intersection = (a, b) => a.reduce((sum, [l, r]) => sum + b.reduce((n, [x, y]) => n + Math.max(0, Math.min(r, y) - Math.max(l, x)), 0), 0);
function addedOracle(segments, viewport, source) {
  check({ viewport, curves: [{ result: { value: { segments } } }] }, source);
  for (const segment of segments) for (const [x,y] of segment) {
    const exact = source==='x-12'?x-12:source==='x^2'?x*x:source==='1/x'?1/x:1/(1+Math.exp(-1e6*(x-.123456789)));
    assert(Math.abs(exact-y)*viewport.height/(viewport.yMax-viewport.yMin)<=.505, 'added vertex accuracy');
  }
}

// No mock scheduler: the adapter observes the real Worker and strips only test metrics.
function lane(name, trace) {
  const receipts = new Map(), workers = [], posts = [];
  const scheduler = createComputationScheduler({ createWorker() {
    const created = now(), worker = new Worker(new URL('../../src/workers/compute.worker.ts', import.meta.url), { type: 'module' });
    const life = { created, ready: null, terminated: null }; workers.push(life);
    trace.push({ event: 'worker-create', lane: name, at: created });
    const wrappers = new Map();
    return {
      postMessage(message) {
        const at = now(); posts.push({ ...message, at });
        trace.push({ event: message.type === 'evaluate' ? 'post' : message.type, lane: name, at, requestId: message.requestId });
        worker.postMessage(message);
      },
      addEventListener(type, listener) {
        if (type !== 'message') { worker.addEventListener(type, listener); return; }
        const wrapped = event => {
          const receipt = now(), { __experiment: metrics, ...data } = event.data;
          if (data.type === 'ready') life.ready = receipt;
          const record = { receipt, handlerEnd: null, metrics, type: data.type };
          if (data.requestId) receipts.set(data.requestId, record);
          trace.push({ event: data.type === 'result' ? 'receipt' : data.type, lane: name, at: receipt, requestId: data.requestId });
          listener(new MessageEvent('message', { data }));
          record.handlerEnd = now();
        };
        wrappers.set(listener, wrapped); worker.addEventListener(type, wrapped);
      },
      removeEventListener(type, listener) { worker.removeEventListener(type, wrappers.get(listener) ?? listener); wrappers.delete(listener); },
      terminate() { life.terminated = now(); trace.push({ event: 'terminate', lane: name, at: life.terminated }); worker.terminate(); },
    };
  }});
  return { scheduler, receipts, workers, posts };
}

export class PersistentExperiment {
  trace = [];
  main = lane('main', this.trace);
  spec;
  cache = new Reserve('H');
  versions = { documentEpoch: 1, mathRevision: 1, inputRevision: 0, viewportRevision: 0 };
  generation = 0; wanted = 0; disposed = false; frame; pending; base; accepted;
  source = ''; mode = 'B'; preparation = []; reserveJob; lastReserve; cancelled = [];
  constructor() {
    this.main.scheduler.subscribe(() => {
      const state = this.main.scheduler.getSnapshot();
      assert(!(state.phase === 'waiting' && state.recovery) && state.phase !== 'error', 'main scheduler recovery/error');
    });
  }
  fence(reason, source = this.source, viewport?) {
    this.generation++; this.wanted++;
    this.stopReserve(reason);
    // cancel() intentionally preserves scheduler.previous in production. The
    // speculative lane has no publication consumer across a hard fence.
    this.spec?.scheduler.restart();
    this.cache.fence(JSON.stringify([this.generation, source, this.versions.documentEpoch, this.versions.mathRevision,
      this.versions.inputRevision, viewport?.width, viewport?.height, 'production-default/0.5']));
    this.base = this.accepted = undefined;
    if (this.frame !== undefined) cancelAnimationFrame(this.frame);
    this.frame = undefined;
    if (this.pending) { this.pending.resolve({ status: 'coalesced' }); this.pending = undefined; }
    this.trace.push({ event: 'fence', reason, at: now(), generation: this.generation });
  }
  stopReserve(reason) {
    const job = this.reserveJob;
    if (!job) return;
    // Revoke owner before cancel settles its promise, including settled-but-not-run delivery.
    this.reserveJob = undefined;
    const at = now(); this.spec.scheduler.cancel(); const cancelEnd = now();
    const row = { reason, at, requestId: job.ticket.requestId, started: job.started,
      cancelEnd, cancellationMs: cancelEnd - at, elapsedToCancel: cancelEnd - job.started, evaluations: null };
    this.cancelled.push(row); this.trace.push({ event: 'reserve-cancel', ...row });
  }
  startReserve(publication) {
    if (this.mode !== 'H' || this.disposed) return;
    const h = halo(publication.geometry.viewport);
    if (!h) { this.trace.push({ event: 'halo-rejected', at: now() }); return; }
    this.stopReserve('accepted-replacement');
    this.spec ??= lane('speculative', this.trace);
    const key = this.cache.key, generation = this.cache.generation, owner = this.generation;
    const started = now(), ticket = this.spec.scheduler.submit(snapshot(this.source, h), this.versions), submitMs = now() - started;
    const job = { ticket, started, submitMs }; this.reserveJob = job;
    this.lastReserve = ticket.completion.then(result => {
      const continuation = now();
      if (this.disposed || this.reserveJob !== job || owner !== this.generation || result.status !== 'current') return { retained: false, status: result.status };
      this.reserveJob = undefined;
      const p = result.publication, e = entry(p), t = now();
      const retained = this.cache.insert({ ...e, provenance: 'speculative-reserve' }, key, generation);
      const insertion = now() - t, receipt = this.spec.receipts.get(ticket.requestId);
      const row = { requestId: ticket.requestId, started, continuation, wall: continuation - started, submitMs, insertion, retained,
        receipt, stats: e.stats, bytes: bytes(p), resident: this.cache.resident(),
        vertices: e.segments.reduce((n, s) => n + s.length, 0) };
      this.preparation.push(row);
      this.trace.push({ event: 'reserve-ready', at: now(), requestId: ticket.requestId, retained });
      return row;
    });
  }
  project(viewport) {
    const start = now(), b = this.base ? clipSegments(this.base.segments, viewport) : [], added = this.mode === 'H' ? this.cache.project(viewport) : [];
    const segments = [...b, ...added], clipping = now() - start;
    const br = intervals(b), pr = intervals(segments), lostBaseline = length(br) - intersection(br, pr);
    assert(lostBaseline < 1e-10, 'lost B');
    return { b, added, segments, clipping, lostBaseline, baseline: length(br), coverage: length(pr) };
  }
  input(viewport, { reserve = true } = {}) {
    assert(!this.disposed, 'disposed input');
    const at = now(), serial = ++this.wanted, generation = this.generation;
    this.stopReserve('input');
    this.accepted = undefined;
    const preview = this.project(viewport), renderBegin = now();
    renderer.render(preview.segments, viewport, style);
    const previewCommit = now();
    const row = { input: at, serial, generation, viewport, ...preview, previewRenderBegin: renderBegin, previewCommit,
      costs: { clipping: preview.clipping, renderer: previewCommit - renderBegin, submit: 0, handler: 0, insertion: 0 }, frames: [] };
    this.trace.push({ event: 'input', at, serial }, { event: 'preview', at: previewCommit, serial,
      vertices: preview.segments.reduce((n, s) => n + s.length, 0), added: preview.added.reduce((n, s) => n + s.length, 0), lostBaseline: preview.lostBaseline });
    if (this.frame !== undefined) cancelAnimationFrame(this.frame);
    if (this.pending) this.pending.resolve({ status: 'coalesced' });
    return new Promise<any>((resolve, reject) => {
      this.pending = { resolve };
      this.frame = requestAnimationFrame(timestamp => {
        this.frame = undefined; this.pending = undefined;
        row.rafTimestamp = timestamp; row.callbackEntry = now();
        if (this.disposed || generation !== this.generation || serial !== this.wanted) return resolve({ status: 'fenced' });
        row.submitBegin = now();
        const ticket = this.main.scheduler.submit(snapshot(this.source, viewport), { ...this.versions, viewportRevision: ++this.versions.viewportRevision });
        row.submitEnd = now(); row.requestId = ticket.requestId; row.costs.submit = row.submitEnd - row.submitBegin;
        this.trace.push({ event: 'submit', at: row.submitBegin, serial, requestId: ticket.requestId });
        let done = false, frame;
        const tick = timestamp => { row.frames.push({ timestamp, entry: now(), visible: preview.segments.length > 0 }); if (!done) frame = requestAnimationFrame(tick); };
        frame = requestAnimationFrame(tick);
        ticket.completion.then(result => {
          row.continuation = now(); row.status = result.status;
          done = true; cancelAnimationFrame(frame);
          this.trace.push({ event: 'complete', at: row.continuation, serial, requestId: ticket.requestId, status: result.status });
          if (this.disposed || generation !== this.generation || serial !== this.wanted || result.status !== 'current') return resolve(row);
          const p = result.publication, e = entry(p), receipt = this.main.receipts.get(ticket.requestId);
          row.receipt = receipt.receipt; row.handlerEnd = receipt.handlerEnd; row.worker = receipt.metrics;
          row.costs.handler = receipt.handlerEnd - receipt.receipt;
          row.finalClipBegin = now(); const final = clipSegments(e.segments, viewport); row.finalClipEnd = now();
          row.costs.clipping += row.finalClipEnd - row.finalClipBegin;
          row.renderBegin = now(); renderer.render(final, viewport, style); row.commit = now();
          row.costs.renderer += row.commit - row.renderBegin;
          this.base = e; this.accepted = p;
          this.trace.push({ event: 'final', at: row.commit, serial, requestId: ticket.requestId });
          // Post-commit functional checks/accounting do not delay renderer final.
          check(p.geometry, this.source);
          addedOracle(preview.added, viewport, this.source);
          row.full = length(intervals(final)); row.gain = row.full ? (row.coverage - row.baseline) / row.full : 0;
          row.missingFinal = row.full - intersection(intervals(final), intervals(preview.segments));
          row.finalBytes = bytes(p); row.previewBytes = bytes(preview.segments); row.residentBytes = this.cache.resident(); row.stats = e.stats; row.gaps = e.gaps;
          row.overlapVertices = preview.segments.reduce((n, s) => n + s.length, 0); row.numericPayloadLowerBound = row.overlapVertices * 16;
          const post = this.main.posts.find(p => p.type === 'evaluate' && p.requestId === ticket.requestId); row.post = post.at;
          row.arrival = row.receipt - at; row.commitLatency = row.commit - at;
          if (reserve) this.startReserve(p);
          resolve(row);
        }).catch(reject);
      });
    });
  }
  async trial(source, history, target, mode) {
    const started = now(), traceStart = this.trace.length, prepStart = this.preparation.length, cancelledStart = this.cancelled.length;
    this.fence('trial', source, target); this.source = source; this.mode = mode;
    const historyRows = [];
    for (const viewport of history) {
      historyRows.push(await this.input(viewport));
      if (mode === 'H') await this.lastReserve; // Explicit READY history, counted in historyWall.
    }
    const historyEnd = now(), row = await this.input(target);
    const preparation = this.preparation.slice(prepStart);
    // Charge the READY reserve's main work to this target as well as reporting
    // its separate history wall time. No nested span is counted twice.
    row.costs.preparation = preparation.reduce((n, p) => n + p.submitMs + p.insertion + p.receipt.handlerEnd - p.receipt.receipt, 0);
    const followup = this.reserveJob ? { requestId:this.reserveJob.ticket.requestId, started:this.reserveJob.started,
      submitMs:this.reserveJob.submitMs, evaluations:null } : undefined;
    row.costs.followupSubmit = followup?.submitMs ?? 0;
    return { ...row, mode, historyWall: historyEnd - started, totalWall: now() - started,
      history: historyRows, preparation, followup, cancelled: this.cancelled.slice(cancelledStart),
      trace: this.trace.slice(traceStart), mainWorkerCount: this.main.workers.length, specWorkerCount: this.spec?.workers.length ?? 0 };
  }
  dispose() { this.fence('dispose'); this.disposed = true; this.main.scheduler.dispose(); this.spec?.scheduler.dispose(); }
}

export function scenarios() {
  const v = (a, b, c, d) => ({ xMin: a, xMax: b, yMin: c, yMax: d, width: 800, height: 600 });
  const inputs = [['line', 'x-12', v(2,14,-12,4)], ['square', 'x^2', v(-1,1,0,1)], ['pole', '1/x', v(-5,5,-8,8)],
    ['sigmoid', '\\operatorname{sigmoid}(1000000(x-0.123456789))', v(-5,5,-.1,1.1)]];
  return inputs.flatMap(([name, source, o]) => {
    const shift = n => ({ ...o, xMin: o.xMin+n*(o.xMax-o.xMin), xMax: o.xMax+n*(o.xMax-o.xMin) });
    const zoom = n => { const cx=(o.xMin+o.xMax)/2, cy=(o.yMin+o.yMax)/2, dx=(o.xMax-o.xMin)*n/2, dy=(o.yMax-o.yMin)*n/2; return v(cx-dx,cx+dx,cy-dy,cy+dy); };
    const cases = [['smallPan',[o],shift(.1)], ['mediumPan',[o],shift(.4)], ['zoomOut',[o],zoom(1.5)], ['zoomIn',[o],zoom(1/1.5)],
      ['return',[o,shift(2)],o], ['exhaust',[o],shift(2)], ['jump',[o],shift(8)]];
    if (name === 'square') cases.push(['Yexpand',[v(-1,1,0,.25)],o]);
    return cases.map(([scenario, history, target]) => ({ name, source, scenario, history, target }));
  });
}

async function series(kind) {
  const experiment = new PersistentExperiment(), rows = [];
  const nullKeys = ['line/mediumPan','line/zoomIn','square/Yexpand','pole/zoomOut','sigmoid/mediumPan','sigmoid/return'];
  try {
    for (const c of scenarios()) {
      if (kind === 'null' && !nullKeys.includes(`${c.name}/${c.scenario}`)) continue;
      console.info(`L1 ${kind} ${c.name}/${c.scenario}`);
      for (let repeat = -2; repeat < 12; repeat++) {
        const order = repeat % 2 ? ['H','B'] : ['B','H'];
        for (const [position, mode] of order.entries()) {
          const actualMode = kind === 'null' ? 'B' : mode;
          const r = await experiment.trial(c.source, c.history, c.target, actualMode);
          if (repeat >= 0) rows.push({ ...r, name: c.name, scenario: c.scenario, repeat, position, mode, actualMode });
        }
      }
    }
    return { method: 'L1', kind, rows, workers: experiment.main.workers, speculativeWorkers: experiment.spec?.workers ?? [],
      traceCounts: Object.fromEntries([...new Set(experiment.trace.map(t=>t.event))].map(e=>[e,experiment.trace.filter(t=>t.event===e).length])) };
  } finally { experiment.dispose(); }
}

(window as any).persistent = { PersistentExperiment, scenarios, series, renderer, style, assert, entry, check, snapshot };
