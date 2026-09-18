import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createToolServer } from '../server.mjs';

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'courses-tools-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  for (const name of ['alpha', 'beta']) {
    await mkdir(join(directory, name, 'dist'), { recursive: true });
    await writeFile(join(directory, name, 'dist/index.html'), `<h1>${name}</h1>`);
  }
  return directory;
}

async function serve(t, options) {
  const server = await createToolServer(options);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  return `http://127.0.0.1:${server.address().port}`;
}

test('COURSE_TOOL selects different prebuilt tools without rebuilding', async t => {
  const toolsDirectory = await fixture(t);
  const previous = process.env.COURSE_TOOL;
  t.after(() => {
    if (previous === undefined) delete process.env.COURSE_TOOL;
    else process.env.COURSE_TOOL = previous;
  });
  for (const tool of ['alpha', 'beta']) {
    process.env.COURSE_TOOL = tool;
    const url = await serve(t, { toolsDirectory });
    const response = await fetch(url);
    assert.equal(response.status, 200);
    assert.equal(await response.text(), `<h1>${tool}</h1>`);
  }
});

test('serves worker modules, handles HEAD and reports missing files correctly', async t => {
  const toolsDirectory = await fixture(t);
  await writeFile(join(toolsDirectory, 'alpha/dist/worker.js'), 'postMessage(42);');
  const url = await serve(t, { tool: 'alpha', toolsDirectory });
  const worker = await fetch(`${url}/worker.js?v=1`);
  assert.match(worker.headers.get('content-type'), /javascript/);
  assert.equal(await worker.text(), 'postMessage(42);');
  const head = await fetch(url, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  assert.ok(Number(head.headers.get('content-length')) > 0);
  assert.equal((await fetch(`${url}/missing.js`)).status, 404);
  assert.equal((await fetch(url, { method: 'POST' })).status, 405);
  assert.equal((await fetch(`${url}/%ZZ`)).status, 400);
});

test('rejects unknown tools, path-like tool names and missing builds', async t => {
  const toolsDirectory = await fixture(t);
  for (const tool of ['unknown', '../alpha', '/alpha']) {
    await assert.rejects(createToolServer({ tool, toolsDirectory }), /Unknown COURSE_TOOL/);
  }
  await mkdir(join(toolsDirectory, 'unbuilt'));
  await assert.rejects(createToolServer({ tool: 'unbuilt', toolsDirectory }), /npm run build/);
});

test('does not expose private files, other tools or symlinks outside the build', async t => {
  const toolsDirectory = await fixture(t);
  await writeFile(join(toolsDirectory, 'private.txt'), 'not public');
  await writeFile(join(toolsDirectory, 'alpha/dist/.env'), 'SECRET=not-public');
  await symlink(join(toolsDirectory, 'private.txt'), join(toolsDirectory, 'alpha/dist/leak.txt'));
  const url = await serve(t, { tool: 'alpha', toolsDirectory });
  for (const path of ['/.env', '/%2eenv', '/..%2f..%2fprivate.txt', '/leak.txt', '/tools/beta/dist/index.html']) {
    assert.equal((await fetch(url + path)).status, 404, path);
  }
});
