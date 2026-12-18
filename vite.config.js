import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: '/afisha-akinator/',
  plugins: [react()],
  build: {
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        large: resolve(import.meta.dirname, '1/index.html'),
        mixed: resolve(import.meta.dirname, '2/index.html'),
        tile: resolve(import.meta.dirname, '3/index.html'),
      },
    },
  },
});
