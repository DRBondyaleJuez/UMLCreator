// Vite serves the studio during development (`pnpm dev`) and bundles it for production.
// The alias loads @diagram/* packages from their TypeScript source, so edits to core
// show up in the studio instantly without rebuilding the package.
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const packagesDir = fileURLToPath(new URL('../../packages/', import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: [{ find: /^@diagram\/([a-z-]+)$/, replacement: `${packagesDir}$1/src/index.ts` }],
  },
  // ELK, the layout engine, is about 1.5 MB on its own; don't warn about the bundle size.
  build: { chunkSizeWarningLimit: 2500 },
});
