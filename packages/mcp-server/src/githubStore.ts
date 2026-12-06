/**
 * Diagrams kept in a GitHub repository, read and written through the GitHub REST API (no git, no
 * file system: this runs on Cloudflare Workers). Every write is a commit. A file's version is its
 * blob `sha`; GitHub refuses a write with a stale sha, which becomes a "changed meanwhile" error.
 *
 * The token needs "Contents: read and write" on the repository (a fine-grained personal access
 * token, or a GitHub App installation token); read-only tokens work for reading.
 */
import { AgentError, base64Decode, base64Encode, utf8Decode, utf8Encode } from '@diagram/core';
import {
  alreadyExists,
  changedMeanwhile,
  checkStorePath,
  type DiagramStore,
  type StoredFile,
  type WriteOptions,
} from './store.js';

export interface GitHubStoreOptions {
  /** `owner/name`. */
  repository: string;
  /** Without one, only public repositories can be read (and nothing written). */
  token?: string;
  /** Default `main`. */
  branch?: string;
  /** Only diagrams under this folder are listed, read and written, e.g. `docs/diagrams`. */
  folder?: string;
  /** Default https://api.github.com (GitHub Enterprise: https://HOST/api/v3). */
  apiUrl?: string;
  /** For tests. */
  fetch?: typeof fetch;
}

interface ContentResponse {
  type: string;
  sha: string;
  content?: string;
  encoding?: string;
}

export class GitHubStore implements DiagramStore {
  readonly label: string;
  private readonly repository: string;
  private readonly branch: string;
  private readonly folder: string;
  private readonly api: string;
  private readonly token: string | undefined;
  private readonly fetchFile: typeof fetch;

  constructor(options: GitHubStoreOptions) {
    if (!/^[\w.-]+\/[\w.-]+$/.test(options.repository)) {
      throw new Error(`GitHub repository must look like owner/name, not '${options.repository}'.`);
    }
    this.repository = options.repository;
    this.branch = options.branch ?? 'main';
    this.folder = (options.folder ?? '').replace(/^\/+|\/+$/g, '');
    this.api = (options.apiUrl ?? 'https://api.github.com').replace(/\/+$/, '');
    this.token = options.token;
    this.fetchFile = options.fetch ?? ((input, init) => fetch(input, init));
    this.label = `github.com/${this.repository}@${this.branch}${this.folder ? `/${this.folder}` : ''}`;
  }

  private async request(path: string, init: RequestInit = {}): Promise<Response> {
    let response: Response;
    try {
      response = await this.fetchFile(`${this.api}/repos/${this.repository}${path}`, {
        ...init,
        headers: {
          Accept: 'application/vnd.github+json',
          ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
          'User-Agent': 'diagram-studio-mcp',
          'X-GitHub-Api-Version': '2022-11-28',
          ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        },
      });
    } catch (error) {
      throw new AgentError(
        `GitHub could not be reached (${error instanceof Error ? error.message : String(error)}).`,
        'Try again in a moment.',
      );
    }
    if (response.status === 401 || response.status === 403) {
      throw new AgentError(
        `GitHub refused access to ${this.repository} (${response.status}).`,
        this.token
          ? "The server's GitHub token needs Contents read and write permission on the repository."
          : 'The server has no GitHub token, so it can only read public repositories.',
      );
    }
    return response;
  }

  private check(path: string): string {
    return checkStorePath(path, this.folder);
  }

  private contentsPath(path: string): string {
    return `/contents/${path.split('/').map(encodeURIComponent).join('/')}`;
  }

  async list(): Promise<string[]> {
    const response = await this.request(
      `/git/trees/${encodeURIComponent(this.branch)}?recursive=1`,
    );
    if (response.status === 404) {
      throw new AgentError(
        `Branch '${this.branch}' of ${this.repository} was not found.`,
        'Check the repository and branch the server is configured with.',
        'not-found',
      );
    }
    if (!response.ok) throw await this.failure(response, 'list the files');
    const tree = (await response.json()) as { tree: { path: string; type: string }[] };
    const found: string[] = [];
    for (const entry of tree.tree) {
      if (entry.type !== 'blob') continue;
      try {
        found.push(this.check(entry.path));
      } catch {
        // Not a diagram, or outside the folder.
      }
    }
    return found.sort();
  }

  async read(path: string): Promise<StoredFile | null> {
    const clean = this.check(path);
    const response = await this.request(
      `${this.contentsPath(clean)}?ref=${encodeURIComponent(this.branch)}`,
    );
    if (response.status === 404) return null;
    if (!response.ok) throw await this.failure(response, `read ${clean}`);
    const body = (await response.json()) as ContentResponse;
    if (body.type !== 'file' || body.encoding !== 'base64' || body.content === undefined) {
      throw new AgentError(`'${clean}' is not a readable file (too big, or a folder).`, '');
    }
    return { text: utf8Decode(base64Decode(body.content.replace(/\s/g, ''))), version: body.sha };
  }

  async write(path: string, text: string, { version, message }: WriteOptions): Promise<void> {
    const clean = this.check(path);
    let sha = version ?? undefined;
    if (version === undefined) sha = (await this.read(clean))?.version;
    const response = await this.request(this.contentsPath(clean), {
      method: 'PUT',
      body: JSON.stringify({
        message,
        content: base64Encode(utf8Encode(text)),
        branch: this.branch,
        ...(sha ? { sha } : {}),
      }),
    });
    if (response.ok) return;
    // No sha for a file that exists (422), or a stale sha (409).
    if (response.status === 422 && version === null) throw alreadyExists(clean);
    if (response.status === 409 || response.status === 422) throw changedMeanwhile(clean);
    throw await this.failure(response, `write ${clean}`);
  }

  private async failure(response: Response, what: string): Promise<AgentError> {
    const detail = await response
      .json()
      .then((body) => (body as { message?: string }).message)
      .catch(() => undefined);
    return new AgentError(
      `GitHub could not ${what}: ${response.status}${detail ? ` ${detail}` : ''}.`,
      'Check the server configuration, or try again.',
    );
  }
}
