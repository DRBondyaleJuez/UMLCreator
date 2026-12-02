import { renderDiagram } from '@diagram/render';
import { useEffect, useState } from 'react';
import { useColorScheme } from '../useColorScheme.js';
import { useStudio } from '../store.js';

/** Read-only picture of the diagram, drawn by the same renderer as exports. */
export function CanvasPreview() {
  const doc = useStudio((s) => s.doc);
  const backend = useStudio((s) => s.backend);
  const scheme = useColorScheme();
  const [svg, setSvg] = useState('');

  useEffect(() => {
    let current = true;
    if (!doc) {
      setSvg('');
      return;
    }
    renderDiagram(doc, { theme: scheme }).then((markup) => {
      if (current) setSvg(markup);
    });
    return () => {
      current = false;
    };
  }, [doc, scheme]);

  if (!backend) {
    return (
      <div className="empty">
        <p>
          Open a folder with <code>*.diagram.yaml</code> files, open single files, or start from the
          examples.
        </p>
      </div>
    );
  }
  if (!doc) return <div className="empty">Pick a diagram from the list.</div>;
  return <div className="canvas-preview" dangerouslySetInnerHTML={{ __html: svg }} />;
}
