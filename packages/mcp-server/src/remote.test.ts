import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import type { AuthConfig } from './auth.js';
import { FolderStore } from './folderStore.js';
import { GitHubStore } from './githubStore.js';
import { serveFetch } from './nodeHttp.js';
import { createRemoteHandler } from './remote.js';
import { checkStorePath, MemoryStore } from './store.js';
import worker, { optionsFromEnv } from './worker.js';

const ORIGIN = 'https://diagrams.example.dev';
const RESOURCE = `${ORIGIN}/mcp`;

/** An MCP client whose HTTP requests go straight to `handler` (no network). */
async function connect(
  handler: (request: Request) => Promise<Response>,
  headers: Record<string, string> = {},
) {
  const client = new Client({ name: 'test', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(new URL(RESOURCE), {
    requestInit: { headers },
    fetch: (url, init) => handler(new Request(url, init)),
  });
  await client.connect(transport);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name, arguments: args });
    const text = (result.content as { type: string; text?: string }[])[0]?.text ?? '';
    return { result, json: () => JSON.parse(text) };
  };
  return { client, call };
}

describe('checkStorePath', () => {
  it('accepts relative diagram paths and refuses everything else', () => {
    expect(checkStorePath('./docs\\a.diagram.yaml')).toBe('docs/a.diagram.yaml');
    for (const bad of [
      '../a.diagram.yaml',
      '/etc/a.diagram.yaml',
      'C:/a.diagram.yaml',
      'a//b.diagram.yaml',
      '.env',
      'README.md',
      '',
    ]) {
      expect(() => checkStorePath(bad)).toThrow();
    }
    expect(() => checkStorePath('src/a.diagram.yaml', 'docs')).toThrow(/outside docs/);
    expect(checkStorePath('docs/x/a.diagram.yaml', 'docs/')).toBe('docs/x/a.diagram.yaml');
  });
});

describe('GitHubStore', () => {
  const yaml =
    'version: 1\nid: pago\ntype: class\ntitle: ¿Pago en línea? Sí, señor\nelements: []\nrelations: []\n';
  function fakeGitHub(respond: (url: URL, init: RequestInit) => Response) {
    const calls: { url: URL; init: RequestInit }[] = [];
    const store = new GitHubStore({
      repository: 'user/repo',
      token: 'secret',
      folder: 'docs',
      fetch: async (input, init = {}) => {
        const url = new URL(String(input));
        calls.push({ url, init });
        return respond(url, init);
      },
    });
    return { store, calls };
  }
  const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });

  it('lists only diagram files in its folder, reads UTF-8 text, and sends the token', async () => {
    const encoded = Buffer.from(yaml, 'utf8')
      .toString('base64')
      .replace(/(.{20})/g, '$1\n');
    const { store, calls } = fakeGitHub((url) =>
      url.pathname.includes('/git/trees/')
        ? json({
            tree: [
              { path: 'docs/b.diagram.yaml', type: 'blob' },
              { path: 'docs/a.diagram.yaml', type: 'blob' },
              { path: 'docs/notes.md', type: 'blob' },
              { path: 'src/c.diagram.yaml', type: 'blob' },
              { path: 'docs/sub', type: 'tree' },
            ],
          })
        : json({ type: 'file', encoding: 'base64', content: encoded, sha: 'abc123' }),
    );
    expect(await store.list()).toEqual(['docs/a.diagram.yaml', 'docs/b.diagram.yaml']);
    expect(await store.read('docs/pago.diagram.yaml')).toEqual({ text: yaml, version: 'abc123' });
    expect(calls[1]!.url.pathname).toBe('/repos/user/repo/contents/docs/pago.diagram.yaml');
    expect(calls[1]!.url.searchParams.get('ref')).toBe('main');
    expect(new Headers(calls[1]!.init.headers).get('Authorization')).toBe('Bearer secret');
    await expect(store.read('src/c.diagram.yaml')).rejects.toThrow(/outside docs/);
    await expect(store.read('docs/.env')).rejects.toThrow(/not a diagram/);
  });

  it('writes a commit with the sha it read, and reports conflicts', async () => {
    let status = 200;
    const { store, calls } = fakeGitHub(() => json({}, status));
    await store.write('docs/pago.diagram.yaml', yaml, { version: 'abc123', message: 'edit' });
    const body = JSON.parse(String(calls[0]!.init.body));
    expect(calls[0]!.init.method).toBe('PUT');
    expect(body).toMatchObject({ message: 'edit', branch: 'main', sha: 'abc123' });
    expect(Buffer.from(body.content, 'base64').toString('utf8')).toBe(yaml);

    status = 409;
    await expect(
      store.write('docs/pago.diagram.yaml', yaml, { version: 'old', message: 'edit' }),
    ).rejects.toMatchObject({ code: 'conflict' });
    status = 422;
    await expect(
      store.write('docs/pago.diagram.yaml', yaml, { version: null, message: 'create' }),
    ).rejects.toMatchObject({ code: 'exists' });
    status = 403;
    await expect(store.list()).rejects.toMatchObject({
      fix: expect.stringContaining('Contents read and write'),
    });
  });

  it('returns null for a missing file', async () => {
    const { store } = fakeGitHub(() => json({ message: 'Not Found' }, 404));
    expect(await store.read('docs/nada.diagram.yaml')).toBeNull();
  });
});

