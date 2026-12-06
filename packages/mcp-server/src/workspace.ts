/**
 * The folder the MCP server may touch. Every path an agent sends is resolved inside it, and
 * anything that would land outside (`../secrets`, an absolute path elsewhere) is refused.
 */
import { readdir } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { AgentError } from '@diagram/core';

export const DIAGRAM_FILE = /\.diagram\.ya?ml$/i;
const SKIPPED = new Set(['node_modules', 'dist', 'coverage', '.git']);

export class Workspace {
  readonly root: string;

  constructor(root: string) {
    this.root = resolve(root);
  }

  /** The absolute path for a workspace-relative path; throws if it escapes the workspace. */
  resolve(path: string): string {
    const absolute = resolve(this.root, path);
    const rel = relative(this.root, absolute);
    if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) {
      throw new AgentError(
        `'${path}' is outside the workspace (${this.root}).`,
        'Use a path relative to the workspace root, e.g. docs/diagrams/orders.diagram.yaml.',
      );
    }
    return absolute;
  }

  /** Workspace-relative path, with forward slashes, for messages and resource URIs. */
  relative(absolute: string): string {
    return relative(this.root, absolute).split(sep).join('/');
  }

  /** Every *.diagram.yaml file in the workspace, sorted. */
  async listDiagrams(): Promise<string[]> {
    const found: string[] = [];
    const walk = async (dir: string) => {
      const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const entry of entries) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) {
          if (!SKIPPED.has(entry.name) && !entry.name.startsWith('.')) await walk(path);
        } else if (DIAGRAM_FILE.test(entry.name)) {
          found.push(this.relative(path));
        }
      }
    };
    await walk(this.root);
    return found.sort();
  }
}
