/**
 * The remote MCP server: the same diagram tools, kept in a store such as a GitHub repository,
 * served over Streamable HTTP (the MCP transport for servers on the web). Requests are
 * stateless: each POST gets a fresh server and transport, so it runs on serverless hosts
 * (Cloudflare Workers) where no memory survives between requests.
 *
 * Routes: POST /mcp (MCP), GET /.well-known/oauth-protected-resource[/mcp] (OAuth metadata),
 * GET / (a short description). Web APIs only: Request in, Response out.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { CfWorkerJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/cfworker';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { authenticate, resourceMetadata, resourceMetadataUrl, type AuthConfig } from './auth.js';
import { instructions, SERVER_NAME, SERVER_VERSION } from './meta.js';
import type { DiagramStore } from './store.js';
import { registerDiagramTools } from './tools.js';

export const MCP_PATH = '/mcp';

export function createRemoteServer({ store }: { store: DiagramStore }): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    {
      instructions: instructions({ canRender: false }),
      // The SDK's default validator (Ajv) compiles code with `new Function`, which Workers forbid.
      jsonSchemaValidator: new CfWorkerJsonSchemaValidator(),
    },
  );
  registerDiagramTools(server, store, { canRender: false });
  return server;
}

export interface RemoteOptions {
  store: DiagramStore;
  auth: AuthConfig;
  /**
   * The public URL of the MCP endpoint (e.g. https://diagrams.example.workers.dev/mcp): the
   * OAuth audience and resource. Default: worked out from each request.
   */
  resourceUrl?: string;
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers':
    'Authorization, Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-Id',
  'Access-Control-Expose-Headers': 'Mcp-Session-Id, WWW-Authenticate',
};

function withCors(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(CORS)) headers.set(key, value);
  return new Response(response.body, { status: response.status, headers });
}

function jsonResponse(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value, null, 2), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** Turns the options into a fetch handler: `(request) => response`. */
export function createRemoteHandler(
  options: RemoteOptions,
): (request: Request) => Promise<Response> {
  return async (request) => {
    const url = new URL(request.url);
    const resource = options.resourceUrl ?? `${url.origin}${MCP_PATH}`;
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

    if (url.pathname.startsWith('/.well-known/oauth-protected-resource')) {
      if (options.auth.mode !== 'oauth')
        return withCors(new Response('Not found', { status: 404 }));
      return withCors(jsonResponse(resourceMetadata(options.auth, resource)));
    }

    if (url.pathname === MCP_PATH) {
      const auth = await authenticate(request, options.auth, resource);
      if (!auth.ok) return withCors(auth.response);
      const server = createRemoteServer({ store: options.store });
      const transport = new WebStandardStreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });
      await server.connect(transport);
      return withCors(await transport.handleRequest(request));
    }

    if (url.pathname === '/' && request.method === 'GET') {
      return withCors(
        new Response(
          `Diagram Studio MCP server (${SERVER_VERSION}).\n\n` +
            `Connect an MCP client to ${resource}\n` +
            `Diagrams: ${options.store.label}\n` +
            (options.auth.mode === 'oauth'
              ? `Sign-in: ${options.auth.issuer} (metadata: ${resourceMetadataUrl(resource)})\n`
              : ''),
          { headers: { 'Content-Type': 'text/plain; charset=utf-8' } },
        ),
      );
    }
    return withCors(new Response('Not found', { status: 404 }));
  };
}
