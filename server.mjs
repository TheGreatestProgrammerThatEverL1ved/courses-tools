import { createServer } from 'node:http';
import { readFile, readdir, realpath, stat } from 'node:fs/promises';
import { extname, isAbsolute, join, relative, resolve, sep } from 'node:path';

const defaultTool = 'neural-network-lab';
const validToolName = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm'
};

function isInside(directory, filename) {
  const path = relative(directory, filename);
  return path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}

export async function createToolServer({
  tool = process.env.COURSE_TOOL || defaultTool,
  toolsDirectory = join(import.meta.dirname, 'tools')
} = {}) {
  const available = (await readdir(toolsDirectory, { withFileTypes: true }))
    .filter(entry => entry.isDirectory() && validToolName.test(entry.name))
    .map(entry => entry.name).sort();

  if (!validToolName.test(tool) || !available.includes(tool)) {
    throw new Error(`Unknown COURSE_TOOL "${tool}". Available tools: ${available.join(', ')}`);
  }

  let directory;
  try {
    directory = await realpath(join(toolsDirectory, tool, 'dist'));
    if (!(await stat(join(directory, 'index.html'))).isFile()) throw new Error('Missing index.html');
  } catch {
    throw new Error(`Tool "${tool}" is not built. Run "npm run build" first.`);
  }

  return createServer(async (request, response) => {
    const reply = (status, body) => {
      response.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end(request.method === 'HEAD' ? undefined : body);
    };

    if (!['GET', 'HEAD'].includes(request.method)) {
      response.setHeader('Allow', 'GET, HEAD');
      return reply(405, 'Method not allowed');
    }

    let pathname;
    try {
      pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    } catch {
      return reply(400, 'Invalid URL');
    }

    if (pathname.includes('\0') || pathname.includes('\\') ||
        pathname.split('/').some(part => part.startsWith('.'))) {
      return reply(404, 'Not found');
    }
    if (pathname.endsWith('/')) pathname += 'index.html';

    try {
      const filename = await realpath(resolve(directory, `.${pathname}`));
      if (!isInside(directory, filename) || !(await stat(filename)).isFile()) {
        return reply(404, 'Not found');
      }
      const body = await readFile(filename);
      response.writeHead(200, {
        'Content-Type': contentTypes[extname(filename)] || 'application/octet-stream',
        'Content-Length': body.length,
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff'
      });
      response.end(request.method === 'HEAD' ? undefined : body);
    } catch (error) {
      if (['ENOENT', 'ENOTDIR', 'EACCES'].includes(error.code)) return reply(404, 'Not found');
      console.error(error);
      reply(500, 'Internal server error');
    }
  });
}

if (import.meta.main) {
  try {
    const port = Number(process.env.PORT ?? 3000);
    if (!Number.isInteger(port) || port < 0 || port > 65535) {
      throw new Error('PORT must be an integer between 0 and 65535.');
    }
    const server = await createToolServer();
    server.on('error', error => {
      console.error(error.message);
      process.exitCode = 1;
    });
    server.listen(port, '0.0.0.0', () => {
      console.log(`Serving ${process.env.COURSE_TOOL || defaultTool} on port ${server.address().port}: http://127.0.0.1:${server.address().port}`);
    });
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close());
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
