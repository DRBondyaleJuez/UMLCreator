/**
 * /embed?src=<address of a .diagram.yaml>: the diagram alone, filling the frame, for iframes.
 *
 * Query: `theme` (auto, light, dark), `step` (from 1), `controls=0` to hide the toolbar, `view`
 * (C4). The page tells its parent window what happens with postMessage, and listens for
 * `{ type: 'diagram-view:set-step', step }` (step from 0, or null for the whole diagram):
 *
 *   { type: 'diagram-view:ready', title, steps }
 *   { type: 'diagram-view:step', step, steps }
 *   { type: 'diagram-view:error', message }
 */
import {
  LoadError,
  loadDiagram,
  showDiagram,
  showError,
  showLoading,
} from '@diagram/embed/browser';
import type { ViewerHandle } from '@diagram/embed';
import './site.css';

const params = new URLSearchParams(location.search);
const root = document.getElementById('viewer')!;
const framed = window.parent !== window;
const tell = (message: Record<string, unknown>) => {
  // Only the step number, title and errors are sent, so any parent may listen.
  if (framed) window.parent.postMessage(message, '*');
};

let viewer: ViewerHandle | null = null;
window.addEventListener('message', (event) => {
  const message = event.data as { type?: unknown; step?: unknown } | null;
  if (!viewer || message?.type !== 'diagram-view:set-step') return;
  if (message.step === null || typeof message.step === 'number') viewer.setStep(message.step);
});

async function start() {
  const src = params.get('src');
  showLoading(root);
  try {
    if (!src) {
      throw new LoadError(
        'No diagram given.',
        'Add ?src= with the https:// address of a .diagram.yaml file.',
      );
    }
    const loaded = await loadDiagram(src, location.href);
    const theme = params.get('theme');
    const step = Number(params.get('step'));
    const view = params.get('view');
    const steps = loaded.doc.steps?.length ?? 0;
    const shown = await showDiagram(root, loaded, {
      controls: params.get('controls') !== '0',
      // Inside another page, scrolling over the frame scrolls the page; Ctrl/⌘ + wheel zooms.
      wheel: framed ? 'modifier' : 'always',
      step: Number.isInteger(step) && step >= 1 ? step - 1 : null,
      onStep: (current) => tell({ type: 'diagram-view:step', step: current, steps }),
      ...(theme === 'light' || theme === 'dark' || theme === 'auto' ? { theme } : {}),
      ...(view ? { view } : {}),
    });
    viewer = shown.viewer;
    document.title = `${shown.doc.title} · Diagram Studio`;
    tell({ type: 'diagram-view:ready', title: shown.doc.title, steps });
  } catch (error) {
    showError(root, error);
    tell({
      type: 'diagram-view:error',
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

void start();
