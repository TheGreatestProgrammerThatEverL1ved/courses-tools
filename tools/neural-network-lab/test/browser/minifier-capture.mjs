import { openSync, writeFileSync, fsyncSync, closeSync, mkdirSync, renameSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { isAbsolute, resolve, join, sep } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let buildSequence = 0;
export const sha256 = data => createHash('sha256').update(data).digest('hex');
const json = value => JSON.stringify(value, null, 2);
function durable(path, data) {
  const pending = `${path}.pending`;
  const fd = openSync(pending, 'wx');
  try { writeFileSync(fd, data); fsyncSync(fd); } finally { closeSync(fd); }
  renameSync(pending, path);
  const directory = openSync(resolve(path, '..'), 'r');
  try { fsyncSync(directory); } finally { closeSync(directory); }
}
function version(name) { return require(`${name}/package.json`).version; }
function hookOrder(plugins) {
  return plugins.filter(p => p?.renderChunk).map((p, index) => ({ name: p.name, index,
    order: p.renderChunk.order ?? 'normal' }))
    .sort((a, b) => ({ pre: -1, normal: 0, post: 1 }[a.order] - { pre: -1, normal: 0, post: 1 }[b.order]));
}

/** Opt-in ONLY for the g fixture. All writes finish before renderChunk returns.
 * A final post hook sees the string fed to native minify in Rolldown 1.2.9;
 * source verification and the recorded hook chain are part of the evidence.
 * The plugin returns null and never changes code, maps or build options. */
export function withMinifierCapture(options) {
  const destination = process.env.NNLAB_MINIFY_CAPTURE;
  if (!destination) return options;
  const repo = resolve(import.meta.dirname, '../../../..');
  if (!isAbsolute(destination) || resolve(destination).startsWith(repo + sep) || resolve(destination) === repo)
    throw new Error('NNLAB_MINIFY_CAPTURE must be an absolute directory outside the repository');
  const versions = { node: process.version, vite: version('vite'), rolldown: version('rolldown'),
    oxc: require('rolldown/package.json').dependencies['@oxc-project/types'],
    binding: version('@rolldown/binding-linux-x64-gnu') };
  if (versions.vite !== '8.3.0' || versions.rolldown !== '1.2.9' || versions.oxc !== '=0.150.0')
    throw new Error('Recheck native pipeline and replay options for this toolchain version');
  function observer(role) {
    const identity = `${process.pid}-${++buildSequence}-${role}`;
    const name = `nnlab-minifier-capture:${identity}`;
    const directory = join(destination, identity);
    mkdirSync(directory, { recursive: true });
    let resolved, chain, serial = 0;
    // Native normalized .minify omits treeshake; resolve the g fixture's
    // unchanged default from v1.2.9 NormalizedTreeshakeOptions explicitly.
    const treeshake = { annotations: true, manualPureFunctions: [], propertyReadSideEffects: 'always',
      propertyWriteSideEffects: true, unknownGlobalSideEffects: true, invalidImportSideEffects: false };
    return { name, enforce: 'post',
      options(input) {
        if (input.treeshake !== undefined) throw new Error('Recheck replay treeshake resolution for non-default input');
        return null;
      },
      configResolved(config) { resolved = { root: config.root, minify: config.build.minify,
        target: config.build.target, sourcemap: config.build.sourcemap }; },
      renderStart(output, input) {
        const plugins = [...input.plugins, ...output.plugins];
        chain = hookOrder(plugins);
        if (chain.at(-1)?.name !== name) throw new Error(`Capture is not the last renderChunk hook: ${json(chain)}`);
        durable(join(directory, 'build.json'), json({ identity, role, pid: process.pid, versions,
          executable: process.execPath, resolved, renderChunkChain: chain,
          augmentChunkHashPlugins: plugins.filter(p => p.augmentChunkHash).map(p => p.name),
          startedUTC: new Date().toISOString() }));
      },
      renderChunk: { order: 'post', handler(code, chunk, output) {
        if (!chain) throw new Error('Missing verified renderChunk chain');
        const stem = String(++serial).padStart(3, '0');
        const hash = sha256(code);
        // Read normalized native options (includes resolved compress/mangle).
        const minify = output.minify;
        const comments = output.comments;
        const replayOptions = { ...minify, compress: { ...minify.compress, treeshake },
          module: output.format === 'es', sourcemap: !!output.sourcemap,
          codegen: { removeWhitespace: true, asciiOnly: false, legalComments: comments.legal ? 'inline' : 'none' } };
        durable(join(directory, `${stem}.js`), code);
        durable(join(directory, `${stem}.json`), json({ identity, role, pid: process.pid,
          filename: chunk.fileName, facadeModuleId: chunk.facadeModuleId,
          codeFile: `${stem}.js`, sha256: hash, bytes: Buffer.byteLength(code),
          capturedUTC: new Date().toISOString(), versions, resolved,
          output: { format: output.format, minify, comments, sourcemap: output.sourcemap },
          nativeParser: { language: 'js', jsx: true, module: output.format === 'es', preserveParens: false },
          replayOptions }));
        return null;
      } },
      closeBundle() { durable(join(directory, 'closed.json'), json({ atUTC: new Date().toISOString(), chunks: serial })); },
    };
  }
  const workerPlugins = options.worker?.plugins;
  return { ...options, plugins: [...options.plugins, observer('main')],
    worker: { ...options.worker, plugins: (...args) => [
      workerPlugins?.(...args) ?? [], observer('worker'),
    ] } };
}
