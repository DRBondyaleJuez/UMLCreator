import { renderDiagram } from '@diagram/render';
import { useEffect, useRef, useState } from 'react';
import { studioStore, useStudio } from '../store.js';
import { downloadText } from '../workspace/backend.js';

/** `diagrams/tienda.diagram.yaml` → `tienda.animated.svg`. */
export function exportName(path: string | null, suffix: 'svg' | 'animated.svg'): string {
  const base = (path ?? 'diagram')
    .split('/')
    .pop()!
    .replace(/(\.diagram)?\.ya?ml$/i, '');
  return `${base}.${suffix}`;
}

/**
 * Toolbar menu that downloads the open diagram as an image: a still SVG, or an animated SVG that
 * plays the steps by itself (the same file `dstudio export --format animated-svg` writes).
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

  const download = async (animated: boolean) => {
    setOpen(false);
    const { doc, path } = studioStore.getState();
    if (!doc) return;
    try {
      const svg = await renderDiagram(doc, animated ? { animate: { interval: 2000 } } : {});
      const name = exportName(path, animated ? 'animated.svg' : 'svg');
      downloadText(name, svg, 'image/svg+xml');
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
          <button role="menuitem" onClick={() => void download(false)}>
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
            onClick={() => void download(true)}
          >
            Animated SVG ({steps} steps)
          </button>
        </div>
      )}
    </span>
  );
}
