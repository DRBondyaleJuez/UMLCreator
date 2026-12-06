/**
 * MCP App support (the "MCP Apps" extension, io.modelcontextprotocol/ui): hosts that support it,
 * such as Claude Desktop, show `show_diagram` as a live, pannable diagram in the conversation
 * instead of plain text. Hosts that don't simply get the text.
 *
 * - `ui://diagram-studio/viewer.html`: one self-contained page (the embed viewer plus the
 *   ext-apps client, bundled from app/view.ts).
 * - `show_diagram` (for the model): names the diagram to show; returns a short summary.
 * - `get_diagram_view` (for the view only): the diagram pre-rendered in both themes, so neither
 *   the layout engine nor ~100 KB of SVG goes through the conversation.
 * - `explain_element`: what one element or relation is and what it connects to; the view calls
 *   it when the reader clicks, and the model may call it too.
 */
import { loadDiagram } from '@diagram/cli';
import type { DiagramDocument } from '@diagram/core';
import { viewerCss, viewerData } from '@diagram/embed';
import {
  RESOURCE_MIME_TYPE,
  registerAppResource,
  registerAppTool,
} from '@modelcontextprotocol/ext-apps/server';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import type { ElementDetails, RelatedItem, ShowTarget } from './appProtocol.js';
import { APP_VIEW_SCRIPT } from './appView.generated.js';
import type { Workspace } from './workspace.js';

export const VIEWER_URI = 'ui://diagram-studio/viewer.html';

const PAGE_CSS = `
html, body { margin: 0; height: 460px; background: transparent; }
body { position: relative; font: 14px/1.45 Inter, system-ui, -apple-system, 'Segoe UI', sans-serif; }
#viewer { height: 100%; }
#details {
  position: absolute; left: 12px; bottom: 52px; width: min(320px, calc(100% - 24px));
  max-height: calc(100% - 76px); overflow: auto; box-sizing: border-box; padding: 12px 14px;
  background: #ffffff; color: #1e293b; border: 1px solid #cbd5e1; border-radius: 8px;
  box-shadow: 0 4px 16px rgb(15 23 42 / 0.15);
}
#details h2 { margin: 0 24px 2px 0; font-size: 15px; }
#details p { margin: 4px 0; }
#details .kind { color: #475569; font-size: 12px; }
#details ul { margin: 6px 0; padding-left: 18px; }
#details .actions { margin-top: 8px; }
#details button { font: inherit; cursor: pointer; }
#details .actions button {
  padding: 5px 10px; color: #fff; background: #1d4ed8; border: 0; border-radius: 6px;
}
#details .close {
  position: absolute; top: 6px; right: 8px; border: 0; background: none; color: inherit;
  font-size: 18px; line-height: 1;
}
[data-theme='dark'] #details { background: #1e293b; color: #f1f5f9; border-color: #475569; }
[data-theme='dark'] #details .kind { color: #cbd5e1; }
`;

