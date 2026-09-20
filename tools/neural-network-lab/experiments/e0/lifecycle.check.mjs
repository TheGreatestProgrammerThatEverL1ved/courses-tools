import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Lane } from './scheduler.mjs';

class FakeWorker {
  sent = [];
  terminated = false;
  postMessage(data) { this.sent.push(data); }
  terminate() { this.terminated = true; }
  message(data) { this.onmessage?.({ data }); }
}
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const request = { kind: 'network', documentEpoch: 1, revision: 1 };

function setup(t, options = {}) {
  const workers = [], results = [];
  const lane = new Lane(() => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker;
  }, result => results.push(result), 30, { startupTimeout: 20, maxRestarts: 1, ...options });
  t.after(() => lane.dispose());
  return { lane, workers, results };
}

test('Lane: dispose discards already queued worker messages', t => {
  const { lane, workers, results } = setup(t);
  const worker = workers[0];
  worker.message({ kind: 'ready' });
  lane.submit(request);
  const reply = { ...worker.sent[0], status: 'ok' };
  const queuedMessage = worker.onmessage;
  lane.dispose();
  queuedMessage({ data: reply });
  assert.deepEqual(results, []);
  assert.equal(lane.active, null);
  assert.equal(lane.pending, null);
  assert.throws(() => lane.submit(request), /disposed/);
});

test('Lane: wrong revision cannot retire the active request', t => {
  const { lane, workers, results } = setup(t);
  const worker = workers[0];
  worker.message({ kind: 'ready' });
  lane.submit(request);
  const sent = worker.sent[0];
  worker.message({ ...sent, revision: 999, status: 'ok' });
  assert.equal(lane.active?.requestId, sent.requestId);
  worker.message({ ...sent, status: 'ok' });
  assert.equal(results.length, 1);
});

test('Lane: startup timeout settles pending work and stops restarting', async t => {
  const { lane, workers, results } = setup(t);
  lane.submit(request);
  await pause(100);
  assert.equal(workers.length, 2);
  assert.ok(workers.every(worker => worker.terminated));
  assert.equal(results.at(-1)?.status, 'error');
  assert.equal(lane.pending, null);
  assert.throws(() => lane.submit(request), /failed/);
});

test('Lane: old worker ready/error events cannot revive a replacement', t => {
  const { lane, workers } = setup(t);
  const old = workers[0], queuedMessage = old.onmessage;
  old.message({ kind: 'ready' });
  lane.restart();
  queuedMessage({ data: { kind: 'ready' } });
  assert.equal(lane.ready, false);
  workers[1].message({ kind: 'ready' });
  assert.equal(lane.ready, true);
});

// RPC не перезапускає import/export автоматично: кожна відмова завершує очікування.
const { WorkerClient } = await import('./worker-client.mjs');
function clientSetup(t, options) {
  const worker = new FakeWorker();
  const client = new WorkerClient(() => worker, { startupTimeout: 20, requestTimeout: 20, ...options });
  t.after(() => client.dispose());
  return { worker, client };
}

test('RPC: construction failure and startup timeout reject ready and requests', async t => {
  const failed = new WorkerClient(() => { throw new Error('construction'); });
  await assert.rejects(failed.ready, /construction/);
  await assert.rejects(failed.request({}), /construction/);
  const { client, worker } = clientSetup(t);
  await assert.rejects(client.request({}), /startup-timeout/);
  assert.equal(worker.terminated, true);
  assert.equal(client.pending.size, 0);
});

for (const eventName of ['onerror', 'onmessageerror']) {
  test(`RPC: ${eventName} rejects every pending request`, async t => {
    const { client, worker } = clientSetup(t);
    worker.message({ kind: 'ready' });
    const requests = [client.request({}), client.request({})];
    const settled = Promise.all(requests.map(p => assert.rejects(p, /worker-/)));
    await Promise.resolve();
    worker[eventName]({ preventDefault() {} });
    await settled;
    assert.equal(client.pending.size, 0);
    assert.equal(worker.terminated, true);
  });
}

test('RPC: request timeout terminates a hung worker', async t => {
  const { client, worker } = clientSetup(t);
  worker.message({ kind: 'ready' });
  await assert.rejects(client.request({}), /request-timeout/);
  assert.equal(worker.terminated, true);
  assert.equal(client.pending.size, 0);
});

test('RPC: dispose settles ready, in-flight work, and ignores late replies', async t => {
  const initial = clientSetup(t);
  const waiting = assert.rejects(initial.client.request({}), /disposed/);
  initial.client.dispose();
  await waiting;
  const { client, worker } = clientSetup(t);
  worker.message({ kind: 'ready' });
  const result = assert.rejects(client.request({}), /disposed/);
  await Promise.resolve();
  const queuedMessage = worker.onmessage, reply = { ...worker.sent[0], value: 42 };
  client.dispose();
  queuedMessage({ data: reply });
  await result;
  assert.equal(client.pending.size, 0);
  await assert.rejects(client.request({}), /disposed/);
});

test('RPC: postMessage failure is local; duplicate replies do not complete another call', async t => {
  const { client, worker } = clientSetup(t);
  worker.message({ kind: 'ready' });
  worker.postMessage = () => { throw new Error('clone-error'); };
  await assert.rejects(client.request({}), /clone-error/);
  assert.equal(client.pending.size, 0);
  worker.postMessage = FakeWorker.prototype.postMessage;
  const first = client.request({});
  await Promise.resolve();
  worker.message({ requestId: 2, value: 42 });
  assert.equal((await first).value, 42);
  const second = client.request({});
  await Promise.resolve();
  worker.message({ requestId: 2, value: 99 });
  assert.equal(client.pending.size, 1);
  worker.message({ requestId: 3, value: 7 });
  assert.equal((await second).value, 7);
});

test('Lane: error/messageerror retry count stays bounded, even after ready', t => {
  const { lane, workers, results } = setup(t);
  workers[0].message({ kind: 'ready' });
  lane.submit(request);
  workers[0].onerror({ preventDefault() {}, message: 'broken' });
  assert.equal(results.at(-1).error, 'broken');
  workers[1].message({ kind: 'ready' });
  lane.submit({ ...request, revision: 2 });
  workers[1].onmessageerror({});
  assert.equal(lane.failed, true);
  assert.equal(workers.length, 2);
  assert.equal(results.at(-1).error, 'worker-messageerror');
  assert.equal(lane.pending, null);
});

test('Lane: constructor and postMessage failures settle instead of hanging', async t => {
  const results = [];
  const lane = new Lane(() => { throw new Error('construction'); }, r => results.push(r), 20, { maxRestarts: 1 });
  t.after(() => lane.dispose());
  lane.submit(request);
  await pause(10);
  assert.equal(lane.failed, true);
  assert.match(results.at(-1).error, /construction/);
  const next = setup(t);
  next.workers[0].message({ kind: 'ready' });
  next.workers[0].postMessage = () => { throw new Error('clone-error'); };
  next.lane.submit(request);
  assert.equal(next.results.at(-1).error, 'clone-error');
  assert.equal(next.workers[0].terminated, true);
});
