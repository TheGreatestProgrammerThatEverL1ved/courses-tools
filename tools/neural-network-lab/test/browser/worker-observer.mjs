// Спостерігає реальний NativeWorker; жодних синтетичних pong/підмін обчислень.
export async function observeWorkers(page) {
  await page.addInitScript(() => {
    const NativeWorker = window.Worker;
    window.__workerTraffic = [];
    window.Worker = class extends NativeWorker {
      constructor(...args) {
        super(...args);
        const record = { requests: [], responses: [], terminated: false };
        this.record = record;
        window.__workerTraffic.push(record);
        this.addEventListener('message', event => record.responses.push(event.data));
      }
      postMessage(message, ...rest) { this.record.requests.push(message); return super.postMessage(message, ...rest); }
      terminate() { this.record.terminated = true; return super.terminate(); }
    };
  });
}

export async function waitForPong(page) {
  await page.waitForFunction(() => window.__workerTraffic.some(record => !record.terminated
    && record.requests.some(request => record.responses.some(response => request.type === 'ping'
      && response.type === 'pong' && request.token === response.token))));
}