describe('remote MCP server', () => {
  it('serves the diagram tools over Streamable HTTP, without the ones that need a machine', async () => {
    const store = new MemoryStore();
    const { client, call } = await connect(createRemoteHandler({ store, auth: { mode: 'none' } }));
    const tools = (await client.listTools()).tools.map((t) => t.name);
    expect(tools).toEqual(expect.arrayContaining(['create_diagram', 'apply_ops', 'show_diagram']));
    expect(tools).not.toContain('render_png');
    expect(tools).not.toContain('export');

    const path = 'docs/pagos.diagram.yaml';
    expect(
      (await call('create_diagram', { path, type: 'class', title: 'Pagos' })).json(),
    ).toMatchObject({ ok: true });
    const applied = await call('apply_ops', {
      path,
      ops: [
        { op: 'addElement', element: { id: 'pago', kind: 'class', name: 'Pago en línea ¿ñ?' } },
      ],
    });
    expect(applied.json()).toMatchObject({ ok: true, changed: true });
    expect((await store.read(path))!.text).toContain('Pago en línea ¿ñ?');
    expect((await call('list_diagrams')).json()).toEqual({ root: 'memory', diagrams: [path] });
    const again = await call('create_diagram', { path, type: 'class', title: 'Pagos' });
    expect(again.result.isError).toBe(true);
    expect(again.json().error).toMatch(/already exists/);
  });

  it('accepts only the configured bearer tokens', async () => {
    const handler = createRemoteHandler({
      store: new MemoryStore(),
      auth: { mode: 'token', tokens: ['t0ken'] },
    });
    const post = (headers: Record<string, string>) =>
      handler(
        new Request(RESOURCE, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...headers },
          body: '{}',
        }),
      );
    expect((await post({})).status).toBe(401);
    const wrong = await post({ Authorization: 'Bearer nope' });
    expect(wrong.status).toBe(401);
    expect(wrong.headers.get('WWW-Authenticate')).toContain('invalid_token');
    const { client } = await connect(handler, { Authorization: 'Bearer t0ken' });
    expect((await client.listTools()).tools.length).toBeGreaterThan(5);
  });

  it('works as an OAuth resource server: metadata, 401 challenge, and checked JWTs', async () => {
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' };
    const issuer = 'https://auth.example.dev';
    const auth: AuthConfig = {
      mode: 'oauth',
      issuer,
      scopes: ['diagrams'],
      keys: createLocalJWKSet({ keys: [jwk] }),
    };
    const handler = createRemoteHandler({ store: new MemoryStore(), auth });
    const sign = (claims: Record<string, unknown>, expires = '5m') =>
      new SignJWT(claims)
        .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
        .setIssuer(issuer)
        .setIssuedAt()
        .setExpirationTime(expires)
        .sign(privateKey);

    const metadata = await handler(
      new Request(`${ORIGIN}/.well-known/oauth-protected-resource/mcp`),
    );
    expect(await metadata.json()).toMatchObject({
      resource: RESOURCE,
      authorization_servers: [issuer],
      scopes_supported: ['diagrams'],
    });

    const anonymous = await handler(new Request(RESOURCE, { method: 'POST', body: '{}' }));
    expect(anonymous.status).toBe(401);
    expect(anonymous.headers.get('WWW-Authenticate')).toBe(
      `Bearer resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/mcp"`,
    );

    const post = async (token: string) =>
      handler(
        new Request(RESOURCE, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
          body: '{}',
        }),
      );
    // Issued for another server (audience), expired, or without the scope: refused.
    expect(
      (await post(await sign({ aud: 'https://other.example.dev/mcp', scope: 'diagrams' }))).status,
    ).toBe(401);
    expect((await post(await sign({ aud: RESOURCE, scope: 'diagrams' }, '-1m'))).status).toBe(401);
    const noScope = await post(await sign({ aud: RESOURCE, scope: 'read' }));
    expect(noScope.status).toBe(403);
    expect(noScope.headers.get('WWW-Authenticate')).toContain('insufficient_scope');

    const { client } = await connect(handler, {
      Authorization: `Bearer ${await sign({ aud: RESOURCE, scope: 'diagrams', sub: 'ana' })}`,
    });
    expect((await client.listTools()).tools.length).toBeGreaterThan(5);
  });
});

