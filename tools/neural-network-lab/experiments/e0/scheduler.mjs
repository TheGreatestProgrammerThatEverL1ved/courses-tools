// Прототип двох незалежних черг; без React/store/UI чотирьох панелей E1.
export class Lane {
  constructor(factory, onResult, watchdog = 2000) {
    Object.assign(this, { factory, onResult, watchdog, nextId: 0, active: null, pending: null, target: null, ready: false,
      stats: { accepted: 0, stale: 0, replaced: 0, maxPending: 0, restarts: 0, timeouts: 0, errors: 0 } });
    this.start();
  }
  start() {
    this.ready = false;
    this.worker = this.factory();
    this.worker.onmessage = ({ data }) => {
      if (data.kind === 'ready') { this.ready = true; this.dispatch(); return; }
      if (data.kind === 'started') { this.started = data.requestId; return; }
      const current = this.active?.requestId === data.requestId;
      if (current) { clearTimeout(this.timer); this.active = null; }
      const wanted = this.target && ['requestId', 'documentEpoch', 'revision'].every(k => data[k] === this.target[k]);
      if (wanted && current && data.status !== 'cancelled') { this.stats.accepted++; this.onResult(data); }
      else this.stats.stale++;
      if (data.status === 'error') this.stats.errors++;
      this.dispatch();
    };
    this.worker.onerror = event => { event.preventDefault(); this.stats.errors++; this.restart(); };
  }
  submit(request) {
    const data = { ...request, requestId: ++this.nextId, inputAt: performance.now() };
    this.target = data;
    if (this.pending) this.stats.replaced++;
    this.pending = data; this.stats.maxPending = Math.max(this.stats.maxPending, 1);
    this.dispatch(); return data.requestId;
  }
  dispatch() {
    if (!this.ready || this.active || !this.pending) return;
    this.active = this.pending; this.pending = null;
    this.worker.postMessage(this.active);
    this.timer = setTimeout(() => {
      const timedOut = this.active;
      this.stats.timeouts++;
      if(this.target && ['requestId','documentEpoch','revision'].every(k=>timedOut[k]===this.target[k]))
        this.onResult({ ...timedOut, status: 'timeout' });
      else this.stats.stale++;
      this.restart();
    }, this.watchdog);
  }
  cancel() {
    this.target = null; this.pending = null;
    if (this.active) this.worker.postMessage({ kind: 'cancel', requestId: this.active.requestId });
  }
  restart() {
    clearTimeout(this.timer); this.worker.terminate(); this.active = null; this.stats.restarts++; this.start();
  }
  dispose() { clearTimeout(this.timer); this.worker.terminate(); }
}
