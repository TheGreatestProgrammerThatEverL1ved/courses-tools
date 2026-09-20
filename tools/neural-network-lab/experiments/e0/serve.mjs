import { mkdtemp, mkdir, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createToolServer } from '../../../../server.mjs';

function listen(server, timeout) {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      server.off('error', onError);
      server.off('listening', onListening);
    };
    const onError = error => { cleanup(); reject(error); };
    const onListening = () => { cleanup(); resolve(); };
    const timer = setTimeout(() => onError(new Error('server-startup-timeout')), timeout);
    server.once('error', onError);
    server.once('listening', onListening);
    try { server.listen(0, '127.0.0.1'); }
    catch (error) { onError(error); }
  });
}

// Той самий production-сервер, окремий каталог fixture-тулів; каркас не замінюється.
// Підміна createServer/temporaryRoot потрібна для перевірки відмов без відкриття порту.
export async function serveExperiment(build = new URL('./dist', import.meta.url), {
  createServer = createToolServer, temporaryRoot = tmpdir(), listenTimeout = 5000
} = {}) {
  const directory = await mkdtemp(join(temporaryRoot, 'nnlab-e0-'));
  let server, closing;
  const close = () => closing ??= (async () => {
    try {
      if (server) {
        await new Promise((resolve, reject) => {
          server.close(error => {
            if (error && error.code !== 'ERR_SERVER_NOT_RUNNING') reject(error);
            else resolve();
          });
          server.closeAllConnections?.();
        });
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  })();

  try {
    await mkdir(join(directory, 'e0'));
    await symlink(fileURLToPath(build), join(directory, 'e0/dist'));
    server = await createServer({ toolsDirectory: directory, tool: 'e0' });
    await listen(server, listenTimeout);
    return { url: `http://127.0.0.1:${server.address().port}`, close };
  } catch (error) {
    await close();
    if (error.message.includes('not built')) {
      throw new Error('E0 build unavailable: run e0:build; for the MathCAT page run e0:prepare-mathcat', { cause: error });
    }
    throw error;
  }
}

if (import.meta.main) {
  const server = await serveExperiment();
  console.log(server.url);
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => server.close().catch(error => {
      console.error(error);
      process.exitCode = 1;
    }));
  }
}
