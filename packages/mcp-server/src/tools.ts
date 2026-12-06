/**
 * The diagram tools both MCP servers offer, on top of a DiagramStore: the local server (a folder,
 * server.ts) and the remote one (a GitHub repository, remote.ts). Every edit goes through
 * core.applyOps; paths are checked by the store.
 *
 * Web APIs only (no node:, no @diagram/cli), so this also runs on Cloudflare Workers.
 */
import {
  applyOpsToText,
  DIAGRAM_TYPE_NAMES,
  describeDiagram,
  diagramJsonSchemaText,
  listTypes,
  newDiagram,
  OPERATION_NAMES,
  parseDiagramText,
  schemaFor,
  writeDiagram,
  type ParsedDiagram,
} from '@diagram/core';
import { ResourceTemplate, type McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { registerDiagramApp } from './app.js';
import { notFound, type DiagramStore, type StoredFile } from './store.js';
import { guarded, json } from './toolResult.js';

export const pathArg = z
  .string()
  .describe('Path of the *.diagram.yaml file, relative to the workspace root.');

export interface LoadedFile extends ParsedDiagram {
  file: StoredFile;
}

/** Reads and parses a diagram from the store; throws an AgentError the model can act on. */
export async function loadFrom(store: DiagramStore, path: string): Promise<LoadedFile> {
  const file = await store.read(path);
  if (!file) throw notFound(path, store.label);
  return { ...parseDiagramText(file.text, path), file };
}

export interface ToolOptions {
  /** The server can draw PNGs (render_png): the prompt asks the model to look at its work. */
  canRender: boolean;
}

export function registerDiagramTools(
  server: McpServer,
  store: DiagramStore,
  { canRender }: ToolOptions,
): void {
  const message = (tool: string, path: string) => `Diagram Studio: ${tool} ${path}`;

  // --- Learning the format -----------------------------------------------------------------

  server.tool(
    'list_types',
    'List the diagram types (flowchart, class...) with their element kinds and relation kinds.',
    async () => json(listTypes()),
  );

  server.tool(
    'get_schema',
    'Get the JSON Schema of the diagram file format: of one type, or of all types.',
    { type: z.enum(DIAGRAM_TYPE_NAMES as [string, ...string[]]).optional() },
    async ({ type }) => guarded(async () => json(schemaFor(type))),
  );

  // --- Reading -------------------------------------------------------------------------------

  server.tool('list_diagrams', 'List every *.diagram.yaml file in the workspace.', async () =>
    guarded(async () => json({ root: store.label, diagrams: await store.list() })),
  );

  server.tool(
    'read_diagram',
    'Read a diagram: a compact summary (ids, kinds, names, relations, problems) and, if asked, the YAML text.',
    { path: pathArg, includeYaml: z.boolean().optional().describe('Also return the file text.') },
    async ({ path, includeYaml }) =>
      guarded(async () => {
        const { doc, issues, leadingComment } = await loadFrom(store, path);
        return json({
          path,
          ...describeDiagram(doc, issues),
          ...(includeYaml ? { yaml: writeDiagram(doc, { leadingComment }) } : {}),
        });
      }),
  );

  server.tool(
    'validate',
    'Check a diagram and list its problems, each with a suggested fix. Errors must be fixed; warnings are advice.',
    { path: pathArg },
    async ({ path }) =>
      guarded(async () => {
        const { issues } = await loadFrom(store, path);
        return json({ path, ok: !issues.some((i) => i.severity === 'error'), issues });
      }),
  );

  // --- Changing ------------------------------------------------------------------------------

  server.tool(
    'create_diagram',
    'Create an empty diagram file. Then add content with apply_ops.',
    {
      path: pathArg,
      type: z.enum(DIAGRAM_TYPE_NAMES as [string, ...string[]]),
      title: z.string().min(1).describe('Shown above the diagram.'),
      id: z.string().optional().describe('Lowercase-kebab id; default: from the title.'),
      description: z.string().optional(),
      overwrite: z.boolean().optional().describe('Replace an existing file.'),
    },
    async ({ path, overwrite, ...options }) =>
      guarded(async () => {
        const doc = newDiagram(path, options, store.schemaReference?.(path));
        await store.write(path, writeDiagram(doc), {
          // null: refuse if the file exists; undefined: replace whatever is there.
          version: overwrite ? undefined : null,
          message: message('create', path),
        });
        return json({ ok: true, path, ...describeDiagram(doc) });
      }),
  );

  async function applyOpsTo(path: string, ops: unknown, tool: string) {
    const { file } = await loadFrom(store, path);
    const { result, text } = applyOpsToText(file.text, path, ops);
    if (text !== undefined) {
      await store.write(path, text, { version: file.version, message: message(tool, path) });
    }
    return { ...result, changed: text !== undefined };
  }

  server.tool(
    'apply_ops',
    `Apply edit operations to a diagram, all or nothing, and save it. Operations: ${OPERATION_NAMES.join(', ')}. ` +
      'Examples: {"op":"addElement","element":{"id":"pedido","kind":"class","name":"Pedido"}}, ' +
      '{"op":"addRelation","relation":{"id":"a-b","kind":"association","from":"a","to":"b","label":"usa"}}, ' +
      '{"op":"updateElement","id":"pedido","changes":{"name":"Orden"}} (null removes a field). ' +
      'If the batch is rejected nothing changes, and issues say why and how to fix it.',
    {
      path: pathArg,
      ops: z.array(z.object({ op: z.string() }).passthrough()).min(1),
    },
    async ({ path, ops }) =>
      guarded(async () => {
        const result = await applyOpsTo(path, ops, 'apply_ops');
        return { ...json({ path, ...result }), ...(result.ok ? {} : { isError: true }) };
      }),
  );

  server.tool(
    'auto_layout',
    'Lay the diagram out again: optionally change the main direction, and forget hand-placed positions.',
    {
      path: pathArg,
      direction: z.enum(['down', 'right', 'up', 'left']).optional(),
      clearPins: z.boolean().optional().describe('Unpin every element (default true).'),
    },
    async ({ path, direction, clearPins = true }) =>
      guarded(async () => {
        const { doc } = await loadFrom(store, path);
        const ops = [
          ...(direction ? [{ op: 'setLayout', changes: { direction } }] : []),
          ...(clearPins
            ? Object.keys(doc.layout?.pinned ?? {}).map((id) => ({ op: 'unpin', id }))
            : []),
        ];
        if (ops.length === 0) return json({ path, ok: true, changed: false });
        return json({ path, ...(await applyOpsTo(path, ops, 'auto_layout')) });
      }),
  );

  // show_diagram and the live view it opens in MCP Apps hosts such as Claude Desktop.
  registerDiagramApp(server, (path) => loadFrom(store, path), guarded);

  // --- Resources: things an app can attach to the conversation --------------------------------

  server.resource(
    'schema',
    'diagram-studio://schema',
    {
      description: 'JSON Schema of the *.diagram.yaml format',
      mimeType: 'application/schema+json',
    },
    async (uri) => ({
      contents: [
        { uri: uri.href, text: diagramJsonSchemaText(), mimeType: 'application/schema+json' },
      ],
    }),
  );

  server.resource(
    'diagram',
    new ResourceTemplate('diagram://workspace/{+path}', {
      list: async () => ({
        resources: (await store.list()).map((path) => ({
          uri: `diagram://workspace/${path}`,
          name: path,
          mimeType: 'text/yaml',
        })),
      }),
    }),
    { description: 'Diagram files in the workspace', mimeType: 'text/yaml' },
    async (uri, { path }) => {
      const name = decodeURIComponent(String(path));
      const file = await store.read(name);
      if (!file) throw notFound(name, store.label);
      return { contents: [{ uri: uri.href, text: file.text, mimeType: 'text/yaml' }] };
    },
  );

  // --- Prompt: a ready-made request the user can pick in the app -----------------------------

  server.prompt(
    'diagram-this-repo',
    'Diagram the structure of the repository in the workspace.',
    {
      focus: z
        .string()
        .optional()
        .describe('What to explain, e.g. "the packages and their dependencies".'),
    },
    ({ focus }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text:
              `Make a diagram that explains ${focus ?? 'how this repository is organised'}. ` +
              'Look at the code first (package manifests, folders, imports). Pick the diagram type ' +
              'with list_types, create it with create_diagram under docs/diagrams/, add everything ' +
              (canRender
                ? 'in one apply_ops batch, then render_png and look at the image. Fix anything unclear '
                : 'in one apply_ops batch, then read_diagram and validate it. Fix anything unclear ') +
              '(at most ~25 elements; meaningful labels), validate, and tell me the file path.' +
              (canRender ? '' : ' Finally show it to me with show_diagram.'),
          },
        },
      ],
    }),
  );
}
