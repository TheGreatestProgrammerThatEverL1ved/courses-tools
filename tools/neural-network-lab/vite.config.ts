import { execFileSync } from 'node:child_process';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { themeStorageKey } from './src/ui/theme.ts';
import { cp, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';

const mathlivePackage = dirname(createRequire(import.meta.url).resolve('mathlive'));

export default defineConfig({
  plugins: [react(), {
    name: 'local-mathlive-fonts',
    configureServer(server) {
      server.middlewares.use('/fonts', async (request, response, next) => {
        const name = request.url?.slice(1).split('?')[0] ?? '';
        if (!/^[A-Za-z0-9_-]+\.woff2$/.test(name)) { next(); return; }
        try {
          const bytes = await readFile(join(mathlivePackage, 'fonts', name));
          response.setHeader('Content-Type', 'font/woff2');
          response.end(bytes);
        } catch (error) { next(error); }
      });
    },
    async writeBundle(options) {
      if (options.dir) await cp(join(mathlivePackage, 'fonts'), join(options.dir, 'fonts'), { recursive: true });
    },
  }, {
    name: 'initial-theme',
    // Один і той самий blocking script для продукту, dev і test fixture.
    // До CSS/React: збережений dark не чекає завантаження module bundle.
    transformIndexHtml() {
      let build='unknown';
      try { const head=execFileSync('git',['rev-parse','HEAD'],{cwd:import.meta.dirname,encoding:'utf8'}).trim();
        const dirty=execFileSync('git',['status','--porcelain'],{cwd:import.meta.dirname,encoding:'utf8'}).trim();build=head+(dirty?'-dirty':'');
      } catch { if(/^[a-f0-9]{40}$/.test(process.env.SOURCE_VERSION??''))build=process.env.SOURCE_VERSION!; }
      return [{tag:'meta',attrs:{name:'nnlab-build',content:build},injectTo:'head'}, { tag: 'script', injectTo: 'head-prepend', children: `
        try {
          const theme = localStorage.getItem(${JSON.stringify(themeStorageKey)});
          if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
        } catch {}
      ` }];
    },
  }],
  base: '/',
  build: { outDir: 'dist' },
  worker: { format: 'es' },
});
