// Vitest runs every *.test.ts file in the repo from this one config.
// The alias makes `import ... from '@diagram/core'` load the package's TypeScript source,
// so tests never need a build step first.
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const packagesDir = fileURLToPath(new URL('./packages/', import.meta.url));

export default defineConfig({
  resolve: {
    alias: [{ find: /^@diagram\/([a-z-]+)$/, replacement: `${packagesDir}$1/src/index.ts` }],
  },
  test: {
    include: [
      'packages/*/src/**/*.test.ts',
      'packages/*/browser/**/*.test.ts',
      'apps/*/src/**/*.test.{ts,tsx}',
    ],
    environment: 'node',
    // `pnpm bench` runs *.bench.ts files (speed measurements, not pass/fail tests).
    benchmark: { include: ['packages/*/src/**/*.bench.ts'] },
  },
});
