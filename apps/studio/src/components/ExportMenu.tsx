import { svgWithSource } from '@diagram/core';
import { exportHtml } from '@diagram/embed';
import { renderDiagram } from '@diagram/render';
import { useEffect, useRef, useState } from 'react';
import { studioStore, useStudio } from '../store.js';
import { downloadText } from '../workspace/backend.js';

/** `diagrams/tienda.diagram.yaml` → `tienda.animated.svg`. */
export function exportName(path: string | null, suffix: ExportKind): string {
  const base = (path ?? 'diagram')
    .split('/')
    .pop()!
    .replace(/(\.diagram)?\.ya?ml$/i, '');
  return `${base}.${suffix}`;
}

type ExportKind = 'diagram.svg' | 'animated.svg' | 'html';

const MIME: Record<ExportKind, string> = {
  'diagram.svg': 'image/svg+xml',
  'animated.svg': 'image/svg+xml',
  html: 'text/html',
};

/**
 * Toolbar menu that downloads the open diagram: a still SVG, an animated SVG that plays the steps
 * by itself, or a self-contained interactive HTML page (the same files `dstudio export` writes).
 */
export function ExportMenu() {
  const hasDoc = useStudio((s) => s.doc !== null);
  const steps = useStudio((s) => s.doc?.steps?.length ?? 0);
  const [open, setOpen] = useState(false);
  const wrapper = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!wrapper.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', onPointer);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onPointer);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const download = async (kind: ExportKind) => {
    setOpen(false);
    const state = studioStore.getState();
    const { doc, path } = state;
    if (!doc) return;
    try {
      const text =
        kind === 'html'
          ? await exportHtml(doc, {
              source: state.text(),
              ...(path ? { fileName: path.split('/').pop()! } : {}),
            })
          : kind === 'animated.svg'
            ? await renderDiagram(doc, { animate: { interval: 2000 } })
            : // The still image carries the file, so dropping it back here restores the diagram.
              svgWithSource(await renderDiagram(doc), state.text());
      const name = exportName(path, kind);
      downloadText(name, text, MIME[kind]);
      studioStore.setState({ message: `Exported ${name}.` });
    } catch (error) {
      studioStore.setState({ message: error instanceof Error ? error.message : String(error) });
    }
  };

  return (
    <span className="export-menu" ref={wrapper}>
      <button
        disabled={!hasDoc}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((on) => !on)}
      >
        Export ▾
      </button>
      {open && (
        <div className="kind-menu" role="menu">
          <button
            role="menuitem"
            title="Carries the diagram file inside: drop it back into the studio to edit it"
            onClick={() => void download('diagram.svg')}
          >
            SVG image
          </button>
          <button
            role="menuitem"
            disabled={steps === 0}
            title={
              steps === 0
                ? 'Add steps first (Source panel → Steps)'
                : `Plays the ${steps} steps, 2 s each, with no script: works on GitHub too`
            }
            onClick={() => void download('animated.svg')}
          >
            Animated SVG ({steps} steps)
          </button>
          <button
            role="menuitem"
            title="One file with zoom, steps, tooltips and the source; opens without a server"
            onClick={() => void download('html')}
          >
            Interactive HTML
          </button>
        </div>
      )}
    </span>
  );
}
