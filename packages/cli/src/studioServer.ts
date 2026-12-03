/**
 * `dstudio studio <folder>`: a small local web server that
 * - serves the built studio app (apps/studio/dist),
 * - lets it list, read and save the folder's *.diagram.yaml files (/api/...),
 * - watches those files and pushes every change to the open studio over a WebSocket, so edits made
 *   by the CLI, an MCP client or a text editor appear on the canvas within a second.
 *
 * A WebSocket is a connection the browser keeps open so the server can send messages at any time,
 * instead of the page asking again and again.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import chokidar from 'chokidar';
import { WebSocketServer, type WebSocket } from 'ws';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
export const STUDIO_DIST = join(repoRoot, 'apps', 'studio', 'dist');

const DIAGRAM_FILE = /\.diagram\.ya?ml$/i;
const IGNORED = /(^|[\\/])(node_modules|dist|coverage|\.git)([\\/]|$)/;

/** Messages pushed to the studio. */
export type WorkspaceEvent =
  | { type: 'changed'; path: string; text: string }
  | { type: 'added'; path: string }
  | { type: 'removed'; path: string };

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
};

export interface StudioServerOptions {
  root: string;
  port?: number;
  /** Folder with the built studio; defaults to apps/studio/dist. Tests pass none (API only). */
  staticDir?: string | null;
}

export interface StudioServer {
  url: string;
  port: number;
  close(): Promise<void>;
}

function inside(root: string, path: string): string | null {
  const absolute = resolve(root, path);
  const rel = relative(root, absolute);
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel) || !DIAGRAM_FILE.test(absolute))
    return null;
  return absolute;
}

async function listDiagrams(root: string): Promise<string[]> {
  const found: string[] = [];
  const walk = async (dir: string) => {
    for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!IGNORED.test(`${sep}${entry.name}${sep}`) && !entry.name.startsWith('.'))
          await walk(path);
      } else if (DIAGRAM_FILE.test(entry.name)) {
        found.push(relative(root, path).split(sep).join('/'));
      }
    }
  };
  await walk(root);
  return found.sort();
}

async function body(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

function send(
  response: ServerResponse,
  status: number,
  data: string | Buffer,
  type = 'text/plain; charset=utf-8',
) {
  response.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  response.end(data);
}

/** Starts the server; resolves once it is listening. */
export async function startStudioServer(options: StudioServerOptions): Promise<StudioServer> {
  const root = resolve(options.root);
  const staticDir = options.staticDir === undefined ? STUDIO_DIST : options.staticDir;

  const handle = async (request: IncomingMessage, response: ServerResponse) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    try {
      if (url.pathname === '/api/workspace') {
        return send(
          response,
          200,
          JSON.stringify({ name: basename(root), root, files: await listDiagrams(root) }),
          'application/json',
        );
      }
      if (url.pathname === '/api/file') {
        const path = inside(root, url.searchParams.get('path') ?? '');
        if (!path)
          return send(response, 400, 'Give ?path= a *.diagram.yaml path inside the workspace.');
        if (request.method === 'GET') {
          return send(response, 200, await readFile(path, 'utf8'), 'text/yaml; charset=utf-8');
        }
        if (request.method === 'PUT') {
          const text = await body(request);
          await mkdir(dirname(path), { recursive: true });
          // Write to a temporary file and rename it, so a reader never sees half a file.
          const temporary = `${path}.${process.pid}.tmp`;
          await writeFile(temporary, text);
          await rename(temporary, path);
          return send(response, 204, '');
        }
        return send(response, 405, 'Use GET or PUT.');
      }
      if (!staticDir) return send(response, 404, 'Not found');
      // The app: a file from dist/, or index.html for anything else.
      const requested = resolve(staticDir, `.${decodeURIComponent(url.pathname)}`);
      const safe = relative(staticDir, requested).startsWith('..') ? null : requested;
      const file = safe && extname(safe) ? safe : join(staticDir, 'index.html');
      const data = await readFile(file).catch(() => null);
      if (!data) {
        return send(
          response,
          extname(url.pathname) ? 404 : 500,
          extname(url.pathname) ? 'Not found' : 'The studio is not built. Run `pnpm build` first.',
        );
      }
      return send(response, 200, data, MIME[extname(file)] ?? 'application/octet-stream');
    } catch (error) {
      return send(response, 500, error instanceof Error ? error.message : String(error));
    }
  };

  const server: Server = createServer((request, response) => void handle(request, response));
  const sockets = new WebSocketServer({ server, path: '/api/watch' });
  const broadcast = (event: WorkspaceEvent) => {
    const message = JSON.stringify(event);
    sockets.clients.forEach((client: WebSocket) => {
      if (client.readyState === client.OPEN) client.send(message);
    });
  };

  const watcher = chokidar.watch(root, {
    ignored: (path: string) => IGNORED.test(path),
    ignoreInitial: true,
    // Wait until a file has stopped changing for a moment before reading it.
    awaitWriteFinish: { stabilityThreshold: 60, pollInterval: 20 },
  });
  const toRelative = (path: string) => relative(root, path).split(sep).join('/');
  watcher.on(
    'add',
    (path) => DIAGRAM_FILE.test(path) && broadcast({ type: 'added', path: toRelative(path) }),
  );
  watcher.on(
    'unlink',
    (path) => DIAGRAM_FILE.test(path) && broadcast({ type: 'removed', path: toRelative(path) }),
  );
  watcher.on('change', async (path) => {
    if (!DIAGRAM_FILE.test(path)) return;
    const text = await readFile(path, 'utf8').catch(() => null);
    if (text !== null) broadcast({ type: 'changed', path: toRelative(path), text });
  });
  await new Promise<void>((done) => watcher.on('ready', () => done()));

  await new Promise<void>((done, fail) => {
    server.once('error', fail);
    server.listen(options.port ?? 4321, '127.0.0.1', () => done());
  });
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : (options.port ?? 4321);
  return {
    port,
    url: `http://127.0.0.1:${port}`,
    async close() {
      await watcher.close();
      sockets.clients.forEach((client: WebSocket) => client.terminate());
      await new Promise<void>((done) => sockets.close(() => done()));
      await new Promise<void>((done) => server.close(() => done()));
    },
  };
}
