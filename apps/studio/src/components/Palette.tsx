import { DIAGRAM_TYPES } from '@diagram/core';
import { elementVisual } from '@diagram/render';
import { useStudio } from '../store.js';

/** MIME type used while dragging a kind from the palette onto the canvas. */
export const PALETTE_MIME = 'application/x-diagram-kind';

/** Element kinds of the open diagram's type; drag one onto the canvas, or click to add it. */
export function Palette({ onAdd }: { onAdd: (kind: string) => void }) {
  const type = useStudio((s) => s.doc?.type);
  if (!type) return null;
  return (
    <section className="palette" aria-label="Add elements">
      <h2>Add</h2>
      <ul>
        {DIAGRAM_TYPES[type].elementKinds.map((kind) => (
          <li key={kind}>
            <button
              draggable
              aria-label={`Add ${elementVisual(type, kind).label}`}
              title="Drag onto the canvas, or click to add in the middle"
              onDragStart={(event) => {
                event.dataTransfer.setData(PALETTE_MIME, kind);
                event.dataTransfer.effectAllowed = 'copy';
              }}
              onClick={() => onAdd(kind)}
            >
              <span className={`swatch swatch-${elementVisual(type, kind).shape}`} />
              {elementVisual(type, kind).label}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
