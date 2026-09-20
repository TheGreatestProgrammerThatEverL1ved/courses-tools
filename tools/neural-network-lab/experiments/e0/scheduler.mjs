const sameRequest = (left, right) => left && right &&
  ['requestId', 'documentEpoch', 'revision'].every(key => left[key] === right[key]);

// Прототип latest-only черги, не production scheduler E2/E7.
// Ліміт restart діє на весь строк життя Lane, а не скидається повідомленням ready.
export class Lane {
  constructor(factory, onResult, watchdog = 2000, { startupTimeout = 5000, maxRestarts = 2 } = {}) {
    Object.assign(this, { factory, onResult, watchdog, startupTimeout, maxRestarts });
    this.nextId = 0;
    this.active = this.pending = this.target = null;
    this.ready = false;
    this.disposed = false;
    this.failed = false;
    this.stats = { accepted: 0, stale: 0, replaced: 0, maxPending: 0, restarts: 0, timeouts: 0, errors: 0 };
    this.start();
  }

  start() {
    if (this.disposed || this.failed) return;
    this.ready = false;
    this.started = null;
    try {
      const worker = this.factory();
      this.worker = worker;
      const currentWorker = () => !this.disposed && !this.failed && this.worker === worker;
      this.timer = setTimeout(() => {
        if (currentWorker()) this.fault('worker-startup-timeout', 'timeout');
      }, this.startupTimeout);
      worker.onmessage = ({ data }) => {
        if (!currentWorker()) return;
        if (data.kind === 'ready') {
          if (!this.ready) {
            clearTimeout(this.timer);
            this.ready = true;
            this.dispatch();
          }
          return;
        }
        if (data.kind === 'started') {
          if (this.active?.requestId === data.requestId) this.started = data.requestId;
          return;
        }
        // Перевіряємо всі версії ДО зняття active і його watchdog.
        if (!sameRequest(this.active, data)) {
          this.stats.stale++;
          return;
        }
        clearTimeout(this.timer);
        this.active = null;
        const wanted = sameRequest(this.target, data);
        try {
          if (wanted && data.status !== 'cancelled') {
            this.target = null;
            this.stats.accepted++;
            if (data.status === 'error') this.stats.errors++;
            this.onResult(data);
          } else this.stats.stale++;
        } finally {
          this.dispatch();
        }
      };
      worker.onerror = event => {
        event.preventDefault();
        if (currentWorker()) this.fault(event.message || 'worker-error');
      };
      worker.onmessageerror = () => {
        if (currentWorker()) this.fault('worker-messageerror');
      };
    } catch (error) {
      // Не викликаємо callback до того, як власник завершить конструювання Lane.
      queueMicrotask(() => {
        if (!this.disposed && !this.failed) this.fault(error.message);
      });
    }
  }

  submit(request) {
    if (this.disposed) throw new Error('lane-disposed');
    if (this.failed) throw new Error('lane-failed');
    const data = { ...request, requestId: ++this.nextId, inputAt: performance.now() };
    this.target = data;
    if (this.pending) this.stats.replaced++;
    this.pending = data;
    this.stats.maxPending = Math.max(this.stats.maxPending, 1);
    this.dispatch();
    return data.requestId;
  }

  dispatch() {
    if (this.disposed || this.failed || !this.ready || this.active || !this.pending) return;
    this.active = this.pending;
    this.pending = null;
    this.timer = setTimeout(() => this.fault('worker-request-timeout', 'timeout'), this.watchdog);
    try {
      this.worker.postMessage(this.active);
    } catch (error) {
      this.fault(error.message);
    }
  }

  fault(error, status = 'error') {
    if (this.disposed || this.failed) return;
    this.stats[status === 'timeout' ? 'timeouts' : 'errors']++;
    const active = this.active;
    this.active = null;
    try {
      if (sameRequest(this.target, active)) {
        this.target = null;
        this.onResult({ ...active, status, error });
      } else if (active) this.stats.stale++;
    } finally {
      this.restart(error);
    }
  }

  cancel() {
    if (this.disposed || this.failed) return;
    this.target = this.pending = null;
    if (this.active) {
      try { this.worker.postMessage({ kind: 'cancel', requestId: this.active.requestId }); }
      catch (error) { this.fault(error.message); }
    }
    // Якщо cooperative cancel не відповість, чинний watchdog завершить Worker.
  }

  stopWorker() {
    clearTimeout(this.timer);
    this.ready = false;
    this.started = null;
    if (this.worker) {
      this.worker.onmessage = this.worker.onerror = this.worker.onmessageerror = null;
      this.worker.terminate();
      this.worker = null;
    }
  }

  restart(error = 'worker-restarted') {
    if (this.disposed || this.failed) return;
    this.stopWorker();
    this.active = null;
    if (this.stats.restarts >= this.maxRestarts) {
      this.failed = true;
      const target = this.target;
      this.target = this.pending = null;
      if (target) this.onResult({ ...target, status: 'error', error: `restart-limit: ${error}` });
      return;
    }
    this.stats.restarts++;
    this.start();
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.stopWorker();
    this.active = this.pending = this.target = null;
  }
}
