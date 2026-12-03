/**
 * C4 views. A C4 file is one model at three zoom levels: people and software systems; the
 * containers (apps, services, databases) inside a system; the components inside a container.
 * A view shows one level: the boxes at that level, and every relation moved up to the boxes you
 * can see ("the web app calls the payment component" becomes "the shop uses the bank").
 *
 * Views are a way of looking at the model, never a change to it, so they are not saved.
 */
import type { DiagramDocument, DiagramElement, DiagramRelation } from './schema.js';

/** The kind a view gives the box you zoomed into: drawn as a boundary around its contents. */
export const C4_BOUNDARY_KIND = 'boundary';

function parentOf(element: DiagramElement | undefined): string | undefined {
  return element && 'parent' in element ? element.parent : undefined;
}

/** Ids from `id` up to the top: the element, its container, its system. */
function chain(byId: Map<string, DiagramElement>, id: string): string[] {
  const ids: string[] = [];
  let current: string | undefined = id;
  while (current && !ids.includes(current)) {
    ids.push(current);
    current = parentOf(byId.get(current));
  }
  return ids;
}

/** Elements that can be zoomed into: those with something inside. */
export function c4Zoomable(doc: DiagramDocument): string[] {
  const parents = new Set(doc.elements.map((e) => parentOf(e)).filter(Boolean));
  return doc.elements.filter((e) => parents.has(e.id)).map((e) => e.id);
}

/**
 * The view of a C4 model zoomed into `focus` (a system or a container), or the top level when
 * `focus` is undefined. Other diagram types are returned unchanged.
 */
export function c4View(doc: DiagramDocument, focus?: string): DiagramDocument {
  if (doc.type !== 'c4') return doc;
  const elements: DiagramElement[] = doc.elements;
  const byId = new Map(elements.map((e) => [e.id, e]));
  const target = focus ? byId.get(focus) : undefined;

  // What can be seen: the focus's contents, the focus itself (as a boundary), and the
  // neighbours of the focus and of each of its ancestors at their own level.
  const visible = new Set<string>();
  const childrenOf = (id: string | undefined) =>
    elements.filter((e) => parentOf(e) === id).map((e) => e.id);
  if (target) {
    for (const id of childrenOf(target.id)) visible.add(id);
    const ancestors = chain(byId, target.id);
    for (const ancestor of ancestors) {
      for (const id of childrenOf(parentOf(byId.get(ancestor)))) visible.add(id);
    }
    // The focus is drawn as a boundary, and what contains it is out of view.
    for (const ancestor of ancestors) visible.delete(ancestor);
  } else {
    for (const id of childrenOf(undefined)) visible.add(id);
  }

  // Each end of a relation is shown as the nearest visible box above it.
  const shownAs = (id: string) => chain(byId, id).find((candidate) => visible.has(candidate));
  const inside = new Set(target ? childrenOf(target.id) : visible);
  const seen = new Set<string>();
  const relations: DiagramRelation[] = [];
  for (const relation of doc.relations as DiagramRelation[]) {
    const from = shownAs(relation.from);
    const to = shownAs(relation.to);
    if (!from || !to || from === to) continue;
    const key = `${from}|${to}`;
    if (seen.has(key)) continue;
    seen.add(key);
    relations.push({ ...relation, from, to });
  }

  // Outside the focus, keep only boxes that something inside it talks to.
  const connected = new Set(relations.flatMap((r) => [r.from, r.to]));
  const keep = (id: string) =>
    inside.has(id) ||
    (connected.has(id) &&
      relations.some(
        (r) => (r.from === id && inside.has(r.to)) || (r.to === id && inside.has(r.from)),
      ));
  const shown = elements
    .filter((e) => visible.has(e.id) && keep(e.id))
    .map((e): DiagramElement => {
      const parent = parentOf(e);
      if (target && parent === target.id) return e;
      const { parent: _dropped, ...rest } = e as DiagramElement & { parent?: string };
      return rest as DiagramElement;
    });
  if (target) {
    const { parent: _dropped, ...rest } = target as DiagramElement & { parent?: string };
    shown.unshift({ ...rest, kind: C4_BOUNDARY_KIND } as unknown as DiagramElement);
  }
  const ids = new Set(shown.map((e) => e.id));
  return {
    ...doc,
    elements: shown,
    relations: relations.filter((r) => ids.has(r.from) && ids.has(r.to)),
  } as DiagramDocument;
}
