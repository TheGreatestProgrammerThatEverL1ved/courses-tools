import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startReadinessProbe } from '../../src/workers/readiness.ts';
import type { ProbeStatus } from '../../src/workers/readiness.ts';
import type { ReadinessRequest } from '../../src/workers/protocol.ts';

class FakeWorker extends EventTarget {
  request: ReadinessRequest | undefined;
  terminations = 0;
  postMessage(request: ReadinessRequest) { this.request = request; }
  terminate() { this.terminations += 1; }
  reply(data: unknown) { this.dispatchEvent(new MessageEvent('message', { data })); }
}

test('готовність потребує відповіді на конкретний запит; cleanup завершує Worker один раз', () => {
  const worker = new FakeWorker();
  const statuses: ProbeStatus[] = [];
  const dispose = startReadinessProbe(status => statuses.push(status), () => worker);
  try {
    assert.deepEqual(statuses, [{ phase: 'pending' }]);
    assert.equal(worker.request?.type, 'ping');
    assert.ok(worker.request?.token);
    worker.reply({ type: 'pong', token: worker.request.token });
    assert.deepEqual(statuses, [{ phase: 'pending' }, { phase: 'ready' }]);
    assert.equal(worker.terminations, 0);
    dispose();
    dispose();
    worker.reply({ type: 'pong', token: worker.request.token });
    worker.dispatchEvent(new Event('error'));
    assert.equal(worker.terminations, 1);
    assert.equal(statuses.length, 2);
  } finally { dispose(); }
});

test('cleanup до відповіді прибирає слухачів і таймер', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const worker = new FakeWorker();
  const statuses: ProbeStatus[] = [];
  const dispose = startReadinessProbe(status => statuses.push(status), () => worker);
  dispose();
  worker.reply({ type: 'pong', token: worker.request?.token });
  t.mock.timers.tick(5000);
  assert.deepEqual(statuses, [{ phase: 'pending' }]);
  assert.equal(worker.terminations, 1);
});

for (const eventName of ['error', 'messageerror']) {
  test(`${eventName} показує помилку й завершує Worker`, () => {
    const worker = new FakeWorker();
    const statuses: ProbeStatus[] = [];
    const dispose = startReadinessProbe(status => statuses.push(status), () => worker);
    try {
      worker.dispatchEvent(new Event(eventName));
      assert.equal(statuses.at(-1)?.phase, 'error');
      assert.equal(worker.terminations, 1);
    } finally { dispose(); }
  });
}

test('відсутня відповідь завершується зрозумілою помилкою', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const worker = new FakeWorker();
  const statuses: ProbeStatus[] = [];
  const dispose = startReadinessProbe(status => statuses.push(status), () => worker);
  try {
    t.mock.timers.tick(5000);
    assert.deepEqual(statuses.at(-1), {
      phase: 'error', message: 'Фоновий модуль не відповів. Повторіть перевірку.',
    });
    assert.equal(worker.terminations, 1);
  } finally { dispose(); }
});

test('неправильний token або форма відповіді не підтверджує готовність', () => {
  for (const data of [null, {}, { type: 'ping' }, { type: 'pong', token: 'unrelated' }]) {
    const worker = new FakeWorker();
    const statuses: ProbeStatus[] = [];
    const dispose = startReadinessProbe(status => statuses.push(status), () => worker);
    try {
      worker.reply(data);
      assert.equal(statuses.at(-1)?.phase, 'error');
      assert.equal(worker.terminations, 1);
    } finally { dispose(); }
  }
});

test('синхронна відмова конструктора або postMessage не залишає активної сесії', () => {
  for (const source of ['constructor', 'postMessage']) {
    const worker = new FakeWorker();
    const statuses: ProbeStatus[] = [];
    const dispose = startReadinessProbe(status => statuses.push(status), () => {
      if (source === 'constructor') throw new Error('Worker unavailable');
      worker.postMessage = () => { throw new Error('Cannot send'); };
      return worker;
    });
    try {
      assert.equal(statuses.at(-1)?.phase, 'error');
      assert.equal(worker.terminations, source === 'constructor' ? 0 : 1);
    } finally { dispose(); }
  }
});
