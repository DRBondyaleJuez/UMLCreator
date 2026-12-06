#!/usr/bin/env node
// Starts the Diagram Studio MCP server.
//
//   diagram-studio-mcp [--root <folder>]          stdio, the way Claude Code and Claude Desktop
//                                                 run local servers (stdout carries the protocol,
//                                                 so messages for humans go to stderr)
//   diagram-studio-mcp --http [--port 8787] [--host 127.0.0.1] [--root <folder>]
//                                                 Streamable HTTP at http://host:port/mcp, for
//                                                 clients that connect by URL. Away from
//                                                 127.0.0.1, API_TOKENS (comma-separated) must be
//                                                 set, and clients send "Authorization: Bearer …".
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { AuthConfig } from './auth.js';
import { FolderStore } from './folderStore.js';
import { serveFetch } from './nodeHttp.js';
import { createRemoteHandler, MCP_PATH } from './remote.js';
import { createServer, SERVER_NAME, SERVER_VERSION } from './server.js';

const args = process.argv.slice(2);
const option = (name: string) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};
const root = option('--root') ?? process.env.DIAGRAM_STUDIO_ROOT ?? process.cwd();

if (args.includes('--http')) {
  const port = Number(option('--port') ?? process.env.PORT ?? 8787);
  const host = option('--host') ?? '127.0.0.1';
  const tokens = (process.env.API_TOKENS ?? '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
  const local = host === '127.0.0.1' || host === 'localhost' || host === '::1';
  if (!tokens.length && !local) {
    console.error(
      `Set API_TOKENS before serving on ${host}: anyone who can reach it could edit diagrams.`,
    );
    process.exit(2);
  }
  const auth: AuthConfig = tokens.length ? { mode: 'token', tokens } : { mode: 'none' };
  await serveFetch(createRemoteHandler({ store: new FolderStore(root), auth }), { port, host });
  console.error(
    `${SERVER_NAME} ${SERVER_VERSION} on http://${host}:${port}${MCP_PATH} (${auth.mode === 'none' ? 'no sign-in' : 'bearer tokens'}); workspace: ${root}`,
  );
} else {
  const server = createServer({ root });
  await server.connect(new StdioServerTransport());
  console.error(`${SERVER_NAME} ${SERVER_VERSION} ready; workspace: ${root}`);
}
