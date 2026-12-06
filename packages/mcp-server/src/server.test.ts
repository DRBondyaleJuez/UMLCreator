import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it } from 'vitest';
import { createServer } from './server.js';

/** A connected MCP client talking to a server rooted in a fresh temporary folder. */
async function connect() {
  const root = mkdtempSync(join(tmpdir(), 'mcp-'));
  const server = createServer({ root });
  const client = new Client({ name: 'test', version: '1.0.0' });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name, arguments: args });
    const content = result.content as {
      type: string;
      text?: string;
      data?: string;
      mimeType?: string;
    }[];
    const text = content.find((c) => c.type === 'text')?.text ?? '';
    return { result, content, text, json: () => JSON.parse(text) };
  };
  return { root, client, call };
}

describe('MCP server', () => {
  it('lists the tools, resources and prompt', async () => {
    const { client } = await connect();
    const tools = (await client.listTools()).tools.map((t) => t.name).sort();
    expect(tools).toEqual(
      [
        'apply_ops',
        'auto_layout',
        'create_diagram',
        'explain_element',
        'export',
        'get_diagram_view',
        'get_schema',
        'list_diagrams',
        'list_types',
        'read_diagram',
        'render_png',
        'show_diagram',
        'validate',
      ].sort(),
    );
    const prompts = (await client.listPrompts()).prompts.map((p) => p.name);
    expect(prompts).toEqual(['diagram-this-repo']);
    const resources = (await client.listResources()).resources.map((r) => r.uri);
    expect(resources).toContain('diagram-studio://schema');
    expect(resources).toContain('diagram-studio://examples/class-tienda-pedidos.diagram.yaml');
  });

  it('builds a diagram end to end: create, edit, validate, render, export', async () => {
    const { root, call, client } = await connect();
    const path = 'docs/tienda.diagram.yaml';
    expect(
      (await call('create_diagram', { path, type: 'class', title: 'Tienda' })).json(),
    ).toMatchObject({
      ok: true,
      id: 'tienda',
    });
    const applied = await call('apply_ops', {
      path,
      ops: [
        { op: 'addElement', element: { id: 'pedido', kind: 'class', name: 'Pedido' } },
        { op: 'addElement', element: { id: 'producto', kind: 'class', name: 'Producto' } },
        {
          op: 'addRelation',
          relation: { id: 'pedido-incluye', kind: 'association', from: 'pedido', to: 'producto' },
        },
      ],
    });
    expect(applied.result.isError).toBeFalsy();
    expect(applied.json()).toMatchObject({ ok: true, changed: true });

    expect((await call('validate', { path })).json()).toMatchObject({ ok: true, issues: [] });
    const read = (await call('read_diagram', { path, includeYaml: true })).json();
    expect(read.elements.map((e: { id: string }) => e.id)).toEqual(['pedido', 'producto']);
    expect(read.yaml).toContain('kind: association');

    const png = await call('render_png', { path });
    const image = png.content.find((c) => c.type === 'image')!;
    expect(image.mimeType).toBe('image/png');
    expect(Buffer.from(image.data!, 'base64').subarray(1, 4).toString()).toBe('PNG');

    expect((await call('export', { path, format: 'html' })).json()).toMatchObject({
      out: 'docs/tienda.html',
    });
    expect(readFileSync(join(root, 'docs/tienda.html'), 'utf8')).toContain('<svg');

    expect((await call('list_diagrams')).json().diagrams).toEqual([path]);
    const resource = await client.readResource({ uri: `diagram://workspace/${path}` });
    expect((resource.contents[0] as { text: string }).text).toContain('id: tienda');
  });

  it('rejects a bad batch with the reason and the fix, leaving the file as it was', async () => {
    const { root, call } = await connect();
    await call('create_diagram', { path: 'a.diagram.yaml', type: 'flowchart', title: 'A' });
    const before = readFileSync(join(root, 'a.diagram.yaml'), 'utf8');
    const bad = await call('apply_ops', {
      path: 'a.diagram.yaml',
      ops: [{ op: 'addRelation', relation: { id: 'f1', kind: 'flow', from: 'x', to: 'y' } }],
    });
    expect(bad.result.isError).toBe(true);
    expect(bad.json().issues[0].message).toContain('Nothing was changed');
    expect(readFileSync(join(root, 'a.diagram.yaml'), 'utf8')).toBe(before);
  });

  it('never touches files outside the workspace', async () => {
    const { call } = await connect();
    const escape = await call('create_diagram', {
      path: '../fuera.diagram.yaml',
      type: 'class',
      title: 'Fuera',
    });
    expect(escape.result.isError).toBe(true);
    expect(escape.json().error).toContain('outside the workspace');
    expect(existsSync(join(tmpdir(), 'fuera.diagram.yaml'))).toBe(false);
  });

  it('auto_layout clears pins and can change direction', async () => {
    const { root, call } = await connect();
    const file = join(root, 'p.diagram.yaml');
    await call('create_diagram', { path: 'p.diagram.yaml', type: 'flowchart', title: 'P' });
    await call('apply_ops', {
      path: 'p.diagram.yaml',
      ops: [
        { op: 'addElement', element: { id: 'inicio', kind: 'start', name: 'Inicio' } },
        { op: 'pin', id: 'inicio', x: 10, y: 10 },
      ],
    });
    expect(readFileSync(file, 'utf8')).toContain('pinned');
    await call('auto_layout', { path: 'p.diagram.yaml', direction: 'right' });
    const text = readFileSync(file, 'utf8');
    expect(text).not.toContain('pinned');
    expect(text).toContain('direction: right');
  });

  it('reads examples and offers the repo prompt', async () => {
    const { client } = await connect();
    const example = await client.readResource({
      uri: 'diagram-studio://examples/flowchart-devolucion.diagram.yaml',
    });
    expect((example.contents[0] as { text: string }).text).toContain('¿Dentro de 30 días?');
    const prompt = await client.getPrompt({
      name: 'diagram-this-repo',
      arguments: { focus: 'the packages' },
    });
    expect(JSON.stringify(prompt.messages)).toContain('the packages');
  });

  it('keeps Spanish text intact through apply_ops', async () => {
    const { root, call } = await connect();
    await call('create_diagram', {
      path: 'es.diagram.yaml',
      type: 'flowchart',
      title: 'Devolución',
    });
    await call('apply_ops', {
      path: 'es.diagram.yaml',
      ops: [
        {
          op: 'addElement',
          element: { id: 'plazo', kind: 'decision', name: '¿Dentro de 30 días?' },
        },
      ],
    });
    expect(readFileSync(join(root, 'es.diagram.yaml'), 'utf8')).toContain(
      'name: ¿Dentro de 30 días?',
    );
  });
});
