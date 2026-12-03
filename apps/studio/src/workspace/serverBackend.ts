/**
 * The workspace served by `dstudio studio <folder>`: files are read and saved through its /api,
 * and changes made on disk arrive over a WebSocket, so the canvas updates live.
 */
import type { WorkspaceBackend, WorkspaceEvent } from './backend.js';

interface WorkspaceInfo {
  name: string;
  root: string;
  files: string[];
}

/** Connects to the dstudio server that served this page, or returns null if there is none. */
export async function connectServer(base = ''): Promise<WorkspaceBackend | null> {
  let info: WorkspaceInfo;
  try {
    const response = await fetch(`${base}/api/workspace`);
    if (!response.ok || !response.headers.get('content-type')?.includes('json')) return null;
    info = (await response.json()) as WorkspaceInfo;
  } catch {
    return null;
  }
  const fileUrl = (path: string) => `${base}/api/file?path=${encodeURIComponent(path)}`;
  return {
    name: info.name,
    canWriteInPlace: true,
    async list() {
      const response = await fetch(`${base}/api/workspace`);
      return ((await response.json()) as WorkspaceInfo).files;
    },
    async read(path) {
      const response = await fetch(fileUrl(path));
      if (!response.ok) throw new Error(`Could not read ${path}: ${await response.text()}`);
      return response.text();
    },
    async write(path, text) {
      const response = await fetch(fileUrl(path), { method: 'PUT', body: text });
      if (!response.ok) throw new Error(`Could not save ${path}: ${await response.text()}`);
    },
    watch(listener) {
      let socket: WebSocket | null = null;
      let stopped = false;
      let retry: ReturnType<typeof setTimeout> | undefined;
      const open = () => {
        const url = new URL(`${base}/api/watch`, window.location.href);
        url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
        socket = new WebSocket(url);
        socket.onmessage = (message) =>
          listener(JSON.parse(String(message.data)) as WorkspaceEvent);
        // If the server restarts, keep trying to reconnect.
        socket.onclose = () => {
          if (!stopped) retry = setTimeout(open, 1000);
        };
      };
      open();
      return () => {
        stopped = true;
        clearTimeout(retry);
        socket?.close();
      };
    },
  };
}
