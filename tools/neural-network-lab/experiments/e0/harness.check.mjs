import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { serveExperiment } from './serve.mjs';
import { withBrowser } from './browser-session.mjs';

async function temporaryRoot(t) {
  const root = await mkdtemp(join(tmpdir(), 'nnlab-harness-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}
class FakeServer extends EventEmitter {
  closed = 0;
  listen() { queueMicrotask(() => this.emit('listening')); }
  address() { return { port: 1234 }; }
  close(callback) { this.closed++; callback(); }
}

test('serve: preparation failure removes the temporary directory', async t => {
  const root = await temporaryRoot(t);
  await assert.rejects(serveExperiment(new URL('https://invalid.example'), { temporaryRoot: root }), /file/);
  assert.deepEqual(await readdir(root), []);
  await assert.rejects(serveExperiment(new URL('./missing-build', import.meta.url), { temporaryRoot: root }), /e0:build/);
  assert.deepEqual(await readdir(root), []);
});

test('serve: factory/listen failures remove resources; close is idempotent', async t => {
  const root = await temporaryRoot(t);
  const build = new URL('./dist', import.meta.url);
  await assert.rejects(serveExperiment(build, { temporaryRoot: root, createServer: () => { throw new Error('factory'); } }), /factory/);
  assert.deepEqual(await readdir(root), []);
  for (const mode of ['event', 'throw', 'timeout', 'ok']) {
    const server = new FakeServer();
    if (mode === 'event') server.listen = () => queueMicrotask(() => server.emit('error', new Error('listen-failed')));
    if (mode === 'throw') server.listen = () => { throw new Error('listen-failed'); };
    if (mode === 'timeout') server.listen = () => {};
    const result = serveExperiment(build, { temporaryRoot: root, createServer: () => server, listenTimeout: 10 });
    if (mode === 'ok') {
      const session = await result;
      await Promise.all([session.close(), session.close()]);
    } else await assert.rejects(result, /listen-failed|startup-timeout/);
    assert.equal(server.closed, 1);
    assert.deepEqual(await readdir(root), []);
  }
});

test('serve: close failure still removes temporary files', async t => {
  const root = await temporaryRoot(t), server = new FakeServer();
  server.close = callback => callback(new Error('close-failed'));
  const session = await serveExperiment(undefined, { temporaryRoot: root, createServer: () => server });
  await assert.rejects(session.close(), /close-failed/);
  assert.deepEqual(await readdir(root), []);
});

test('browser: failed launch closes the server', async () => {
  let closed = 0;
  await assert.rejects(withBrowser(() => assert.fail('must not run'), {
    serve: async () => ({ close: async () => { closed++; } }),
    launch: async () => { throw new Error('launch-failed'); }
  }), /launch-failed/);
  assert.equal(closed, 1);
});

test('browser: failed scenario, deadline and failed close still close both resources', async () => {
  for (const mode of ['scenario', 'deadline', 'close', 'success']) {
    const closed = [];
    const session = withBrowser(async () => {
      if (mode === 'scenario') throw new Error('scenario-failed');
      if (mode === 'deadline') return new Promise(() => {});
      return 42;
    }, {
      serve: async () => ({ close: async () => { closed.push('server'); } }),
      launch: async () => ({ close: async () => {
        closed.push('browser');
        if (mode === 'close') throw new Error('close-failed');
      } }),
      timeout: 10
    });
    if (mode === 'success') assert.equal(await session, 42);
    else await assert.rejects(session, /failed|timeout/);
    assert.deepEqual(closed, ['browser', 'server']);
  }
});

// Окремий процес із підміною fetch: перевіряє завершення stalled download без мережі.
test('MathCAT preparation: stalled download aborts within its deadline', async () => {
  const script = `
    import assert from 'node:assert/strict';
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    AbortSignal.timeout = milliseconds => {
      assert.equal(milliseconds, 15000);
      return timeout(10);
    };
    globalThis.fetch = (_, { signal } = {}) => new Promise((_, reject) => {
      signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
    const keepAlive = setInterval(() => {}, 100);
    try {
      await assert.rejects(import(${JSON.stringify(new URL('./prepare-mathcat.mjs', import.meta.url).href)}),
        error => error.name === 'TimeoutError');
    } finally { clearInterval(keepAlive); }
  `;
  await promisify(execFile)(process.execPath, ['--input-type=module', '--eval', script], { timeout: 2000 });
});
