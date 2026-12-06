/**
 * The Diagram Studio MCP server. MCP (Model Context Protocol) is how AI apps such as Claude Code
 * and Claude Desktop call tools on your machine: the app starts this program, lists its tools,
 * and calls them with JSON arguments. Tools here create, edit, check and draw diagram files.
 *
 * Every edit goes through core.applyOps (via @diagram/cli's agent functions, which the CLI uses
 * too), and every path is checked to stay inside the workspace folder.
 */
import { readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AgentError,
  applyOpsToFile,
  createDiagram,
  describeDiagram,
  listTypes,
  loadDiagram,
  schemaFor,
  svgToPng,
} from '@diagram/cli';
import {
  DIAGRAM_TYPE_NAMES,
  diagramJsonSchemaText,
  OPERATION_NAMES,
  writeDiagram,
} from '@diagram/core';
import { escapeXml, renderDiagram, THEME_NAMES } from '@diagram/render';
import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { registerDiagramApp } from './app.js';
import { Workspace } from './workspace.js';

export const SERVER_NAME = 'diagram-studio';
export const SERVER_VERSION = '0.3.0';

const examplesDir = fileURLToPath(new URL('../../../examples/', import.meta.url));

function json(value: unknown): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] };
}

/** Runs a tool body; AgentErrors become a tool error the model can read and act on. */
async function guarded(body: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await body();
  } catch (error) {
    if (error instanceof AgentError) {
      return {
        isError: true,
        content: [
          { type: 'text', text: JSON.stringify({ error: error.message, fix: error.fix }, null, 2) },
        ],
      };
    }
    throw error;
  }
}

