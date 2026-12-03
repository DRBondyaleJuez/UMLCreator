#!/usr/bin/env node
// Starts the Diagram Studio MCP server over stdio (standard input/output), the way Claude Code and
// Claude Desktop run local MCP servers. Usage: diagram-studio-mcp [--root <workspace folder>]
// stdout carries the protocol, so anything for humans goes to stderr.
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createServer, SERVER_NAME, SERVER_VERSION } from './server.js';

function rootFromArgs(args: string[]): string {
  const index = args.indexOf('--root');
  if (index >= 0 && args[index + 1]) return args[index + 1]!;
  return process.env.DIAGRAM_STUDIO_ROOT ?? process.cwd();
}

const root = rootFromArgs(process.argv.slice(2));
const server = createServer({ root });
await server.connect(new StdioServerTransport());
console.error(`${SERVER_NAME} ${SERVER_VERSION} ready; workspace: ${root}`);