describe('Cloudflare Worker settings', () => {
  const base = { GITHUB_REPOSITORY: 'user/repo', GITHUB_TOKEN: 'secret' };

  it('refuses to start without a sign-in method, and says what is missing', async () => {
    expect(() => optionsFromEnv(base)).toThrow(/No sign-in configured/);
    expect(() => optionsFromEnv({ GITHUB_TOKEN: 'x' })).toThrow(/GITHUB_REPOSITORY/);
    // No token: a read-only server for a public repository.
    expect(optionsFromEnv({ GITHUB_REPOSITORY: 'user/repo', AUTH_MODE: 'none' }).auth).toEqual({
      mode: 'none',
    });
    const response = await worker.fetch(new Request(`${ORIGIN}/mcp`), base);
    expect(response.status).toBe(500);
    expect(await response.text()).toContain('docs/remote-mcp.md');
  });

  it('reads OAuth and token settings', () => {
    expect(
      optionsFromEnv({ ...base, AUTH_ISSUER: 'https://auth.example.dev', AUTH_SCOPES: 'a b' }).auth,
    ).toEqual({
      mode: 'oauth',
      issuer: 'https://auth.example.dev',
      scopes: ['a', 'b'],
    });
    expect(optionsFromEnv({ ...base, API_TOKENS: 'x, y' }).auth).toEqual({
      mode: 'token',
      tokens: ['x', 'y'],
    });
    expect(optionsFromEnv({ ...base, API_TOKENS: 'x', DIAGRAM_FOLDER: 'docs' }).store.label).toBe(
      'github.com/user/repo@main/docs',
    );
  });

  it('loads nothing that needs Node, so it runs on Workers', () => {
    // Follow worker.ts's relative imports; none may use node: modules or @diagram/cli.
    const seen = new Set<string>();
    const visit = (file: string) => {
      if (seen.has(file)) return;
      seen.add(file);
      const source = readFileSync(new URL(file, import.meta.url), 'utf8');
      expect(source, file).not.toMatch(/from '(node:[^']+|@diagram\/cli)'/);
      for (const [, next] of source.matchAll(/from '\.\/([\w.]+)\.js'/g)) visit(`./${next}.ts`);
    };
    visit('./worker.ts');
    expect(seen.size).toBeGreaterThan(5);
    // The packages it uses must stay free of Node too.
    for (const pkg of ['core', 'layout', 'render', 'embed']) {
      const dir = new URL(`../../${pkg}/src/`, import.meta.url);
      for (const name of readdirSync(dir).filter(
        (n) => n.endsWith('.ts') && !n.endsWith('.test.ts'),
      )) {
        expect(readFileSync(new URL(name, dir), 'utf8'), `${pkg}/${name}`).not.toMatch(
          /from 'node:/,
        );
      }
    }
  });
});

describe('diagram-studio-mcp --http', () => {
  it('serves a folder over HTTP on this machine', async () => {
    const root = mkdtempSync(join(tmpdir(), 'mcp-http-'));
    const server = await serveFetch(
      createRemoteHandler({ store: new FolderStore(root), auth: { mode: 'none' } }),
      { port: 0, host: '127.0.0.1' },
    );
    try {
      const { port } = server.address() as AddressInfo;
      const client = new Client({ name: 'test', version: '1.0.0' });
      await client.connect(
        new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`)),
      );
      await client.callTool({
        name: 'create_diagram',
        arguments: { path: 'docs/a.diagram.yaml', type: 'flowchart', title: 'Devolución' },
      });
      expect(readFileSync(join(root, 'docs/a.diagram.yaml'), 'utf8')).toContain(
        'title: Devolución',
      );
      await client.close();
    } finally {
      server.close();
    }
  });
});
