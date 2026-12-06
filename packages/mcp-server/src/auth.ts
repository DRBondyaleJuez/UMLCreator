/**
 * Who may use the remote MCP server. Three modes:
 *
 * - `oauth`: OAuth 2.1 as the MCP authorization spec describes. This server is a *resource
 *   server*: it publishes Protected Resource Metadata (RFC 9728) naming the authorization server,
 *   answers unauthenticated requests with 401 and a `WWW-Authenticate` header pointing at that
 *   metadata (so clients such as Claude can start the login), and accepts only JWT access tokens
 *   issued for it (issuer, audience = this server's URL, signature from the issuer's JWKS).
 * - `token`: fixed bearer tokens, for personal use from clients that can send a header.
 * - `none`: no check. Only for a server on 127.0.0.1.
 *
 * Web APIs only, so it runs on Cloudflare Workers.
 */
import { createRemoteJWKSet, errors, jwtVerify, type JWTVerifyGetKey } from 'jose';

export type AuthConfig =
  | { mode: 'none' }
  | { mode: 'token'; tokens: string[] }
  | {
      mode: 'oauth';
      /** The authorization server's issuer URL (the `iss` of its tokens). */
      issuer: string;
      /** Expected `aud`; default: the server's resource URL. */
      audience?: string;
      /** Default: `<issuer>/.well-known/jwks.json`. */
      jwksUrl?: string;
      /** Scopes every token must have. */
      scopes?: string[];
      /** Keys to check signatures with, instead of fetching jwksUrl (tests). */
      keys?: JWTVerifyGetKey;
    };

export type AuthResult = { ok: true; subject?: string } | { ok: false; response: Response };

/** Protected Resource Metadata (RFC 9728) for `resource`, the URL clients connect to. */
export function resourceMetadata(
  config: Extract<AuthConfig, { mode: 'oauth' }>,
  resource: string,
): Record<string, unknown> {
  return {
    resource,
    authorization_servers: [config.issuer],
    bearer_methods_supported: ['header'],
    ...(config.scopes?.length ? { scopes_supported: config.scopes } : {}),
    resource_name: 'Diagram Studio',
  };
}

/** Where a resource's metadata is served: /.well-known/oauth-protected-resource + its path. */
export function resourceMetadataUrl(resource: string): string {
  const url = new URL(resource);
  const path = url.pathname === '/' ? '' : url.pathname.replace(/\/$/, '');
  return `${url.origin}/.well-known/oauth-protected-resource${path}`;
}

const jwksCache = new Map<string, JWTVerifyGetKey>();

function challenge(status: 401 | 403, params: Record<string, string>, message: string): Response {
  const header = Object.entries(params)
    .map(([key, value]) => `${key}="${value.replace(/"/g, "'")}"`)
    .join(', ');
  return new Response(JSON.stringify({ error: params.error ?? 'unauthorized', message }), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'WWW-Authenticate': `Bearer ${header}`,
    },
  });
}

/** Constant-time comparison, so response timing doesn't reveal how much of a token matched. */
function sameToken(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

/** Checks a request's `Authorization` header for the MCP endpoint at `resource`. */
export async function authenticate(
  request: Request,
  config: AuthConfig,
  resource: string,
): Promise<AuthResult> {
  if (config.mode === 'none') return { ok: true };
  const header = request.headers.get('Authorization') ?? '';
  const token = /^Bearer\s+(.+)$/i.exec(header)?.[1]?.trim();
  const metadata: Record<string, string> =
    config.mode === 'oauth' ? { resource_metadata: resourceMetadataUrl(resource) } : {};

  if (!token) {
    return { ok: false, response: challenge(401, metadata, 'Sign in to use this server.') };
  }
  if (config.mode === 'token') {
    if (config.tokens.some((t) => t && sameToken(t, token))) return { ok: true };
    return {
      ok: false,
      response: challenge(401, { error: 'invalid_token' }, 'The token is not valid.'),
    };
  }

  let keys = config.keys;
  if (!keys) {
    const url = config.jwksUrl ?? `${config.issuer.replace(/\/$/, '')}/.well-known/jwks.json`;
    keys = jwksCache.get(url) ?? createRemoteJWKSet(new URL(url));
    jwksCache.set(url, keys);
  }
  try {
    const { payload } = await jwtVerify(token, keys, {
      issuer: config.issuer,
      audience: config.audience ?? resource,
    });
    const granted = new Set(
      String(payload.scope ?? '')
        .split(/\s+/)
        .filter(Boolean),
    );
    const missing = (config.scopes ?? []).filter((s) => !granted.has(s));
    if (missing.length) {
      return {
        ok: false,
        response: challenge(
          403,
          { error: 'insufficient_scope', scope: (config.scopes ?? []).join(' '), ...metadata },
          `The token lacks: ${missing.join(', ')}.`,
        ),
      };
    }
    return { ok: true, ...(payload.sub ? { subject: payload.sub } : {}) };
  } catch (error) {
    const reason =
      error instanceof errors.JWTExpired
        ? 'The token has expired.'
        : error instanceof errors.JOSEError
          ? 'The token is not valid for this server.'
          : 'The token could not be checked.';
    return {
      ok: false,
      response: challenge(
        401,
        { error: 'invalid_token', error_description: reason, ...metadata },
        reason,
      ),
    };
  }
}
