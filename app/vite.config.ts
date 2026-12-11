import { resolve } from 'node:path';
import { defineConfig } from 'vite';

// Two pages: the landing page at `/`, the tool at `/explore/`
// (CONTEXT decision 22 — the tool is an instrument, not a landing page).
export default defineConfig({
  base: './',
  build: {
    chunkSizeWarningLimit: 6000,
    rollupOptions: {
      input: {
        landing: resolve(__dirname, 'index.html'),
        explore: resolve(__dirname, 'explore/index.html'),
      },
    },
  },
});
