/**
 * The shortest chain of relations between two elements: what a step's `highlightPath` and the
 * studio's "Trace path" tool light up.
 */
import type { DiagramDocument } from './schema.js';

export interface TracedPath {
  /** Element ids from `from` to `to`, in order. */
  elements: string[];
  /** The relations along the way, in order, and whether each is walked from its `from` end. */
  relations: { id: string; forward: boolean }[];
}

/**
 * Breadth-first search over the relations, which may be walked either way (a reader follows a
 * line in both directions); among equally short paths, ones that follow the arrows win, then
 * the order of the relations in the file, so the answer is always the same.
 */
export function shortestPath(doc: DiagramDocument, from: string, to: string): TracedPath | null {
  const ids = new Set(doc.elements.map((e) => e.id));
  if (!ids.has(from) || !ids.has(to)) return null;
  if (from === to) return { elements: [from], relations: [] };

  // Forward steps are listed before backward ones, so BFS reaches each element along the
  // arrows when it can.
  const neighbours = new Map<string, { next: string; id: string; forward: boolean }[]>();
  const link = (a: string, entry: { next: string; id: string; forward: boolean }) => {
    if (!neighbours.has(a)) neighbours.set(a, []);
    neighbours.get(a)!.push(entry);
  };
  for (const r of doc.relations) link(r.from, { next: r.to, id: r.id, forward: true });
  for (const r of doc.relations) link(r.to, { next: r.from, id: r.id, forward: false });

  const came = new Map<string, { prev: string; id: string; forward: boolean }>();
  const queue = [from];
  const seen = new Set([from]);
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current === to) break;
    for (const { next, id, forward } of neighbours.get(current) ?? []) {
      if (seen.has(next) || !ids.has(next)) continue;
      seen.add(next);
      came.set(next, { prev: current, id, forward });
      queue.push(next);
    }
  }
  if (!came.has(to)) return null;

  const elements = [to];
  const relations: TracedPath['relations'] = [];
  for (let at = to; at !== from; ) {
    const step = came.get(at)!;
    relations.unshift({ id: step.id, forward: step.forward });
    elements.unshift(step.prev);
    at = step.prev;
  }
  return { elements, relations };
}
