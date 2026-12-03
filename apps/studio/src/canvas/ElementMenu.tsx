import type { Rect } from '@diagram/layout';
import { deleteOps, duplicateOps } from '../editing/arrange.js';
import { studioStore } from '../store.js';

/** Right-click menu for an element. */
export function ElementMenu({
  id,
  x,
  y,
  rects,
  onRename,
  onClose,
}: {
  id: string;
  x: number;
  y: number;
  rects: () => Record<string, Rect>;
  onRename: () => void;
  onClose: () => void;
}) {
  const state = studioStore.getState();
  const doc = state.doc;
  if (!doc) return null;
  const pinned = doc.layout?.pinned?.[id] !== undefined;
  const run = (action: () => void) => () => {
    action();
    onClose();
  };
  return (
    <div className="kind-menu context-menu" style={{ left: x, top: y }} role="menu">
      <button role="menuitem" onClick={run(onRename)}>
        Rename
      </button>
      <button
        role="menuitem"
        onClick={run(() => {
          const copy = duplicateOps(doc, [id], rects());
          if (state.apply(copy.ops)?.ok) state.select(copy.ids);
        })}
      >
        Duplicate <kbd>Ctrl+D</kbd>
      </button>
      <button
        role="menuitem"
        disabled={!pinned}
        title={pinned ? 'Let auto-layout place this element again' : 'Not pinned'}
        onClick={run(() => state.apply([{ op: 'unpin', id }]))}
      >
        Unpin
      </button>
      <button role="menuitem" onClick={run(() => state.apply(deleteOps(doc, [id])))}>
        Delete <kbd>Del</kbd>
      </button>
    </div>
  );
}
