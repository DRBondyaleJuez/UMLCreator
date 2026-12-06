/**
 * `<diagram-view>`: a web component that shows a `.diagram.yaml` file in any page.
 *
 *   <diagram-view src="https://…/tienda.diagram.yaml" theme="auto" steps controls></diagram-view>
 *
 * - `src`: the file's address (https, or on the same site). Without it, the YAML can be written
 *   inside: `<script type="text/yaml">…</script>`.
 * - `theme`: `auto` (default; follows the reader's system), `light` or `dark`.
 * - `steps`: open on the first step of the story instead of the whole diagram.
 * - `step="2"`: open on that step (from 1).
 * - `controls`: show the toolbar (zoom, steps, theme, download).
 * - `view`: C4 models, the system or container to show.
 *
 * Styles live in a Shadow DOM, so the page's CSS and the diagram's never mix. Size it with CSS
 * (`height` defaults to 400px). Events: `diagram-load` ({ title, steps }), `diagram-step`
 * ({ step, steps }, step from 0 or null for the whole diagram) and `diagram-error` ({ message }).
 */
import { viewerCss } from '../src/viewerCss.js';
import type { ViewerHandle, ViewerTheme } from '../src/viewerData.js';
import {
  dedent,
  LoadError,
  loadDiagram,
  parseDiagram,
  showDiagram,
  showError,
  showLoading,
  type LoadedDiagram,
} from './load.js';

const HOST_CSS = [
  ':host{display:block;position:relative;height:400px;border:1px solid #cbd5e1;' +
    'border-radius:6px;overflow:hidden}',
  ':host([hidden]){display:none}',
  // The wrapper's class changes with its state (viewer, loading, error), so select it by place.
  ':host > div{height:100%}',
].join('\n');

function themeOf(value: string | null): ViewerTheme | 'auto' | undefined {
  return value === 'light' || value === 'dark' || value === 'auto' ? value : undefined;
}

export class DiagramViewElement extends HTMLElement {
  static observedAttributes = ['src', 'theme', 'steps', 'step', 'controls', 'view'];

  #root: HTMLDivElement;
  #viewer: ViewerHandle | null = null;
  #ticket = 0;
  #scheduled = false;

  constructor() {
    super();
    const shadow = this.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = `${HOST_CSS}\n${viewerCss()}`;
    this.#root = document.createElement('div');
    shadow.append(style, this.#root);
  }

  connectedCallback() {
    this.#schedule();
  }

  attributeChangedCallback() {
    if (this.isConnected) this.#schedule();
  }

  disconnectedCallback() {
    this.#viewer?.destroy();
    this.#viewer = null;
  }

  /** The step shown (from 0), or null for the whole diagram. */
  get step(): number | null {
    return this.#viewer?.step ?? null;
  }

  set step(value: number | null) {
    this.#viewer?.setStep(value);
  }

  /** Attribute changes in the same moment trigger one reload, not one each. */
  #schedule() {
    if (this.#scheduled) return;
    this.#scheduled = true;
    queueMicrotask(() => {
      this.#scheduled = false;
      void this.#load();
    });
  }

  async #load() {
    const ticket = ++this.#ticket;
    this.#viewer?.destroy();
    this.#viewer = null;
    showLoading(this.#root);
    try {
      const loaded = await this.#source();
      const theme = themeOf(this.getAttribute('theme'));
      const view = this.getAttribute('view');
      const stepAttribute = Number(this.getAttribute('step'));
      const shown = await showDiagram(this.#root, loaded, {
        controls: this.hasAttribute('controls'),
        download: this.hasAttribute('controls'),
        // A diagram inside a long page must not trap scrolling: zoom needs Ctrl or ⌘.
        wheel: 'modifier',
        step:
          Number.isInteger(stepAttribute) && stepAttribute >= 1
            ? stepAttribute - 1
            : this.hasAttribute('steps') && (loaded.doc.steps?.length ?? 0) > 0
              ? 0
              : null,
        onStep: (step) =>
          this.#emit('diagram-step', { step, steps: loaded.doc.steps?.length ?? 0 }),
        ...(theme ? { theme } : {}),
        ...(view ? { view } : {}),
      });
      // A newer load started meanwhile (src changed): it owns the view now.
      if (ticket !== this.#ticket) return shown.viewer.destroy();
      this.#viewer = shown.viewer;
      this.#emit('diagram-load', { title: shown.doc.title, steps: shown.data.steps.length });
    } catch (error) {
      if (ticket !== this.#ticket) return;
      showError(this.#root, error);
      this.#emit('diagram-error', {
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  async #source(): Promise<LoadedDiagram> {
    const src = this.getAttribute('src');
    if (src) return loadDiagram(src, document.baseURI);
    const inline = this.querySelector('script[type="text/yaml"], script[type="application/yaml"]');
    if (!inline?.textContent?.trim()) {
      throw new LoadError(
        'No diagram to show.',
        'Set src="…" to a .diagram.yaml file, or put the YAML inside <script type="text/yaml">.',
      );
    }
    const text = dedent(inline.textContent);
    const doc = parseDiagram(text);
    return { doc, text, fileName: `${doc.id}.diagram.yaml` };
  }

  #emit(type: string, detail: unknown) {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }
}

/** Registers `<diagram-view>` (once, so loading the script twice is harmless). */
export function defineDiagramView(tag = 'diagram-view') {
  if (!customElements.get(tag)) customElements.define(tag, class extends DiagramViewElement {});
}
