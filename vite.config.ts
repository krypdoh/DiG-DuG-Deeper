import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: { port: 5199, strictPort: false },
  // The repo lives in Dropbox, which locks node_modules/.vite during the
  // pre-bundle rename (EBUSY). three ships ESM, so pre-bundling isn't needed.
  optimizeDeps: { noDiscovery: true, include: [] },
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
});
