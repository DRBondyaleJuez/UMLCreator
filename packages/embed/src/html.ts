/**
 * Interactive HTML export: one file with the diagram drawn in both themes, its steps, its source
 * and the viewer script inlined, so it opens from disk with no server and no network.
 * Pure (no Node or DOM APIs): the CLI and the studio both use it.
 */
import { c4View, stepStates, writeDiagram, type DiagramDocument } from '@diagram/core';
import { escapeXml, renderDiagram, stepClasses } from '@diagram/render';
import { viewerCss } from './viewerCss.js';
import type { ViewerData, ViewerStep, ViewerTheme, ViewerTip } from './viewerData.js';
import { VIEWER_RUNTIME } from './viewerRuntime.generated.js';

export interface ViewerDataOptions {
  /** Starting theme. Default: the file's `style.theme`, else the reader's system setting. */
  theme?: ViewerTheme | 'auto';
  /** The file's text, offered by "Download source". Default: the document written out. */
  source?: string;
  /** Name for the downloaded source. Default: `<id>.diagram.yaml`. */
  fileName?: string;
  /** C4 models: the system or container to show; the top level when unset. */
  view?: string;
  /** Draw the legend. Default: the file's `style.legend`. */
  legend?: boolean;
}

export interface HtmlExportOptions extends ViewerDataOptions {
  /** Step to open on (0-based); the whole diagram when unset. */
  step?: number;
}

/** Everything the viewer shows, rendered ahead of time. */
export async function viewerData(
  doc: DiagramDocument,
  options: ViewerDataOptions = {},
): Promise<ViewerData> {
  const shown = doc.type === 'c4' ? c4View(doc, options.view) : doc;
  const render = (theme: ViewerTheme) =>
    renderDiagram(doc, {
      theme,
      ...(options.view ? { view: options.view } : {}),
      ...(options.legend !== undefined ? { legend: options.legend } : {}),
    });
  const [light, dark] = await Promise.all([render('light'), render('dark')]);

  const ids = [...shown.elements.map((e) => e.id), ...shown.relations.map((r) => r.id)];
  const steps: ViewerStep[] = stepStates(shown).map((state) => {
    const classes: Record<string, string> = {};
    for (const id of ids) {
      const list = stepClasses(id, state);
      if (list.length > 0) classes[id] = list.join(' ');
    }
    return {
      ...(state.note ? { note: state.note } : {}),
      hidden: ids.filter((id) => !state.visible.has(id)),
      classes,
    };
  });

  const tips: Record<string, ViewerTip> = {};
  for (const element of shown.elements) {
    if (!('description' in element) || !element.description) continue;
    const name = 'name' in element && element.name ? element.name : element.id;
    tips[element.id] = { name, kind: element.kind, description: element.description };
  }
  for (const relation of shown.relations) {
    if (!('description' in relation) || !relation.description) continue;
    const name = ('label' in relation && relation.label) || `${relation.from} → ${relation.to}`;
    tips[relation.id] = { name, kind: relation.kind, description: relation.description };
  }

  const fileTheme = doc.style?.theme;
  return {
    title: doc.title,
    fileName: options.fileName ?? `${doc.id}.diagram.yaml`,
    source: options.source ?? writeDiagram(doc),
    theme: options.theme ?? (fileTheme === 'dark' || fileTheme === 'light' ? fileTheme : 'auto'),
    svg: { light, dark },
    steps,
    tips,
  };
}

/** JSON that is safe inside a `<script>` element: no `</script>` or `<!--` can appear. */
export function scriptJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

/** The whole HTML page. */
export async function exportHtml(
  doc: DiagramDocument,
  options: HtmlExportOptions = {},
): Promise<string> {
  const data = await viewerData(doc, options);
  const start = options.step === undefined ? '' : `, { step: ${options.step} }`;
  return [
    '<!doctype html>',
    '<html>',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="generator" content="Diagram Studio">',
    `<title>${escapeXml(doc.title)}</title>`,
    '<style>',
    'html,body{margin:0;height:100%}',
    '#ds-viewer{height:100%}',
    viewerCss(),
    '</style>',
    '</head>',
    '<body>',
    `<div id="ds-viewer"></div>`,
    `<script type="application/json" id="ds-data">${scriptJson(data)}</script>`,
    '<script type="module">',
    VIEWER_RUNTIME,
    "const data = JSON.parse(document.getElementById('ds-data').textContent);",
    `mountViewer(document.getElementById('ds-viewer'), data${start}).fit();`,
    "document.getElementById('ds-viewer').focus();",
    '</script>',
    '</body>',
    '</html>',
    '',
  ].join('\n');
}
