// Vite builds the hosted viewer: one page per route, plus diagram-view.js, the script that pages
// elsewhere load to use <diagram-view>. @diagram/* load from source, as in the studio.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const packagesDir = fileURLToPath(new URL('../../packages/', import.meta.url));
const examplesDir = fileURLToPath(new URL('../../examples/', import.meta.url));
const page = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/** Serves the repo's examples/ at /examples/ in development and copies them into the build. */
function examples(): Plugin {
  const files = () => readdirSync(examplesDir).filter((name) => name.endsWith('.diagram.yaml'));
  return {
    name: 'diagram-examples',
    configureServer(server) {
      // public/docs/ is generated HTML; serve its index for /docs/, as GitHub Pages does.
      server.middlewares.use((req, _res, next) => {
        if (req.url === '/docs' || req.url === '/docs/') req.url = '/docs/index.html';
        next();
      });
      server.middlewares.use('/examples', (req, res, next) => {
        const name = decodeURIComponent((req.url ?? '').split('?')[0]!.replace(/^\//, ''));
        const file = join(examplesDir, name);
        if (!/^[\w.-]+\.diagram\.yaml$/.test(name) || !existsSync(file)) return next();
        res.setHeader('Content-Type', 'text/yaml; charset=utf-8');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.end(readFileSync(file));
      });
    },
    generateBundle() {
      for (const name of files()) {
        this.emitFile({
          type: 'asset',
          fileName: `examples/${name}`,
          source: readFileSync(join(examplesDir, name), 'utf8'),
        });
      }
    },
  };
}

export default defineConfig({
  // Relative addresses, so the build works wherever it is hosted (GitHub Pages serves it from
  // /<repository>/, not from the root).
  base: './',
  plugins: [examples()],
  resolve: {
    alias: [
      { find: /^@diagram\/embed\/browser$/, replacement: `${packagesDir}embed/browser/index.ts` },
      { find: /^@diagram\/([a-z-]+)$/, replacement: `${packagesDir}$1/src/index.ts` },
    ],
  },
  build: {
    // ELK, the layout engine, is about 1.5 MB on its own.
    chunkSizeWarningLimit: 2500,
    rollupOptions: {
      input: {
        index: page('./index.html'),
        view: page('./view/index.html'),
        embed: page('./embed/index.html'),
        demo: page('./demo/index.html'),
        'diagram-view': page('./src/diagram-view.ts'),
      },
      output: {
        // A stable name, so other sites can load https://<site>/diagram-view.js.
        entryFileNames: (chunk) =>
          chunk.name === 'diagram-view' ? 'diagram-view.js' : 'assets/[name]-[hash].js',
      },
    },
  },
});
