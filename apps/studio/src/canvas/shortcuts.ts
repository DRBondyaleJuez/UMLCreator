/**
 * Editing shortcuts (Ctrl means Cmd on macOS):
 *   Ctrl+Z undo · Ctrl+Shift+Z or Ctrl+Y redo · Delete/Backspace delete · Ctrl+D duplicate
 *   Ctrl+A select all · Alt+←/→/↑/↓ align the selection's left/right/top/bottom edges
 */
import type { Rect } from '@diagram/layout';
import { alignOps, deleteOps, duplicateOps, type AlignEdge } from '../editing/arrange.js';
import { studioStore } from '../store.js';

const ALIGN_KEYS: Record<string, AlignEdge> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'top',
  ArrowDown: 'bottom',
};

/** Handles an editing shortcut; returns true when the key was one. */
export function editShortcut(event: KeyboardEvent, rects: () => Record<string, Rect>): boolean {
  const state = studioStore.getState();
  const { doc, selection } = state;
  if (!doc) return false;
  const ctrl = event.ctrlKey || event.metaKey;
  const key = event.key.toLowerCase();

  if (ctrl && key === 'z') {
    if (event.shiftKey) state.redo();
    else state.undo();
    return true;
  }
  if (ctrl && key === 'y') {
    state.redo();
    return true;
  }
  if (!ctrl && !event.altKey && (event.key === 'Delete' || event.key === 'Backspace')) {
    if (selection.length > 0) state.apply(deleteOps(doc, selection));
    return true;
  }
  if (ctrl && key === 'd') {
    const copy = duplicateOps(doc, selection, rects());
    if (copy.ops.length > 0 && state.apply(copy.ops)?.ok) state.select(copy.ids);
    return true;
  }
  if (ctrl && key === 'a') {
    state.select([...doc.elements.map((e) => e.id), ...doc.relations.map((r) => r.id)]);
    return true;
  }
  const edge = ALIGN_KEYS[event.key];
  if (event.altKey && edge) {
    const elements = selection.filter((id) => doc.elements.some((e) => e.id === id));
    if (elements.length >= 2) state.apply(alignOps(elements, rects(), edge));
    return true;
  }
  return false;
}
