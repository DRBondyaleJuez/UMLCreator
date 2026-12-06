/**
 * Where the MCP server keeps diagram files. The local server uses a folder on disk
 * (folderStore.ts); the remote server a GitHub repository (githubStore.ts). Both hand out a
 * `version` with each file, and refuse a write whose version is stale, so two agents editing the
 * same diagram can't silently overwrite each other.
 *
 * This file and every module the remote server loads use web APIs only (no node:), so they run
 * on Cloudflare Workers; storeSafety.test.ts checks it.
 */
import { AgentError, isDiagramFileName } from '@diagram/core';

export interface StoredFile {
  text: string;
  /** Opaque; pass it back to `write` to refuse the write if the file changed meanwhile. */
  version: string;
}

export interface WriteOptions {
  /** The version read; null: the file must not exist yet; undefined: write whatever is there. */
  version?: string | null;
  /** Commit message, for stores that keep history. */
  message: string;
}

export interface DiagramStore {
  /** Where the files are, for messages (a folder, or owner/repo@branch). */
  readonly label: string;
  /** Every diagram file, as sorted store-relative paths with forward slashes. */
  list(): Promise<string[]>;
  /** The file, or null if there is none. */
  read(path: string): Promise<StoredFile | null>;
  write(path: string, text: string, options: WriteOptions): Promise<void>;
  /** The `$schema` line for a new file at `path`, if the store has one to offer. */
  schemaReference?(path: string): string | undefined;
}

export function notFound(path: string, where: string): AgentError {
  return new AgentError(
    `Cannot read '${path}' in ${where}.`,
    'Check the path with list_diagrams, or create the file first with create_diagram.',
    'not-found',
  );
}

export function alreadyExists(path: string): AgentError {
  return new AgentError(
    `'${path}' already exists.`,
    'Edit it with apply_ops, or pass overwrite: true to replace it.',
    'exists',
  );
}

export function changedMeanwhile(path: string): AgentError {
  return new AgentError(
    `'${path}' was changed by someone else while you were editing it.`,
    'Read it again (read_diagram) and redo the change.',
    'conflict',
  );
}

/**
 * A path from an agent, checked for a store without a real folder: relative, forward slashes,
 * no `..`, and naming a diagram file. Only diagram files can be read or written, so the server
 * can never be used to read other files of the repository.
 */
export function checkStorePath(path: string, folder = ''): string {
  const clean = path
    .trim()
    .replaceAll('\\', '/')
    .replace(/^(\.\/)+/, '');
  const parts = clean.split('/');
  if (
    !clean ||
    clean.startsWith('/') ||
    /^[a-z]:/i.test(clean) ||
    parts.some((p) => p === '..' || p === '.' || p === '')
  ) {
    throw new AgentError(
      `'${path}' is not a usable path.`,
      'Use a relative path with forward slashes, e.g. docs/diagrams/orders.diagram.yaml.',
    );
  }
  if (!isDiagramFileName(clean)) {
    throw new AgentError(
      `'${path}' is not a diagram file.`,
      'Only *.diagram.yaml files can be read or written here.',
    );
  }
  if (folder && !clean.startsWith(folder.replace(/\/?$/, '/'))) {
    throw new AgentError(
      `'${path}' is outside ${folder}.`,
      `This server only keeps diagrams under ${folder}/.`,
    );
  }
  return clean;
}

/** A store in memory, for tests and demos. */
export class MemoryStore implements DiagramStore {
  readonly label = 'memory';
  private readonly files = new Map<string, StoredFile>();
  private counter = 0;

  constructor(files: Record<string, string> = {}) {
    for (const [path, text] of Object.entries(files)) this.files.set(path, this.stamp(text));
  }

  private stamp(text: string): StoredFile {
    return { text, version: String(++this.counter) };
  }

  async list(): Promise<string[]> {
    return [...this.files.keys()].sort();
  }

  async read(path: string): Promise<StoredFile | null> {
    return this.files.get(checkStorePath(path)) ?? null;
  }

  async write(path: string, text: string, { version }: WriteOptions): Promise<void> {
    const clean = checkStorePath(path);
    const current = this.files.get(clean);
    if (version === null && current) throw alreadyExists(clean);
    if (version && current?.version !== version) throw changedMeanwhile(clean);
    this.files.set(clean, this.stamp(text));
  }
}
