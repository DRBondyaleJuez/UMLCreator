/**
 * Creating things on the canvas: new elements from the palette, new relations by dragging between
 * elements. Each returns the edit operations to apply; nothing here changes the document.
 */
import {
  DIAGRAM_TYPES,
  parsePath,
  slugify,
  type DiagramDocument,
  type Issue,
  type Operation,
} from '@diagram/core';
import { elementVisual, relationVisual } from '@diagram/render';

/** `base`, or `base-2`, `base-3`... whichever is not taken yet. */
export function uniqueId(base: string, taken: ReadonlySet<string>): string {
  const root = slugify(base) || 'item';
  if (!taken.has(root)) return root;
  for (let n = 2; ; n++) if (!taken.has(`${root}-${n}`)) return `${root}-${n}`;
}

export function takenIds(doc: DiagramDocument): Set<string> {
  return new Set([...doc.elements.map((e) => e.id), ...doc.relations.map((r) => r.id)]);
}

/**
 * Operations that add an element of `kind` with its top-left corner pinned at (x, y), or, inside
 * the container `parent`, placed by the layout.
 */
export function newElementOps(
  doc: DiagramDocument,
  kind: string,
  at: { x: number; y: number },
  parent?: string,
): { id: string; ops: Operation[] } {
  const name = elementVisual(doc.type, kind).label;
  const id = uniqueId(name, takenIds(doc));
  return {
    id,
    ops: [
      { op: 'addElement', element: { id, kind, name, ...(parent ? { parent } : {}) } },
      // Inside a container the layout places it, so it stays inside; elsewhere it stays put.
      ...(parent ? [] : [{ op: 'pin' as const, id, x: Math.round(at.x), y: Math.round(at.y) }]),
    ],
  };
}

/** Relation kinds of this diagram type allowed from one element to another, in schema order. */
export function allowedRelationKinds(doc: DiagramDocument, from: string, to: string): string[] {
  const info = DIAGRAM_TYPES[doc.type];
  const fromKind = doc.elements.find((e) => e.id === from)?.kind;
  const toKind = doc.elements.find((e) => e.id === to)?.kind;
  if (!fromKind || !toKind) return [];
  return info.relationKinds.filter((kind) => info.checkConnection(kind, fromKind, toKind) === null);
}

export function relationLabel(doc: DiagramDocument, kind: string): string {
  return relationVisual(doc.type, kind).label;
}

/** Operations that add a relation of `kind` from one element to another. */
export function newRelationOps(
  doc: DiagramDocument,
  kind: string,
  from: string,
  to: string,
): { id: string; ops: Operation[] } {
  const id = uniqueId(`${from}-${to}`, takenIds(doc));
  return { id, ops: [{ op: 'addRelation', relation: { id, kind, from, to } }] };
}

/**
 * Which element or relation each issue is about, found from the issue's path
 * (`elements[2].name` → the third element's id; `layout.pinned.x` → `x`).
 */
export function issuesByItem(doc: DiagramDocument, issues: readonly Issue[]): Map<string, Issue[]> {
  const byId = new Map<string, Issue[]>();
  for (const issue of issues) {
    const path = parsePath(issue.path);
    let id: string | undefined;
    if ((path[0] === 'elements' || path[0] === 'relations') && typeof path[1] === 'number') {
      id = doc[path[0]][path[1]]?.id;
    } else if (path[0] === 'layout' && path[1] === 'pinned' && typeof path[2] === 'string') {
      id = path[2];
    }
    if (id) byId.set(id, [...(byId.get(id) ?? []), issue]);
  }
  return byId;
}
