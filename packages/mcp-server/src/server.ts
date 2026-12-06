/**
 * The Diagram Studio MCP server. MCP (Model Context Protocol) is how AI apps such as Claude Code
 * and Claude Desktop call tools on your machine: the app starts this program, lists its tools,
 * and calls them with JSON arguments. Tools here create, edit, check and draw diagram files.
 *
 * The tools themselves are in tools.ts, shared with the remote server (remote.ts); this local
 * server keeps them in a folder (folderStore.ts: every path is checked to stay inside it) and
 * adds the ones that need this machine: render_png (native PNG drawing) and export (files).
 */
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { svgToPng } from '@diagram/cli';
import { escapeXml, renderDiagram, THEME_NAMES } from '@diagram/render';
import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { FolderStore } from './folderStore.js';
import { instructions, SERVER_NAME, SERVER_VERSION } from './meta.js';
import { guarded, json } from './toolResult.js';
import { loadFrom, pathArg, registerDiagramTools } from './tools.js';

const examplesDir = fileURLToPath(new URL('../../../examples/', import.meta.url));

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

export { SERVER_NAME, SERVER_VERSION } from './meta.js';

export function createServer({ root }: { root: string }): McpServer {
  const store = new FolderStore(root);
  const workspace = store.workspace;
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    { instructions: instructions({ canRender: true }) },
  );

  registerDiagramTools(server, store, { canRender: true });

  // --- Drawing (needs this machine: native PNG drawing, files) --------------------------------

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
        const { doc, issues } = await loadFrom(store, path);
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
        const { doc } = await loadFrom(store, path);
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

  return server;
}
