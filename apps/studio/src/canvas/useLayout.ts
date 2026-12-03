import type { DiagramDocument } from '@diagram/core';
import { layoutDiagram, type LayoutResult } from '@diagram/layout';
import { measureDocument, type Theme } from '@diagram/render';
import { useEffect, useState } from 'react';

/**
 * Positions for the current document, from the same measuring and ELK layout as exports. ELK runs
 * asynchronously; until a new layout arrives, the previous one stays on screen. `fresh` says
 * whether the layout was computed for the current document.
 */
export function useLayout(
  doc: DiagramDocument | null,
  theme: Theme,
): { layout: LayoutResult | null; fresh: boolean } {
  const [layout, setLayout] = useState<{ doc: DiagramDocument; result: LayoutResult } | null>(null);

  useEffect(() => {
    if (!doc) return;
    let current = true;
    layoutDiagram(doc, measureDocument(doc, theme)).then(
      (result) => {
        if (current) setLayout({ doc, result });
      },
      (error: unknown) => console.error('Layout failed', error),
    );
    return () => {
      current = false;
    };
  }, [doc, theme]);

  if (!doc || !layout) return { layout: null, fresh: false };
  return { layout: layout.result, fresh: layout.doc === doc };
}