/** The ui:// page. The script is inlined; `</script` inside it would end the tag early. */
export function appHtml(): string {
  const script = APP_VIEW_SCRIPT.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Diagram Studio</title>
<style>${viewerCss()}${PAGE_CSS}</style>
</head>
<body>
<div id="viewer"></div>
<div id="details" role="dialog" aria-label="Details" hidden></div>
<script>${script}</script>
</body>
</html>
`;
}

/** What `explain_element` returns for `id` (an element or a relation) in `doc`. */
export function elementDetails(doc: DiagramDocument, path: string, id: string): ElementDetails {
  const names = new Map(doc.elements.map((e) => [e.id, e.name]));
  const end = (other: string) => ({ id: other, name: names.get(other) ?? other });
  const element = doc.elements.find((e) => e.id === id);
  if (element) {
    const related = (direction: 'from' | 'to'): RelatedItem[] =>
      doc.relations
        .filter((r) => r[direction] === id)
        .map((r) => ({
          relation: r.id,
          kind: r.kind,
          ...(r.label ? { label: r.label } : {}),
          other: end(direction === 'from' ? r.to : r.from),
        }));
    return {
      path,
      id,
      is: 'element',
      kind: element.kind,
      name: element.name,
      ...(element.description ? { description: element.description } : {}),
      outgoing: related('from'),
      incoming: related('to'),
    };
  }
  const relation = doc.relations.find((r) => r.id === id);
  if (!relation) throw new Error(`No element or relation '${id}' in ${path}.`);
  const from = end(relation.from);
  const to = end(relation.to);
  return {
    path,
    id,
    is: 'relation',
    kind: relation.kind,
    name: relation.label
      ? `${from.name} → ${to.name}: ${relation.label}`
      : `${from.name} → ${to.name}`,
    ...(relation.description ? { description: relation.description } : {}),
    outgoing: [{ relation: id, kind: relation.kind, other: to }],
    incoming: [{ relation: id, kind: relation.kind, other: from }],
  };
}

type Guard = (body: () => Promise<CallToolResult>) => Promise<CallToolResult>;

/** Registers the viewer resource and the tools around it on `server`. */
export function registerDiagramApp(server: McpServer, workspace: Workspace, guarded: Guard): void {
  registerAppResource(
    server,
    'Diagram viewer',
    VIEWER_URI,
    {
      description: 'Interactive viewer that show_diagram displays in the conversation.',
      mimeType: RESOURCE_MIME_TYPE,
    },
    async () => ({
      contents: [{ uri: VIEWER_URI, mimeType: RESOURCE_MIME_TYPE, text: appHtml() }],
    }),
  );

  const pathArg = z
    .string()
    .describe('Path of the *.diagram.yaml file, relative to the workspace root.');
  const showArgs = {
    path: pathArg,
    step: z.number().int().min(1).optional().describe('Start on this step of the story (from 1).'),
    theme: z.enum(['light', 'dark']).optional().describe("Default: the app's theme."),
    view: z.string().optional().describe('C4 models: the system or container to zoom into.'),
  };

  registerAppTool(
    server,
    'show_diagram',
    {
      title: 'Show diagram',
      description:
        'Show a diagram to the user as a live view in the conversation: they can pan, zoom, ' +
        'step through its story and click an element to ask about it. Use it when the user wants ' +
        'to see or explore a diagram; use render_png when you need to look at it yourself.',
      inputSchema: showArgs,
      _meta: { ui: { resourceUri: VIEWER_URI } },
    },
    async ({ path, step, theme, view }) =>
      guarded(async () => {
        const { doc, issues } = await loadDiagram(workspace.resolve(path));
        const target: ShowTarget = {
          path,
          ...(step !== undefined ? { step } : {}),
          ...(theme ? { theme } : {}),
          ...(view ? { view } : {}),
        };
        const steps = doc.steps?.length ?? 0;
        return {
          content: [
            {
              type: 'text',
              text:
                `Showing "${doc.title}" (${path}) to the user: ${doc.elements.length} elements, ` +
                `${doc.relations.length} relations${steps ? `, ${steps} steps` : ''}` +
                `${issues.length ? `, ${issues.length} problems` : ''}.`,
            },
          ],
          structuredContent: { ...target },
        };
      }),
  );

  registerAppTool(
    server,
    'get_diagram_view',
    {
      title: 'Diagram view data',
      description: 'The diagram pre-rendered for the viewer (used by the show_diagram view).',
      inputSchema: showArgs,
      _meta: { ui: { resourceUri: VIEWER_URI, visibility: ['app'] } },
    },
    async ({ path, theme, view }) =>
      guarded(async () => {
        const { doc } = await loadDiagram(workspace.resolve(path));
        const data = await viewerData(doc, {
          ...(theme ? { theme } : {}),
          ...(view ? { view } : {}),
        });
        return {
          content: [{ type: 'text', text: `Viewer data for ${path}.` }],
          structuredContent: { ...data },
        };
      }),
  );

  registerAppTool(
    server,
    'explain_element',
    {
      title: 'Explain element',
      description:
        'What one element or relation of a diagram is: its kind, description and what it ' +
        'connects to. The diagram view calls it when the user clicks something.',
      inputSchema: { path: pathArg, id: z.string().describe('Element or relation id.') },
      _meta: { ui: { resourceUri: VIEWER_URI } },
    },
    async ({ path, id }) =>
      guarded(async () => {
        const { doc } = await loadDiagram(workspace.resolve(path));
        const details = elementDetails(doc, path, id);
        return {
          content: [{ type: 'text', text: JSON.stringify(details, null, 2) }],
          structuredContent: { ...details },
        };
      }),
  );
}