/** A standalone HTML page showing the diagram (task 7.1 adds interactivity). */
export function htmlPage(title: string, svg: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeXml(title)}</title>
<style>body{margin:0;padding:24px;background:#fff;font-family:system-ui,sans-serif}svg{max-width:100%;height:auto}</style>
</head>
<body>
${svg}
</body>
</html>
`;
}

const pathArg = z
  .string()
  .describe('Path of the *.diagram.yaml file, relative to the workspace root.');

export function createServer({ root }: { root: string }): McpServer {
  const workspace = new Workspace(root);
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    {
      instructions:
        'Diagram Studio keeps diagrams as *.diagram.yaml files. Never write the YAML yourself: ' +
        'create a file with create_diagram, change it with apply_ops (small JSON operations, all ' +
        'or nothing), then render_png and look at the image before telling the user it is done.',
    },
  );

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
    json({ root: workspace.root, diagrams: await workspace.listDiagrams() }),
  );

  server.tool(
    'read_diagram',
    'Read a diagram: a compact summary (ids, kinds, names, relations, problems) and, if asked, the YAML text.',
    { path: pathArg, includeYaml: z.boolean().optional().describe('Also return the file text.') },
    async ({ path, includeYaml }) =>
      guarded(async () => {
        const file = workspace.resolve(path);
        const { doc, issues, leadingComment } = await loadDiagram(file);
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
        const { issues } = await loadDiagram(workspace.resolve(path));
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
        const doc = await createDiagram(workspace.resolve(path), {
          ...options,
          force: overwrite ?? false,
        });
        return json({ ok: true, path, ...describeDiagram(doc) });
      }),
  );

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
        const result = await applyOpsToFile(workspace.resolve(path), ops);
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
        const file = workspace.resolve(path);
        const { doc } = await loadDiagram(file);
        const ops = [
          ...(direction ? [{ op: 'setLayout', changes: { direction } }] : []),
          ...(clearPins
            ? Object.keys(doc.layout?.pinned ?? {}).map((id) => ({ op: 'unpin', id }))
            : []),
        ];
        if (ops.length === 0) return json({ path, ok: true, changed: false });
        return json({ path, ...(await applyOpsToFile(file, ops)) });
      }),
  );

  // --- Drawing -------------------------------------------------------------------------------

  // show_diagram and the live view it opens in MCP Apps hosts such as Claude Desktop.
  registerDiagramApp(server, workspace, guarded);

  server.tool(
    'render_png',
    'Draw the diagram as a PNG image and return it, so you can look at it and check it reads well.',
    {
      path: pathArg,
      theme: z.enum(THEME_NAMES).optional(),
      scale: z.number().min(0.5).max(3).optional().describe('Pixel density; default 1.'),
      view: z.string().optional().describe('C4 models: the system or container to zoom into.'),
      step: z
        .number()
        .int()
        .min(1)
        .optional()
        .describe('Draw only this step of the storyboard (from 1), as it looks when presented.'),
    },
    async ({ path, theme, scale, view, step }) =>
      guarded(async () => {
        const { doc, issues } = await loadDiagram(workspace.resolve(path));
        const svg = await renderDiagram(doc, {
          ...(theme ? { theme } : {}),
          ...(view ? { view } : {}),
          ...(step !== undefined ? { step: step - 1 } : {}),
          legend: doc.style?.legend ?? false,
        });
        const image = svgToPng(svg, { scale: scale ?? 1 });
        return {
          content: [
            { type: 'image', data: image.png.toString('base64'), mimeType: 'image/png' },
            {
              type: 'text',
              text: `${path}: ${image.width}×${image.height} px, ${doc.elements.length} elements, ${doc.relations.length} relations, ${issues.length} problems.`,
            },
          ],
        };
      }),
  );

  server.tool(
    'export',
    'Write the diagram as an SVG, PNG or HTML file in the workspace (next to the diagram by default).',
    {
      path: pathArg,
      format: z.enum(['svg', 'png', 'html']),
      out: z.string().optional().describe('Output path relative to the workspace.'),
      theme: z.enum(THEME_NAMES).optional(),
    },
    async ({ path, format, out, theme }) =>
      guarded(async () => {
        const file = workspace.resolve(path);
        const { doc } = await loadDiagram(file);
        const target = workspace.resolve(out ?? path.replace(/\.diagram\.ya?ml$/i, `.${format}`));
        const svg = await renderDiagram(doc, theme ? { theme } : {});
        const bytes =
          format === 'png'
            ? svgToPng(svg).png
            : Buffer.from(format === 'html' ? htmlPage(doc.title, svg) : svg, 'utf8');
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, bytes);
        return json({
          ok: true,
          path,
          out: workspace.relative(target),
          format,
          bytes: bytes.length,
        });
      }),
  );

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
    'example',
    new ResourceTemplate('diagram-studio://examples/{name}', {
      list: async () => ({
        resources: (await readdir(examplesDir).catch(() => []))
          .filter((f) => f.endsWith('.diagram.yaml'))
          .map((name) => ({
            uri: `diagram-studio://examples/${name}`,
            name,
            mimeType: 'text/yaml',
          })),
      }),
    }),
    { description: 'Example diagrams that show the format', mimeType: 'text/yaml' },
    async (uri, { name }) => {
      const file = join(examplesDir, String(name).replace(/[\\/]/g, ''));
      return {
        contents: [{ uri: uri.href, text: await readFile(file, 'utf8'), mimeType: 'text/yaml' }],
      };
    },
  );

  server.resource(
    'diagram',
    new ResourceTemplate('diagram://workspace/{+path}', {
      list: async () => ({
        resources: (await workspace.listDiagrams()).map((path) => ({
          uri: `diagram://workspace/${path}`,
          name: path,
          mimeType: 'text/yaml',
        })),
      }),
    }),
    { description: 'Diagram files in the workspace', mimeType: 'text/yaml' },
    async (uri, { path }) => ({
      contents: [
        {
          uri: uri.href,
          text: await readFile(workspace.resolve(decodeURIComponent(String(path))), 'utf8'),
          mimeType: 'text/yaml',
        },
      ],
    }),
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
              'in one apply_ops batch, then render_png and look at the image. Fix anything unclear ' +
              '(at most ~25 elements; meaningful labels), validate, and tell me the file path.',
          },
        },
      ],
    }),
  );

  return server;
}
