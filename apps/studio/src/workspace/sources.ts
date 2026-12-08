/**
 * The ways to open a workspace in the browser.
 *
 * The File System Access API lets a web page read and write a folder the user picks, after the
 * browser asks for permission. Chrome and Edge support it; Firefox and Safari don't, so those
 * browsers get the upload/download fallback.
 */
import { readDiagram, type DiagramDocument } from '@diagram/core';
import { DIAGRAM_FILE, downloadText, memoryBackend, type WorkspaceBackend } from './backend.js';

interface DirectoryPickerWindow {
  showDirectoryPicker?: (options?: {
    mode?: 'read' | 'readwrite';
  }) => Promise<FileSystemDirectoryHandle>;
}

export function canOpenFolder(): boolean {
  return typeof (window as DirectoryPickerWindow).showDirectoryPicker === 'function';
}

const SKIPPED_DIRECTORIES = new Set(['node_modules', 'dist', 'coverage']);

async function collect(
  dir: FileSystemDirectoryHandle,
  prefix: string,
  out: Map<string, FileSystemFileHandle>,
): Promise<void> {
  for await (const entry of dir.values()) {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.kind === 'directory') {
      if (!entry.name.startsWith('.') && !SKIPPED_DIRECTORIES.has(entry.name)) {
        await collect(entry as FileSystemDirectoryHandle, path, out);
      }
    } else if (DIAGRAM_FILE.test(entry.name)) {
      out.set(path, entry as FileSystemFileHandle);
    }
  }
}

/** Asks the user for a folder and returns it as a workspace that saves in place. */
export async function openFolder(): Promise<WorkspaceBackend> {
  const picker = (window as DirectoryPickerWindow).showDirectoryPicker;
  if (!picker) throw new Error('This browser cannot open folders. Use "Open files" instead.');
  const root = await picker({ mode: 'readwrite' });
  const handles = new Map<string, FileSystemFileHandle>();
  const rescan = async () => {
    handles.clear();
    await collect(root, '', handles);
  };
  await rescan();
  return {
    name: root.name,
    canWriteInPlace: true,
    async list() {
      await rescan();
      return [...handles.keys()].sort();
    },
    async read(path) {
      const handle = handles.get(path);
      if (!handle) throw new Error(`'${path}' is no longer in ${root.name}.`);
      return (await handle.getFile()).text();
    },
    async write(path, text) {
      let handle = handles.get(path);
      if (!handle) {
        // A new file: create it, with any folders in its path.
        const parts = path.split('/');
        let dir = root;
        for (const part of parts.slice(0, -1))
          dir = await dir.getDirectoryHandle(part, { create: true });
        handle = await dir.getFileHandle(parts.at(-1)!, { create: true });
        handles.set(path, handle);
      }
      const writable = await handle.createWritable();
      await writable.write(text);
      await writable.close();
    },
  };
}

/** Uploaded files; saving downloads the file, because the browser can't write it back. */
export async function openUploadedFiles(files: FileList | File[]): Promise<WorkspaceBackend> {
  const entries: Record<string, string> = {};
  for (const file of Array.from(files)) entries[file.name] = await file.text();
  return memoryBackend('Uploaded files', entries, {
    canWriteInPlace: false,
    onWrite: downloadText,
  });
}

// The repo's examples, bundled into the app at build time as plain text.
const exampleFiles = import.meta.glob('../../../../examples/*.diagram.yaml', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

/** The examples shipped with the studio; edits stay in memory until downloaded. */
/** The bundled examples, read, to start new diagrams from (see newDiagram.ts). */
export function exampleTemplates(): { file: string; doc: DiagramDocument }[] {
  return Object.entries(exampleFiles).flatMap(([path, text]) => {
    const result = readDiagram(text);
    return result.ok ? [{ file: path.split('/').pop()!, doc: result.doc }] : [];
  });
}

export function openExamples(): WorkspaceBackend {
  const entries = Object.fromEntries(
    Object.entries(exampleFiles).map(([path, text]) => [path.split('/').pop()!, text]),
  );
  return memoryBackend('Examples', entries, { canWriteInPlace: false, onWrite: downloadText });
}
