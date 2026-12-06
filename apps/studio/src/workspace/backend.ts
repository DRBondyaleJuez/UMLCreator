/**
 * Where diagram files come from and go to. The studio talks to one of these, never to the file
 * system directly, so the same app works with a local folder (File System Access API), with
 * uploaded files (browsers without that API), with the bundled examples, and, from task 4.4, with
 * the `dstudio studio` server.
 */
export interface WorkspaceBackend {
  /** Shown in the toolbar, e.g. the folder name. */
  name: string;
  /** False when saving means downloading a copy instead of writing in place. */
  canWriteInPlace: boolean;
  /** Paths of the *.diagram.yaml files, relative to the workspace, sorted. */
  list(): Promise<string[]>;
  read(path: string): Promise<string>;
  write(path: string, text: string): Promise<void>;
  /**
   * Calls `listener` when files change outside the studio (an agent, the CLI, a text editor).
   * Returns a function that stops watching. Only the `dstudio studio` server can do this.
   */
  watch?(listener: (event: WorkspaceEvent) => void): () => void;
  /**
   * Set when the server was started with `dstudio studio --collab`: the WebSocket address the
   * shared rooms are under (one room per file). Without it the studio never opens a WebSocket
   * for collaboration.
   */
  collab?: { url: string };
}

/** A change on disk, as pushed by the `dstudio studio` server. */
export type WorkspaceEvent =
  | { type: 'changed'; path: string; text: string }
  | { type: 'added'; path: string }
  | { type: 'removed'; path: string };

export const DIAGRAM_FILE = /\.diagram\.ya?ml$/i;

/** A workspace held in memory: uploaded files, bundled examples and tests. */
export function memoryBackend(
  name: string,
  files: Record<string, string>,
  {
    onWrite,
    canWriteInPlace = true,
  }: { onWrite?: (path: string, text: string) => void; canWriteInPlace?: boolean } = {},
): WorkspaceBackend {
  const store = new Map(Object.entries(files));
  return {
    name,
    canWriteInPlace,
    async list() {
      return [...store.keys()].filter((p) => DIAGRAM_FILE.test(p)).sort();
    },
    async read(path) {
      const text = store.get(path);
      if (text === undefined) throw new Error(`No file '${path}' in ${name}.`);
      return text;
    },
    async write(path, text) {
      store.set(path, text);
      onWrite?.(path, text);
    },
  };
}

/** Offers `text` as a file download named after the last part of `path`. */
export function downloadText(path: string, text: string, type = 'text/yaml'): void {
  const blob = new Blob([text], { type: `${type};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = path.split('/').pop() ?? 'diagram.diagram.yaml';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
