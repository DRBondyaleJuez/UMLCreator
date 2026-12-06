/** The local server's store: a folder on disk (Node only). */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { schemaReference } from '@diagram/cli';
import {
  alreadyExists,
  changedMeanwhile,
  type DiagramStore,
  type StoredFile,
  type WriteOptions,
} from './store.js';
import { Workspace } from './workspace.js';

/** A short fingerprint of a file's text (FNV-1a), used as its version. */
function fingerprint(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${text.length}-${(hash >>> 0).toString(16)}`;
}

export class FolderStore implements DiagramStore {
  readonly workspace: Workspace;

  constructor(root: string) {
    this.workspace = new Workspace(root);
  }

  get label(): string {
    return this.workspace.root;
  }

  list(): Promise<string[]> {
    return this.workspace.listDiagrams();
  }

  async read(path: string): Promise<StoredFile | null> {
    const text = await readFile(this.workspace.resolve(path), 'utf8').catch(() => null);
    return text === null ? null : { text, version: fingerprint(text) };
  }

  async write(path: string, text: string, { version }: WriteOptions): Promise<void> {
    const file = this.workspace.resolve(path);
    if (version !== undefined) {
      const current = await this.read(path);
      if (version === null && current) throw alreadyExists(path);
      if (version && current?.version !== version) throw changedMeanwhile(path);
    }
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, text);
  }

  schemaReference(path: string): string {
    return schemaReference(this.workspace.resolve(path));
  }
}
