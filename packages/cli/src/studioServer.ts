/**
 * `dstudio studio <folder>`: a small local web server that
 * - serves the built studio app (apps/studio/dist),
 * - lets it list, read and save the folder's *.diagram.yaml files (/api/...),
 * - watches those files and pushes every change to the open studio over a WebSocket, so edits made
 *   by the CLI, an MCP client or a text editor appear on the canvas within a second.
 *
 * With `collab: true` (`dstudio studio --collab`) it also hosts real-time collaboration: studios
 * that open the same file join a shared room at /collab/<path> and see each other's edits and
 * pointers. See docs/adr/0008-real-time-collaboration.md.
 *
 * A WebSocket is a connection the browser keeps open so the server can send messages at any time,
 * instead of the page asking again and again.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CollabRooms } from '@diagram/collab';
import { readDiagram, writeDiagram } from '@diagram/core';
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
  /** Host real-time collaboration (a WebSocket per open file at /collab/<path>). Off by default. */
  collab?: boolean;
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

/** Writes to a temporary file and renames it, so a reader never sees half a file. */
async function writeAtomic(path: string, text: string) {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  await writeFile(temporary, text);
  await rename(temporary, path);
}

/** The canonical text of a diagram file's content, or null when it can't be read as a diagram. */
function canonicalText(text: string): string | null {
  const result = readDiagram(text);
  return result.ok && result.doc
    ? writeDiagram(result.doc, { leadingComment: result.leadingComment })
    : null;
}

/** Starts the server; resolves once it is listening. */
export async function startStudioServer(options: StudioServerOptions): Promise<StudioServer> {
  const root = resolve(options.root);
  const staticDir = options.staticDir === undefined ? STUDIO_DIST : options.staticDir;

  // Collaboration. `recent` remembers what the server itself last wrote to each file (as canonical
  // text), so the file watcher can tell its own saves from edits made by someone else.
  const recent = new Map<string, string[]>();
  const remember = (path: string, text: string | null) => {
    if (text === null) return;
    recent.set(path, [text, ...(recent.get(path) ?? [])].slice(0, 8));
  };
  const rooms = options.collab
    ? new CollabRooms({
        async load(room) {
          const path = inside(root, room);
          if (!path) return null;
          const result = readDiagram(await readFile(path, 'utf8'));
          return result.ok && result.doc
            ? { doc: result.doc, leadingComment: result.leadingComment }
            : null;
        },
        onOpen: (room, text) => remember(room, text),
      })
    : null;

  /** Writes a room's current content to its file, unless that content was already written. */
  const saveRoom = async (room: string, path: string): Promise<boolean> => {
    const text = rooms?.text(room) ?? null;
    if (text === null) throw new Error(`Nobody has ${room} open, or its content is not valid.`);
    if (recent.get(room)?.[0] === text) return false;
    remember(room, text);
    await writeAtomic(path, text);
    return true;
  };

  const handle = async (request: IncomingMessage, response: ServerResponse) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    try {
      if (url.pathname === '/api/workspace') {
        return send(
          response,
          200,
          JSON.stringify({
            name: basename(root),
            root,
            files: await listDiagrams(root),
            collab: Boolean(rooms),
          }),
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
          const room = url.searchParams.get('path') ?? '';
          const text = await body(request);
          // A studio in a collaborative room saves the room's content, not its own copy of the
          // text: all copies are the same, and several people saving at once write the file once.
          // A room with no diagram yet (a new file, saved before its studio joined) takes the text.
          if (rooms?.text(room) != null && request.headers['x-collab-save']) {
            await saveRoom(room, path);
            return send(response, 204, '');
          }
          await writeAtomic(path, text);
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
  // Two kinds of WebSocket share this server, told apart by their path: /api/watch pushes file
  // changes to every studio, /collab/<file> joins a shared room.
  const sockets = new WebSocketServer({ noServer: true });
  const collabSockets = new WebSocketServer({ noServer: true });
  server.on('upgrade', (request, socket, head) => {
    const { pathname } = new URL(request.url ?? '/', 'http://localhost');
    if (pathname === '/api/watch') {
      sockets.handleUpgrade(request, socket, head, (ws) => sockets.emit('connection', ws, request));
    } else if (rooms && pathname.startsWith('/collab/')) {
      const room = decodeURIComponent(pathname.slice('/collab/'.length));
      if (!inside(root, room)) {
        socket.destroy();
        return;
      }
      collabSockets.handleUpgrade(request, socket, head, (ws) => {
        const joined = rooms.connect(room, {
          send: (data) => ws.readyState === ws.OPEN && ws.send(data),
          close: () => ws.close(),
        });
        ws.on('message', (data) => joined.message(new Uint8Array(data as Buffer)));
        ws.on('close', () => joined.close());
        ws.on('error', () => joined.close());
      });
    } else {
      socket.destroy();
    }
  });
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
    if (text === null) return;
    const relativePath = toRelative(path);
    if (rooms?.has(relativePath)) {
      // Collaborating: the shared room is the live copy. Our own saves are ignored; a change by
      // someone else (an agent, a text editor) is merged into the room, and the studios get it
      // through the room, not as a "changed" event that would ask them to reload.
      const canonical = canonicalText(text);
      if (canonical !== null && !recent.get(relativePath)?.includes(canonical)) {
        remember(relativePath, canonical);
        rooms.applyDisk(relativePath, text);
      }
      return;
    }
    broadcast({ type: 'changed', path: relativePath, text });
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
      collabSockets.clients.forEach((client: WebSocket) => client.terminate());
      rooms?.close();
      await new Promise<void>((done) => sockets.close(() => done()));
      await new Promise<void>((done) => collabSockets.close(() => done()));
      await new Promise<void>((done) => server.close(() => done()));
    },
  };
}
