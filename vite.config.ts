import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      // Точка входа ядра — один файл-баррель. Внутренние импорты — относительные.
      '@vaultnote/core': fileURLToPath(new URL('./packages/core/src/index.ts', import.meta.url)),
      '@vaultnote/ui': fileURLToPath(new URL('./packages/ui/src', import.meta.url)),
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
  },
  server: {
    port: 5173,
    host: true,
    watch: {
      // Rust/Gradle артефакты не должны попадать в watcher: на Windows это EBUSY.
      ignored: [
        '**/apps/desktop/src-tauri/target/**',
        '**/apps/mobile/android/**',
        '**/dist/**',
      ],
    },
  },
});
