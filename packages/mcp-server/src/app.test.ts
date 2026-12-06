import { mkdirSync, mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it } from 'vitest';
import { bundleApp } from '../scripts/bundleApp.js';
import { appHtml, VIEWER_URI } from './app.js';
import { APP_VIEW_SCRIPT } from './appView.generated.js';
import { createServer } from './server.js';

const example = readFileSync(
  new URL('../../../examples/class-tienda-pedidos.diagram.yaml', import.meta.url),
  'utf8',
);

async function connect() {
  const root = mkdtempSync(join(tmpdir(), 'mcp-app-'));
  mkdirSync(join(root, 'docs'));
  writeFileSync(join(root, 'docs/tienda.diagram.yaml'), example);
  const server = createServer({ root });
  const client = new Client({ name: 'test', version: '1.0.0' });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  const call = (name: string, args: Record<string, unknown>) =>
    client.callTool({ name, arguments: args });
  return { client, call };
}

describe('MCP App', () => {
  it('links show_diagram to a single-file viewer resource', async () => {
    const { client } = await connect();
    const tools = (await client.listTools()).tools;
    const show = tools.find((t) => t.name === 'show_diagram')!;
    expect(show._meta).toMatchObject({ ui: { resourceUri: VIEWER_URI } });
    const data = tools.find((t) => t.name === 'get_diagram_view')!;
    expect(data._meta).toMatchObject({ ui: { visibility: ['app'] } });

    const resource = await client.readResource({ uri: VIEWER_URI });
    const page = resource.contents[0] as { mimeType: string; text: string };
    expect(page.mimeType).toBe(RESOURCE_MIME_TYPE);
    expect(page.text).toContain('<div id="viewer">');
    // Self-contained: nothing loaded from elsewhere, and the inlined script can't close its tag.
    expect(page.text).not.toMatch(/\s(src|href)="(?!#)|@import/);
    expect(page.text.match(/<\/script>/g)).toHaveLength(1);
  });

  it('show_diagram names the diagram; the view gets the drawing from get_diagram_view', async () => {
    const { call } = await connect();
    const shown = await call('show_diagram', { path: 'docs/tienda.diagram.yaml', step: 2 });
    expect(shown.structuredContent).toEqual({ path: 'docs/tienda.diagram.yaml', step: 2 });
    expect((shown.content as { text: string }[])[0]!.text).toContain('3 steps');

    const view = await call('get_diagram_view', { path: 'docs/tienda.diagram.yaml' });
    const data = view.structuredContent as { svg: { light: string; dark: string }; steps: [] };
    expect(data.svg.light).toContain('<svg');
    expect(data.svg.dark).toContain('<svg');
    expect(data.steps).toHaveLength(3);

    const missing = await call('show_diagram', { path: 'docs/nope.diagram.yaml' });
    expect(missing.isError).toBe(true);
  });

  it('explain_element describes an element or a relation and what it connects', async () => {
    const { call } = await connect();
    const element = await call('explain_element', {
      path: 'docs/tienda.diagram.yaml',
      id: 'pedido',
    });
    expect(element.structuredContent).toMatchObject({
      is: 'element',
      kind: 'class',
      name: 'Pedido',
      incoming: [expect.objectContaining({ other: { id: 'cliente', name: 'Cliente' } })],
    });
    const relation = await call('explain_element', {
      path: 'docs/tienda.diagram.yaml',
      id: 'cliente-realiza-pedido',
    });
    expect(relation.structuredContent).toMatchObject({
      is: 'relation',
      name: expect.stringContaining('Cliente → Pedido'),
    });
    await expect(
      call('explain_element', { path: 'docs/tienda.diagram.yaml', id: 'nada' }),
    ).resolves.toMatchObject({ isError: true });
  });

  it('serves the view script built from app/view.ts (run `pnpm --filter @diagram/mcp-server app`)', async () => {
    expect(await bundleApp()).toBe(APP_VIEW_SCRIPT);
    expect(appHtml()).toContain(APP_VIEW_SCRIPT.slice(0, 200));
  });
});
