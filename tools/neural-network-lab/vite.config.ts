import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { themeStorageKey } from './src/ui/theme.ts';
import { cp } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';

const mathlivePackage = dirname(createRequire(import.meta.url).resolve('mathlive'));

export default defineConfig({
  plugins: [react(), {
    name: 'local-mathlive-fonts',
    async writeBundle(options) {
      if (options.dir) await cp(join(mathlivePackage, 'fonts'), join(options.dir, 'fonts'), { recursive: true });
    },
  }, {
    name: 'initial-theme',
    // Один і той самий blocking script для продукту, dev і test fixture.
    // До CSS/React: збережений dark не чекає завантаження module bundle.
    transformIndexHtml() {
      return [{ tag: 'script', injectTo: 'head-prepend', children: `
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
