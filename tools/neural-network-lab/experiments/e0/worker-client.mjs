// Спільний RPC лише для двох E0-сторінок. Після транспортного збою потрібна нова сесія;
// автоматично повторювати import/export небезпечно і цей прототип цього не робить.
export class WorkerClient {
  constructor(factory, { startupTimeout = 5000, requestTimeout = 10000 } = {}) {
    this.pending = new Map();
    this.nextId = 0;
    this.requestTimeout = requestTimeout;
    this.failure = null;
    this.worker = null;
    this.ready = new Promise((resolve, reject) => {
      this.resolveReady = resolve;
      this.rejectReady = reject;
    });
    // Сторінка може підписатися на ready пізніше; rejection усе одно дістанеться її await.
    this.ready.catch(() => {});
    this.startupTimer = setTimeout(() => this.fail(new Error('worker-startup-timeout')), startupTimeout);
    try {
      this.worker = factory();
      this.worker.onmessage = ({ data }) => this.receive(data);
      this.worker.onerror = event => {
        event.preventDefault();
        this.fail(new Error(event.message || 'worker-error'));
      };
      this.worker.onmessageerror = () => this.fail(new Error('worker-messageerror'));
    } catch (error) {
      this.fail(error);
    }
  }

  receive(data) {
    if (this.failure) return;
    if (data?.kind === 'ready') {
      clearTimeout(this.startupTimer);
      this.resolveReady(data);
      return;
    }
    const call = this.pending.get(data?.requestId);
    if (!call) return; // Невідомий, повторний або вже завершений запит.
    this.pending.delete(data.requestId);
    clearTimeout(call.timer);
    if (data.error || data.status === 'error') call.reject(new Error(data.error || 'worker-request-error'));
    else call.resolve(data);
  }

  async request(data) {
    await this.ready;
    if (this.failure) throw this.failure;
    const requestId = ++this.nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.fail(new Error('worker-request-timeout')), this.requestTimeout);
      this.pending.set(requestId, { resolve, reject, timer });
      try {
        this.worker.postMessage({ ...data, requestId });
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(requestId);
        reject(error);
      }
    });
  }

  fail(error) {
    if (this.failure) return;
    this.failure = error;
    clearTimeout(this.startupTimer);
    if (this.worker) {
      this.worker.onmessage = this.worker.onerror = this.worker.onmessageerror = null;
      this.worker.terminate();
      this.worker = null;
    }
    this.rejectReady(error);
    for (const call of this.pending.values()) {
      clearTimeout(call.timer);
      call.reject(error);
    }
    this.pending.clear();
  }

  dispose() {
    this.fail(new Error('worker-disposed'));
  }
}
