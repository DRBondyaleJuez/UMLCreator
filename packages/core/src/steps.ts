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
 *   relation keeps its two ends lit. `highlightPath` highlights the shortest chain of relations
 *   between two elements, and makes it flow from one end to the other.
 * - `flow` and `pulse` animate items for one step, on top of any `animate` set on a relation.
 */
import { shortestPath, type TracedPath } from './paths.js';
import type { AnimationSpeed, DiagramDocument, FlowDirection } from './schema.js';

export interface FlowEffect {
  direction: FlowDirection;
  speed: AnimationSpeed;
}

export interface StepState {
  /** Ids of elements and relations visible in this step. */
  visible: Set<string>;
  /** Ids emphasised in this step; empty when nothing is (then nothing is dimmed). */
  highlighted: Set<string>;
  /** Ids visible now that were not in the step before: they animate in. */
  entering: Set<string>;
  /** Relations whose dashes move in this step, and how. */
  flowing: Map<string, FlowEffect>;
  /** Elements and relations that pulse in this step. */
  pulsing: Set<string>;
  note?: string;
}

export type StepLook = 'hidden' | 'dim' | 'highlight' | 'normal';

/** How an item looks in a step: not there yet, dimmed behind the highlight, emphasised, or plain. */
export function stepLook(id: string, step: StepState | null | undefined): StepLook {
  if (!step) return 'normal';
  if (!step.visible.has(id)) return 'hidden';
  if (step.highlighted.size === 0) return 'normal';
  return step.highlighted.has(id) ? 'highlight' : 'dim';
}

/**
 * Lights up a traced path among the `visible` items: its elements and relations join
 * `highlighted`, and its relations flow from the path's start to its end.
 */
export function addPath(
  doc: DiagramDocument,
  path: TracedPath,
  state: Pick<StepState, 'visible' | 'highlighted' | 'flowing'>,
): void {
  const relations = new Map(doc.relations.map((r) => [r.id, r]));
  for (const id of path.elements) if (state.visible.has(id)) state.highlighted.add(id);
  for (const { id, forward } of path.relations) {
    if (!state.visible.has(id)) continue;
    state.highlighted.add(id);
    const speed = relations.get(id)?.animate?.speed ?? 'normal';
    state.flowing.set(id, { direction: forward ? 'forward' : 'backward', speed });
  }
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
  const relations = new Map(doc.relations.map((r) => [r.id, r]));
  let previous = resolveVisible(doc, listed);
  return (doc.steps ?? []).map((step) => {
    for (const id of step.show ?? []) listed.add(id);
    for (const id of step.hide ?? []) listed.delete(id);
    const visible = resolveVisible(doc, listed);
    const highlighted = new Set((step.highlight ?? []).filter((id) => visible.has(id)));
    const flowing = new Map<string, FlowEffect>();
    for (const id of step.flow ?? []) {
      const relation = relations.get(id);
      if (!relation || !visible.has(id)) continue;
      flowing.set(id, {
        direction: relation.animate?.flow ?? 'forward',
        speed: relation.animate?.speed ?? 'normal',
      });
    }
    const pulsing = new Set((step.pulse ?? []).filter((id) => visible.has(id)));
    const route =
      step.highlightPath && shortestPath(doc, step.highlightPath.from, step.highlightPath.to);
    if (route) addPath(doc, route, { visible, highlighted, flowing });
    // A highlighted relation keeps its two ends lit, so the emphasis reads as one connection.
    for (const relation of doc.relations) {
      if (highlighted.has(relation.id)) highlighted.add(relation.from).add(relation.to);
    }
    const entering = new Set([...visible].filter((id) => !previous.has(id)));
    previous = visible;
    return {
      visible,
      highlighted,
      entering,
      flowing,
      pulsing,
      ...(step.note ? { note: step.note } : {}),
    };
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
