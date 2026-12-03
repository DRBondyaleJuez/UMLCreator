/**
 * Arranging on the canvas: delete, duplicate, align, re-layout, and alignment guides while
 * dragging. Each returns edit operations (or guide lines); nothing here changes the document.
 */
import type { DiagramDocument, Operation } from '@diagram/core';
import type { Rect } from '@diagram/layout';
import { takenIds, uniqueId } from './create.js';

/** Removes the selected items. Relations of removed elements go with them (core cascades). */
export function deleteOps(doc: DiagramDocument, ids: readonly string[]): Operation[] {
  const chosen = new Set(ids);
  const elements = doc.elements.filter((e) => chosen.has(e.id));
  const gone = new Set(elements.map((e) => e.id));
  const relations = doc.relations.filter(
    (r) => chosen.has(r.id) && !gone.has(r.from) && !gone.has(r.to),
  );
  return [
    ...relations.map((r): Operation => ({ op: 'removeRelation', id: r.id })),
    ...elements.map((e): Operation => ({ op: 'removeElement', id: e.id })),
  ];
}

/**
 * Copies the selected elements, offset down and right, plus the relations between them.
 * Returns the operations and the new ids (to select them).
 */
export function duplicateOps(
  doc: DiagramDocument,
  ids: readonly string[],
  rects: Readonly<Record<string, Rect>>,
  offset = 24,
): { ops: Operation[]; ids: string[] } {
  const taken = takenIds(doc);
  const copies = new Map<string, string>();
  const ops: Operation[] = [];
  for (const element of doc.elements) {
    if (!ids.includes(element.id)) continue;
    const id = uniqueId(`${element.id}-copy`, taken);
    taken.add(id);
    copies.set(element.id, id);
    ops.push({ op: 'addElement', element: { ...element, id } });
    const rect = rects[element.id];
    if (rect) ops.push({ op: 'pin', id, x: rect.x + offset, y: rect.y + offset });
  }
  for (const relation of doc.relations) {
    const from = copies.get(relation.from);
    const to = copies.get(relation.to);
    if (!from || !to) continue;
    const id = uniqueId(`${relation.id}-copy`, taken);
    taken.add(id);
    ops.push({ op: 'addRelation', relation: { ...relation, id, from, to } });
  }
  return { ops, ids: [...copies.values()] };
}

export type AlignEdge = 'left' | 'right' | 'top' | 'bottom' | 'center' | 'middle';

/** Pins the selected elements so their chosen edge (or centre) lines up with the first one's. */
export function alignOps(
  ids: readonly string[],
  rects: Readonly<Record<string, Rect>>,
  edge: AlignEdge,
): Operation[] {
  const chosen = ids.map((id) => [id, rects[id]] as const).filter(([, r]) => r) as [string, Rect][];
  if (chosen.length < 2) return [];
  const xs = chosen.map(([, r]) => r);
  const target = {
    left: Math.min(...xs.map((r) => r.x)),
    right: Math.max(...xs.map((r) => r.x + r.width)),
    top: Math.min(...xs.map((r) => r.y)),
    bottom: Math.max(...xs.map((r) => r.y + r.height)),
    center: chosen[0]![1].x + chosen[0]![1].width / 2,
    middle: chosen[0]![1].y + chosen[0]![1].height / 2,
  }[edge];
  return chosen.map(([id, r]): Operation => {
    const x = {
      left: target,
      right: target - r.width,
      center: target - r.width / 2,
    }[edge as 'left' | 'right' | 'center'];
    const y = {
      top: target,
      bottom: target - r.height,
      middle: target - r.height / 2,
    }[edge as 'top' | 'bottom' | 'middle'];
    return { op: 'pin', id, x: Math.round(x ?? r.x), y: Math.round(y ?? r.y) };
  });
}

/** Clears every hand-placed position, so auto-layout places everything again. */
export function relayoutOps(doc: DiagramDocument): Operation[] {
  return Object.keys(doc.layout?.pinned ?? {})
    .filter((id) => doc.elements.some((e) => e.id === id))
    .map((id): Operation => ({ op: 'unpin', id }));
}

/** Pins for elements dropped after a drag, rounded to whole pixels. */
export function dropOps(moved: readonly { id: string; x: number; y: number }[]): Operation[] {
  return moved
    .filter(({ x, y }) => Number.isFinite(x) && Number.isFinite(y))
    .map(({ id, x, y }): Operation => ({ op: 'pin', id, x: Math.round(x), y: Math.round(y) }));
}

export interface Guide {
  /** A vertical guide at x, or a horizontal one at y, spanning from..to. */
  axis: 'x' | 'y';
  at: number;
  from: number;
  to: number;
}

/**
 * Alignment guides for a box being dragged: when one of its edges or its centre comes within
 * `threshold` of another box's, it snaps there and a guide line is shown.
 */
export function snapToGuides(
  moving: Rect,
  others: readonly Rect[],
  threshold = 6,
): { x: number; y: number; guides: Guide[] } {
  const xLines = (r: Rect) => [r.x, r.x + r.width / 2, r.x + r.width];
  const yLines = (r: Rect) => [r.y, r.y + r.height / 2, r.y + r.height];
  let best: { dx?: number; dy?: number; gx?: Guide; gy?: Guide } = {};
  for (const other of others) {
    for (const mine of xLines(moving)) {
      for (const theirs of xLines(other)) {
        const d = theirs - mine;
        if (
          Math.abs(d) <= threshold &&
          (best.dx === undefined || Math.abs(d) < Math.abs(best.dx))
        ) {
          const top = Math.min(moving.y, other.y);
          const bottom = Math.max(moving.y + moving.height, other.y + other.height);
          best = { ...best, dx: d, gx: { axis: 'x', at: theirs, from: top, to: bottom } };
        }
      }
    }
    for (const mine of yLines(moving)) {
      for (const theirs of yLines(other)) {
        const d = theirs - mine;
        if (
          Math.abs(d) <= threshold &&
          (best.dy === undefined || Math.abs(d) < Math.abs(best.dy))
        ) {
          const left = Math.min(moving.x, other.x);
          const right = Math.max(moving.x + moving.width, other.x + other.width);
          best = { ...best, dy: d, gy: { axis: 'y', at: theirs, from: left, to: right } };
        }
      }
    }
  }
  return {
    x: moving.x + (best.dx ?? 0),
    y: moving.y + (best.dy ?? 0),
    guides: [best.gx, best.gy].filter((g): g is Guide => g !== undefined),
  };
}
