import { mkdtemp, mkdir, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import { createToolServer } from '../../../../server.mjs';

// Той самий production-сервер, окремий каталог fixture-тулів; каркас не замінюється.
export async function serveExperiment(build = new URL('./dist', import.meta.url)) {
  const directory = await mkdtemp(join(tmpdir(), 'nnlab-e0-'));
  await mkdir(join(directory, 'e0'));
  await symlink(fileURLToPath(build), join(directory, 'e0/dist'));
  const server = await createToolServer({ toolsDirectory: directory, tool: 'e0' });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    async close() {
      await new Promise(resolve => server.close(resolve));
      await rm(directory, { recursive: true, force: true });
    }
  };
}
if (import.meta.main) {
  const server = await serveExperiment();
  console.log(server.url);
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, async () => { await server.close(); });
}
