/**
 * /view?src=<address of a .diagram.yaml>: the read-only viewer on a page of its own, with the
 * toolbar, for sharing a link to any diagram on the web (raw GitHub URLs included).
 * Query: `theme`, `step` (from 1) and `view` (C4), as on /embed.
 */
import {
  LoadError,
  loadDiagram,
  showDiagram,
  showError,
  showLoading,
} from '@diagram/embed/browser';
import './site.css';

const params = new URLSearchParams(location.search);
const root = document.getElementById('viewer')!;
const title = document.getElementById('title')!;
const sourceLink = document.getElementById('source') as HTMLAnchorElement;

async function start() {
  const src = params.get('src');
  showLoading(root);
  try {
    if (!src) {
      throw new LoadError(
        'No diagram given.',
        'Add ?src= with the https:// address of a .diagram.yaml file, or pick one from the gallery.',
      );
    }
    const loaded = await loadDiagram(src, location.href);
    const theme = params.get('theme');
    const step = Number(params.get('step'));
    const view = params.get('view');
    const shown = await showDiagram(root, loaded, {
      controls: true,
      download: true,
      step: Number.isInteger(step) && step >= 1 ? step - 1 : null,
      ...(theme === 'light' || theme === 'dark' || theme === 'auto' ? { theme } : {}),
      ...(view ? { view } : {}),
    });
    title.textContent = shown.doc.title;
    document.title = `${shown.doc.title} · Diagram Studio`;
    if (loaded.url) {
      sourceLink.href = loaded.url.href;
      sourceLink.hidden = false;
    }
    root.focus();
  } catch (error) {
    showError(root, error);
  }
}

void start();
