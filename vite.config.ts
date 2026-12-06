import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

export default defineConfig({
  root: 'web',
  publicDir: 'public',
  plugins: [svelte()],
  build: {
    outDir: '../dist', emptyOutDir: true, target: 'es2022', chunkSizeWarningLimit: 4000,
    // '/' = static landing (SEO), '/app' = the Svelte app (server maps /app -> app.html), 404.html for unknown paths
    rollupOptions: { input: { index: resolve(import.meta.dirname, 'web/index.html'), app: resolve(import.meta.dirname, 'web/app.html'), notfound: resolve(import.meta.dirname, 'web/404.html') } },
  },
  worker: { format: 'es' },
  server: {
    port: 5792,
    host: '127.0.0.1',
    proxy: { '/api': 'http://127.0.0.1:8080', '/mcp': 'http://127.0.0.1:8080', '/llms.txt': 'http://127.0.0.1:8080' },
  },
});
