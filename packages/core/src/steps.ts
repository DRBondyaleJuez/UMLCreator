/**
 * What a diagram shows at each step of its storyboard. The studio's step player, presentation
 * mode and the animated SVG export all read this, so a step looks the same everywhere.
 *
 * Rules:
 * - An item listed in some step's `show` stays hidden until that step; items no step shows are
 *   context, visible from the start.
 * - `hide` removes an item from that step on (a later `show` brings it back).
 * - An element inside a hidden container is hidden too, and a relation is only drawn while both
 *   of its ends are visible, so steps rarely need to list relations.
 * - `highlight` lasts one step: when it is set, every other visible item is dimmed. A highlighted
 *   relation keeps its two ends lit.
 */
import type { DiagramDocument } from './schema.js';

export interface StepState {
  /** Ids of elements and relations visible in this step. */
  visible: Set<string>;
  /** Ids emphasised in this step; empty when nothing is (then nothing is dimmed). */
  highlighted: Set<string>;
  /** Ids visible now that were not in the step before: they animate in. */
  entering: Set<string>;
  note?: string;
}

function allIds(doc: DiagramDocument): string[] {
  return [...doc.elements.map((e) => e.id), ...doc.relations.map((r) => r.id)];
}

/**
 * The state of each step, in order. Step 0 starts from the context (items no step shows); its
 * `entering` lists what it adds to that.
 */
export function stepStates(doc: DiagramDocument): StepState[] {
  // `listed` is the set of ids switched on so far, before containers and relation ends apply.
  const listed = new Set(contextIds(doc));
  let previous = resolveVisible(doc, listed);
  return (doc.steps ?? []).map((step) => {
    for (const id of step.show ?? []) listed.add(id);
    for (const id of step.hide ?? []) listed.delete(id);
    const visible = resolveVisible(doc, listed);
    const highlighted = new Set((step.highlight ?? []).filter((id) => visible.has(id)));
    // A highlighted relation keeps its two ends lit, so the emphasis reads as one connection.
    for (const relation of doc.relations) {
      if (highlighted.has(relation.id)) highlighted.add(relation.from).add(relation.to);
    }
    const entering = new Set([...visible].filter((id) => !previous.has(id)));
    previous = visible;
    return { visible, highlighted, entering, ...(step.note ? { note: step.note } : {}) };
  });
}

/** Applies the container and relation-end rules to a set of switched-on ids. */
function resolveVisible(doc: DiagramDocument, listed: ReadonlySet<string>): Set<string> {
  const parents = new Map(
    doc.elements.map((e) => [e.id, (e as { parent?: string }).parent] as const),
  );
  const elementVisible = (id: string, seen = new Set<string>()): boolean => {
    if (!listed.has(id) || seen.has(id)) return false;
    seen.add(id);
    const parent = parents.get(id);
    return parent === undefined || !parents.has(parent) || elementVisible(parent, seen);
  };
  const visible = new Set(doc.elements.filter((e) => elementVisible(e.id)).map((e) => e.id));
  for (const relation of doc.relations) {
    if (listed.has(relation.id) && visible.has(relation.from) && visible.has(relation.to)) {
      visible.add(relation.id);
    }
  }
  return visible;
}

/**
 * A new step from a selection, for recording a story one step at a time: selected items that are
 * not on screen yet after step `after`, or that no step introduces yet (context), are shown by
 * the new step; items an earlier step already brought in are highlighted. `after` is -1 for
 * "before the first step".
 */
export function stepFromSelection(
  doc: DiagramDocument,
  selection: readonly string[],
  after: number,
): { show?: string[]; highlight?: string[] } {
  const context = new Set(contextIds(doc));
  const before = stepStates(doc)[after]?.visible ?? resolveVisible(doc, context);
  const alreadyThere = (id: string) => before.has(id) && !context.has(id);
  const show = selection.filter((id) => !alreadyThere(id));
  const highlight = selection.filter(alreadyThere);
  return {
    ...(show.length ? { show } : {}),
    ...(highlight.length ? { highlight } : {}),
  };
}

/** Items no step shows: the context, visible from the start. */
export function contextIds(doc: DiagramDocument): string[] {
  const introduced = new Set((doc.steps ?? []).flatMap((step) => step.show ?? []));
  return allIds(doc).filter((id) => !introduced.has(id));
}
