import { installFitTrace } from './fit-diagnostics.mjs';

// Real NativeWorker maths. Only delivery/transport is adversarial; no outcome,
// accuracy, limit, timer or product API is replaced by this observer.
export async function observeFitDelivery(page) {
  await page.addInitScript(installFitTrace);
  await page.addInitScript(() => {
    window.__fitWire = { hold: false, transport: false, held: [], last: [], records: [],
      release() {
        window.__fitTrace.record('release-start', { held: this.held.map(f => f.metadata) });
        this.hold = false; for (const f of this.held.splice(0)) f();
        window.__fitTrace.record('release-end', { held: this.held.length });
      },
      duplicate() { for (const f of this.last) f(); } };
    const Native = window.Worker;
    window.Worker = class extends Native {
      constructor(...args) {
        super(...args); this.owned = { id: window.__fitWire.records.length, listeners: 0, terminated: false };
        window.__fitWire.records.push(this.owned);
        super.addEventListener('error', e => window.__fitTrace.record('worker-error', { worker: this.owned.id, message: e.message }));
        super.addEventListener('messageerror', () => window.__fitTrace.record('worker-messageerror', { worker: this.owned.id }));
      }
      addEventListener(type, listener, options) {
        if (type !== 'message' || !this.owned) return super.addEventListener(type, listener, options);
        this.bindings ??= new Map();
        const wrapped = event => {
          const metadata = { worker: this.owned.id, ...window.__fitTrace.summary(event.data) };
          window.__fitTrace.record('worker-received', metadata);
          const deliver = () => {
            window.__fitTrace.record('worker-delivered', metadata);
            return typeof listener === 'function' ? listener.call(this, event) : listener.handleEvent(event);
          };
          deliver.metadata = metadata;
          if (event.data.type === 'fit-result') {
            window.__fitWire.last = [deliver];
            if (window.__fitWire.hold) {
              window.__fitWire.held.push(deliver); window.__fitTrace.record('worker-held', metadata); return;
            }
          }
          deliver();
        };
        this.bindings.set(listener, wrapped); this.owned.listeners++;
        super.addEventListener(type, wrapped, options);
      }
      removeEventListener(type, listener, options) {
        const wrapped = this.bindings?.get(listener);
        if (wrapped) { this.owned.listeners--; this.bindings.delete(listener); }
        return super.removeEventListener(type, wrapped ?? listener, options);
      }
      postMessage(message, ...rest) {
        window.__fitTrace.record('worker-post', { worker: this.owned.id, ...window.__fitTrace.summary(message) });
        if (message.type === 'fit-request' && window.__fitWire.transport) {
          window.__fitTrace.record('transport-throw', { worker: this.owned.id });
          throw new DOMException('test transport failure', 'DataCloneError');
        }
        try { return super.postMessage(message, ...rest); }
        catch (error) { window.__fitTrace.record('transport-error', { worker: this.owned.id, message: error.message }); throw error; }
      }
      terminate() {
        if (this.owned) { this.owned.terminated = true; window.__fitTrace.record('worker-terminate', { worker: this.owned.id }); }
        return super.terminate();
      }
    };
  });
}
