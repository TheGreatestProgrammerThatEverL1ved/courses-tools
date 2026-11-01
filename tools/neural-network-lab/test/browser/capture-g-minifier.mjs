// Build-only counterpart of curve-fit-session.check.mjs, for capture validation.
import { build } from 'vite';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import config from '../../vite.config.ts';
import { fitDiagnosticsPlugin } from './fit-diagnostics.mjs';
import { withMinifierCapture } from './minifier-capture.mjs';

if (!process.env.NNLAB_MINIFY_CAPTURE) throw new Error('NNLAB_MINIFY_CAPTURE is required');
const temporary = await mkdtemp(join(tmpdir(), 'nnlab-minifier-capture-'));
try {
  await build(withMinifierCapture({ ...config, plugins: [...config.plugins, fitDiagnosticsPlugin({ readiness: true })],
    configFile: false, root: resolve(import.meta.dirname, 'curve-fit-session-fixture'), logLevel: 'warn',
    build: { ...config.build, outDir: join(temporary, 'fixture/dist'), emptyOutDir: true } }));
} finally { await rm(temporary, { recursive: true, force: true }); }
