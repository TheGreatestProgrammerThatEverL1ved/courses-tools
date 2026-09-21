import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { themeStorageKey } from './src/ui/theme.ts';

export default defineConfig({
  plugins: [react(), {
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
