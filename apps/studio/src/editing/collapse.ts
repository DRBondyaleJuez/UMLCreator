/**
 * Collapsing groups on the canvas. Collapsing is a way of *looking* at the diagram, not a change to
 * it, so it never touches the file: the canvas lays out and draws a "view" of the document where
 * the collapsed containers' contents are hidden and lines into them end at the container instead.
 */
import { DIAGRAM_TYPES, type DiagramDocument, type DiagramRelation } from '@diagram/core';

export interface CollapsedView {
  /** The document to lay out and draw. Ids are unchanged, so edits still target the real items. */
  doc: DiagramDocument;
  /** How many elements each collapsed container hides. */
  hiddenCount: Map<string, number>;
}

function parentOf(doc: DiagramDocument, id: string): string | undefined {
  const element = doc.elements.find((e) => e.id === id);
  return element && 'parent' in element ? element.parent : undefined;
}

/** The outermost collapsed container an element is inside, if any. */
function collapsedAncestor(
  doc: DiagramDocument,
  id: string,
  collapsed: ReadonlySet<string>,
): string | undefined {
  let found: string | undefined;
  const seen = new Set<string>();
  let current = parentOf(doc, id);
  while (current && !seen.has(current)) {
    seen.add(current);
    if (collapsed.has(current)) found = current;
    current = parentOf(doc, current);
  }
  return found;
}

export function collapseView(doc: DiagramDocument, collapsed: ReadonlySet<string>): CollapsedView {
  const containers = new Set(DIAGRAM_TYPES[doc.type].containerKinds);
  const active = new Set(
    [...collapsed].filter((id) => doc.elements.some((e) => e.id === id && containers.has(e.kind))),
  );
  const hiddenCount = new Map<string, number>();
  if (active.size === 0) return { doc, hiddenCount };

  const shownAs = new Map<string, string>();
  for (const element of doc.elements) {
    const ancestor = collapsedAncestor(doc, element.id, active);
    shownAs.set(element.id, ancestor ?? element.id);
    if (ancestor) hiddenCount.set(ancestor, (hiddenCount.get(ancestor) ?? 0) + 1);
  }
  const elements = doc.elements.filter((e) => shownAs.get(e.id) === e.id);
  const seen = new Set<string>();
  const relations: DiagramRelation[] = [];
  for (const relation of doc.relations as DiagramRelation[]) {
    const from = shownAs.get(relation.from) ?? relation.from;
    const to = shownAs.get(relation.to) ?? relation.to;
    if (from === to && (from !== relation.from || to !== relation.to)) continue; // now internal
    const key = `${relation.kind}|${from}|${to}`;
    if (seen.has(key)) continue; // several lines into one collapsed group become one
    seen.add(key);
    relations.push({ ...relation, from, to });
  }
  return {
    doc: { ...doc, elements, relations } as DiagramDocument,
    hiddenCount,
  };
}
