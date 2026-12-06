/**
 * The MCP App view: the page Claude Desktop (or any MCP Apps host) shows in the conversation
 * when `show_diagram` runs. scripts/build-app.ts bundles it, with the ext-apps client, into one
 * script inlined in the ui:// resource (src/appView.generated.ts).
 *
 * The heavy work stays on the server: the view asks the app-only tool `get_diagram_view` for the
 * pre-rendered viewer data, and calls `explain_element` when the reader clicks something.
 */
import { App } from '@modelcontextprotocol/ext-apps';
import type { ViewerData, ViewerHandle } from '../../embed/src/viewerData.js';
import { mountViewer } from '../../embed/browser/viewer.js';
import type { ElementDetails, ShowTarget } from '../src/appProtocol.js';

const root = document.getElementById('viewer')!;
const panel = document.getElementById('details')!;
const app = new App({ name: 'Diagram Studio viewer', version: '1.0.0' });
let viewer: ViewerHandle | null = null;
let target: ShowTarget | null = null;

function message(text: string, error = false) {
  viewer?.destroy();
  viewer = null;
  root.className = error ? 'ds-viewer-error' : 'ds-viewer-loading';
  root.setAttribute('role', error ? 'alert' : 'status');
  root.textContent = text;
}

function textOf(result: { content?: { type: string; text?: string }[] }): string {
  return (result.content ?? []).map((c) => (c.type === 'text' ? (c.text ?? '') : '')).join('\n');
}

function hostTheme(): 'light' | 'dark' | undefined {
  const theme = app.getHostContext()?.theme;
  return theme === 'light' || theme === 'dark' ? theme : undefined;
}

function applyTheme(theme: 'light' | 'dark' | undefined) {
  if (!theme) return;
  document.documentElement.dataset.theme = theme;
  viewer?.setTheme(theme);
}

async function show(next: ShowTarget) {
  target = next;
  panel.hidden = true;
  message('Drawing the diagram…');
  const result = await app.callServerTool({ name: 'get_diagram_view', arguments: { ...next } });
  if (result.isError || !result.structuredContent) {
    message(textOf(result) || 'The diagram could not be drawn.', true);
    return;
  }
  root.removeAttribute('role');
  root.className = '';
  root.textContent = '';
  viewer = mountViewer(root, result.structuredContent as unknown as ViewerData, {
    download: false,
    // The view sits in a conversation: the wheel scrolls it, Ctrl/⌘ + wheel zooms.
    wheel: 'modifier',
    step: next.step ? next.step - 1 : null,
    onSelect: (id) => void explain(id),
  });
  applyTheme(next.theme ?? hostTheme());
  viewer.fit();
}

function item(text: string, tag = 'li') {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

async function explain(id: string) {
  if (!target) return;
  const result = await app.callServerTool({
    name: 'explain_element',
    arguments: { path: target.path, id },
  });
  if (result.isError || !result.structuredContent) return;
  const details = result.structuredContent as unknown as ElementDetails;
  const title = item(details.name, 'h2');
  const kind = item(`${details.kind} · ${details.id}`, 'p');
  kind.className = 'kind';
  const parts: HTMLElement[] = [title, kind];
  if (details.description) parts.push(item(details.description, 'p'));
  const list = document.createElement('ul');
  for (const r of details.outgoing) {
    list.append(item(`→ ${r.other.name}${r.label ? ` (${r.label})` : ''} · ${r.kind}`));
  }
  for (const r of details.incoming) {
    list.append(item(`← ${r.other.name}${r.label ? ` (${r.label})` : ''} · ${r.kind}`));
  }
  if (list.children.length) parts.push(list);

  const ask = document.createElement('button');
  ask.type = 'button';
  ask.textContent = 'Ask Claude about this';
  ask.addEventListener('click', () => {
    void app.sendMessage({
      role: 'user',
      content: [
        {
          type: 'text',
          text: `In the diagram ${details.path}, explain "${details.name}" (${details.is} ${details.id}): what it is and how it relates to the rest.`,
        },
      ],
    });
  });
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'close';
  close.setAttribute('aria-label', 'Close');
  close.textContent = '×';
  close.addEventListener('click', () => (panel.hidden = true));
  const actions = document.createElement('div');
  actions.className = 'actions';
  actions.append(ask);
  panel.replaceChildren(close, ...parts, actions);
  panel.hidden = false;
}

// Handlers go before connect(), so no notification is missed.
app.ontoolresult = (result) => {
  const next = result.structuredContent as ShowTarget | undefined;
  if (next?.path) void show(next);
  else message(textOf(result) || 'Nothing to show.', true);
};
app.onhostcontextchanged = (context) => {
  if (context.theme === 'light' || context.theme === 'dark') applyTheme(context.theme);
};
message('Waiting for the diagram…');
void app.connect();
