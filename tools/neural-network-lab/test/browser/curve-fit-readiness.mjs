import { fitDiagnosticDestination, preserveFitFailure } from './fit-diagnostics.mjs';

// g-only observer: native delivery is unchanged, trace storage is capped by __fitTrace.
export function installReadinessWorkerTrace() {
  const trace = window.__fitTrace, read = trace.read;
  trace.read = function () {
    const rect = document.querySelector('#plane')?.getBoundingClientRect();
    return { ...read.call(this), actualDOMExtent: rect && { width: rect.width, height: rect.height } };
  };
  const Native = window.Worker;
  let sequence = 0;
  window.Worker = class extends Native {
    constructor(...args) {
      super(...args); this.traceId = ++sequence;
      this.observers = ['message', 'error', 'messageerror'].map(type => {
        const listener = event => trace.record(`g-worker-${type}`, { worker: this.traceId,
          message: event.message, data: type === 'message' ? trace.summary(event.data) : undefined });
        super.addEventListener(type, listener); return { type, listener };
      });
    }
    postMessage(message, ...rest) {
      trace.record('g-worker-post', { worker: this.traceId, ...trace.summary(message) });
      return super.postMessage(message, ...rest);
    }
    terminate() {
      trace.record('g-worker-terminate', { worker: this.traceId });
      for (const { type, listener } of this.observers) super.removeEventListener(type, listener);
      this.observers = []; return super.terminate();
    }
  };
}

// Coordinates the existing bounded collector with g's Node cleanup hooks.
export function createReadinessDiagnostics(artifacts, evidence, write) {
  const pages = new Map(), primary = new Set();
  evidence.cleanupErrors = [];
  const remember = (record, error) => { record.primary ??= error; primary.add(error); };
  const collect = (record, error, trigger) => record.collection ??= preserveFitFailure(record.page,
    { operation: 'g-ready', scenario: record.test.name, caseIndex: record.caseIndex,
      requestedSource: record.source, trigger }, error, write).catch(() => {});
  async function beforeCleanup(record) {
    if (record.active && !record.collection) await collect(record,
      record.test.signal?.reason ?? new Error('cleanup while g-ready is pending'), 'cleanup-before-ready-settled');
    await record.collection;
  }
  async function cleanup(actions, preserve, stage) {
    let first;
    for (const action of actions) try { await action(); } catch (error) {
      first ??= error; evidence.cleanupErrors.push({ stage, message: error.message, stack: error.stack });
    }
    if (first && !preserve()) throw first;
  }
  return {
    attach(page, test) {
      fitDiagnosticDestination(page, artifacts);
      pages.set(page, { page, test, caseIndex: -1, active: false });
    },
    case(page, source) { const r = pages.get(page); r.caseIndex++; r.source = source; },
    async ready(page, action = () => page.waitForFunction(() => window.__curveFit.canFit())) {
      const r = pages.get(page); r.active = true;
      try { return await action(); }
      catch (error) { remember(r, error); await collect(r, error, 'ready-failure'); throw error; }
      finally { r.active = false; }
    },
    async scenario(test, body) {
      try { return await body(test); }
      catch (error) { primary.add(error); for (const r of pages.values()) if (r.test === test) remember(r, error); throw error; }
    },
    handled(page, error) {
      const r = pages.get(page);
      if (r.primary !== error) throw new Error('Expected g-ready error identity changed');
      r.primary = undefined; primary.delete(error);
    },
    async cleanupPage(page, ...actions) {
      const r = pages.get(page); await beforeCleanup(r);
      try { await cleanup(actions, () => !!r.primary || r.test.signal?.aborted, r.test.name); }
      finally { pages.delete(page); }
    },
    async cleanupAll(test, ...actions) {
      await Promise.all([...pages.values()].map(beforeCleanup));
      await cleanup(actions, () => primary.size > 0 || test.signal?.aborted, 'parent');
    },
  };
}
