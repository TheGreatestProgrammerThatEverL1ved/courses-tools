import { defineConfig } from 'vite';
import { cp, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
export default defineConfig({
  root,
  base: '/',
  resolve: { alias: { 'e0-jsxgraph.css': fileURLToPath(new URL('../../../../node_modules/jsxgraph/distrib/jsxgraph.css', import.meta.url)) } },
  build: { outDir: 'dist', emptyOutDir: true, sourcemap: true,
    rolldownOptions: { input: { main: `${root}index.html`, portability: `${root}portability.html` } } },
  worker: { format: 'es' },
  plugins: [{
    name: 'e0-local-mathlive-fonts',
    async closeBundle() {
      await mkdir(`${root}dist/fonts`, { recursive: true });
      await cp(fileURLToPath(new URL('../../../../node_modules/mathlive/fonts/', import.meta.url)), `${root}dist/fonts`, { recursive: true });
    }
  }]
});
