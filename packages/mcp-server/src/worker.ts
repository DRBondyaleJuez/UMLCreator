/**
 * Cloudflare Workers entry for the remote MCP server (deploy steps: docs/remote-mcp.md).
 * Settings come from the Worker's environment: plain variables in wrangler.toml, secrets with
 * `wrangler secret put` (GITHUB_TOKEN, API_TOKENS).
 */
import type { AuthConfig } from './auth.js';
import { GitHubStore } from './githubStore.js';
import { createRemoteHandler, type RemoteOptions } from './remote.js';

export interface Env {
  /** owner/name of the repository that holds the diagrams. */
  GITHUB_REPOSITORY?: string;
  /** Secret: a token with Contents read/write on that repository. Without one, the server can
   * only read a public repository. */
  GITHUB_TOKEN?: string;
  GITHUB_BRANCH?: string;
  /** Only diagrams under this folder, e.g. docs/diagrams. */
  DIAGRAM_FOLDER?: string;
  /** oauth | token | none. Default: oauth when AUTH_ISSUER is set, token when API_TOKENS is. */
  AUTH_MODE?: string;
  AUTH_ISSUER?: string;
  AUTH_AUDIENCE?: string;
  AUTH_JWKS_URL?: string;
  /** Space-separated scopes every token must have. */
  AUTH_SCOPES?: string;
  /** Secret: comma-separated bearer tokens, for AUTH_MODE=token. */
  API_TOKENS?: string;
  /** The public URL of /mcp, if it differs from the address requests arrive at. */
  PUBLIC_URL?: string;
}

/** Reads the settings; throws an Error naming what is missing. */
export function optionsFromEnv(env: Env): RemoteOptions {
  const missing = (name: string) =>
    new Error(`${name} is not set. See docs/remote-mcp.md for the settings.`);
  if (!env.GITHUB_REPOSITORY) throw missing('GITHUB_REPOSITORY');

  const mode = env.AUTH_MODE ?? (env.AUTH_ISSUER ? 'oauth' : env.API_TOKENS ? 'token' : undefined);
  let auth: AuthConfig;
  if (mode === 'oauth') {
    if (!env.AUTH_ISSUER) throw missing('AUTH_ISSUER');
    auth = {
      mode,
      issuer: env.AUTH_ISSUER,
      ...(env.AUTH_AUDIENCE ? { audience: env.AUTH_AUDIENCE } : {}),
      ...(env.AUTH_JWKS_URL ? { jwksUrl: env.AUTH_JWKS_URL } : {}),
      ...(env.AUTH_SCOPES ? { scopes: env.AUTH_SCOPES.split(/\s+/).filter(Boolean) } : {}),
    };
  } else if (mode === 'token') {
    const tokens = (env.API_TOKENS ?? '')
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    if (tokens.length === 0) throw missing('API_TOKENS');
    auth = { mode, tokens };
  } else if (mode === 'none') {
    auth = { mode };
  } else {
    // Never serve a repository to the whole internet by accident.
    throw new Error(
      'No sign-in configured: set AUTH_ISSUER (OAuth) or API_TOKENS, or AUTH_MODE=none on purpose. ' +
        'See docs/remote-mcp.md.',
    );
  }
  return {
    store: new GitHubStore({
      repository: env.GITHUB_REPOSITORY,
      ...(env.GITHUB_TOKEN ? { token: env.GITHUB_TOKEN } : {}),
      ...(env.GITHUB_BRANCH ? { branch: env.GITHUB_BRANCH } : {}),
      ...(env.DIAGRAM_FOLDER ? { folder: env.DIAGRAM_FOLDER } : {}),
    }),
    auth,
    ...(env.PUBLIC_URL ? { resourceUrl: env.PUBLIC_URL } : {}),
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    let options: RemoteOptions;
    try {
      options = optionsFromEnv(env);
    } catch (error) {
      return new Response(
        `Diagram Studio MCP server is not configured: ${(error as Error).message}\n`,
        {
          status: 500,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        },
      );
    }
    return createRemoteHandler(options)(request);
  },
};
