// Same native binding/Oxc version as the build; each captured chunk runs once.
// Standalone API has its own allocator/parser setup, not the Rolldown chunk pool.
import { readdir, readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createRequire } from 'node:module';
import { minify } from 'rolldown/utils';
import { sha256 } from './minifier-capture.mjs';

const require = createRequire(import.meta.url);
const root = resolve(process.argv[2] ?? '');
const mode = process.argv[3] ?? 'serial';
if (!process.argv[2] || !['serial', 'parallel'].includes(mode))
  throw new Error('Usage: node replay-minifier-capture.mjs <capture-directory> [serial|parallel]');
const inputs = [];
for (const dir of await readdir(root, { withFileTypes: true })) {
  if (!dir.isDirectory()) continue;
  const directory = join(root, dir.name);
  for (const file of await readdir(directory)) {
    if (!/^\d+\.json$/.test(file)) continue;
    const metadata = JSON.parse(await readFile(join(directory, file), 'utf8'));
    if (metadata.versions.rolldown !== require('rolldown/package.json').version
      || metadata.versions.oxc !== require('rolldown/package.json').dependencies['@oxc-project/types'])
      throw new Error('Replay requires the captured Rolldown/Oxc versions');
    const code = await readFile(join(directory, metadata.codeFile), 'utf8');
    if (sha256(code) !== metadata.sha256 || Buffer.byteLength(code) !== metadata.bytes)
      throw new Error(`Capture integrity failure: ${directory}/${file}`);
    inputs.push({ metadata, code });
  }
}
if (!inputs.length) throw new Error('No captured chunks');
async function replay({ metadata: m, code }) {
  const options = structuredClone(m.replayOptions);
  // EngineTargets::to_string emits the ESNext version sentinel as es9999;
  // the public target parser accepts its spelling esnext, not es9999.
  if (typeof options.compress?.target === 'string') options.compress.target = options.compress.target
    .split(',').map(target => target === 'es9999' ? 'esnext' : target).join(',');
  console.log(JSON.stringify({ event: 'before', atUTC: new Date().toISOString(), mode,
    identity: m.identity, filename: m.filename, sha256: m.sha256,
    capturedOptions: m.replayOptions, standaloneOptions: options }));
  const start = performance.now();
  const result = await minify(m.filename, code, options);
  if (result.errors.length) throw new Error(JSON.stringify(result.errors));
  console.log(JSON.stringify({ event: 'after', atUTC: new Date().toISOString(), identity: m.identity,
    filename: m.filename, elapsedMs: performance.now() - start,
    outputSHA256: sha256(result.code), outputBytes: Buffer.byteLength(result.code), errors: result.errors }));
}
if (mode === 'parallel') await Promise.all(inputs.map(replay));
else for (const input of inputs) await replay(input);
console.log(JSON.stringify({ event: 'complete', mode, chunks: inputs.length }));
