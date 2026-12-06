/**
 * A diagram as a Yjs document.
 *
 * Yjs is a library for shared data that several people edit at once: each person has a copy
 * (a `Y.Doc`), edits are exchanged as small updates, and every copy ends in the same state no
 * matter in which order the updates arrive. That is called a CRDT (conflict-free replicated data
 * type). Yjs merges edits to a shared *map* or *list* well, but not whole YAML text (merging
 * characters can leave invalid YAML), so the diagram is split into pieces that can be merged:
 *
 * - `meta`: Y.Map of the document's top-level fields (title, type, style, steps...), one JSON value
 *   per key. `layout.pinned` is not in it.
 * - `pins`: Y.Map from element id to its pinned `{x, y}`, so two people dragging different boxes
 *   never overwrite each other.
 * - `elements` and `relations`: Y.Map from id to a Y.Map of that item's fields. Two people editing
 *   different items, or different fields of one item, both win.
 * - `elementOrder` and `relationOrder`: Y.Array of ids, the document order (drawing order and the
 *   order in the file). Yjs puts two simultaneous insertions in the same order on every copy.
 * - `extra`: the comment above the document, which is not part of the document itself.
 *
 * The document can always be rebuilt with `readFromYDoc`, which validates it with core. Nothing
 * here knows about networks or the UI, so it runs in the browser and in Node.
 */
import {
  DiagramDocumentSchema,
  normalizeDiagram,
  type DiagramDocument,
  type Issue,
} from '@diagram/core';
import * as Y from 'yjs';

/** The origin of changes made by this copy's own user; others' changes have a different origin. */
export const LOCAL_ORIGIN = 'local';

type Json = unknown;
type Plain = Record<string, Json>;

const LIST_FIELDS = ['elements', 'relations'] as const;

/** JSON text with sorted keys, so equal values compare equal whatever their key order. */
export function stableJson(value: Json): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const object = value as Plain;
    return `{${Object.keys(object)
      .filter((key) => object[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableJson(object[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

const clone = <T>(value: T): T =>
  value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);

function parts(ydoc: Y.Doc) {
  return {
    meta: ydoc.getMap<Json>('meta'),
    pins: ydoc.getMap<Json>('pins'),
    extra: ydoc.getMap<Json>('extra'),
    elements: ydoc.getMap<Y.Map<Json>>('elements'),
    relations: ydoc.getMap<Y.Map<Json>>('relations'),
    elementOrder: ydoc.getArray<string>('elementOrder'),
    relationOrder: ydoc.getArray<string>('relationOrder'),
  };
}

/** True while nothing has been written to the document (a room that was never seeded). */
export function isEmptyYDoc(ydoc: Y.Doc): boolean {
  return parts(ydoc).meta.size === 0;
}

/** Makes `target` hold exactly `wanted` (a plain key/value record), touching only what differs. */
function syncRecord(target: Y.Map<Json>, wanted: Plain) {
  for (const key of [...target.keys()]) {
    if (wanted[key] === undefined) target.delete(key);
  }
  for (const [key, value] of Object.entries(wanted)) {
    if (value === undefined) continue;
    if (!target.has(key) || stableJson(target.get(key)) !== stableJson(value)) {
      target.set(key, clone(value));
    }
  }
}

function syncItems(items: Y.Map<Y.Map<Json>>, order: Y.Array<string>, wanted: Plain[]) {
  const ids = wanted.map((item) => String(item.id));
  const keep = new Set(ids);
  for (const id of [...items.keys()]) if (!keep.has(id)) items.delete(id);
  for (const item of wanted) {
    const id = String(item.id);
    let map = items.get(id);
    if (!map) {
      map = new Y.Map<Json>();
      items.set(id, map);
    }
    syncRecord(map, item);
  }

  // Document order: drop ids that are gone or repeated, then insert new ones after their
  // predecessor, so a new item lands next to where it was added.
  let current = order.toArray();
  for (let i = current.length - 1; i >= 0; i--) {
    const id = current[i] as string;
    if (!keep.has(id) || current.indexOf(id) !== i) order.delete(i, 1);
  }
  current = order.toArray();
  const present = new Set(current);
  const surviving = ids.filter((id) => present.has(id));
  if (surviving.some((id, i) => current[i] !== id)) {
    // Existing items were reordered: rewrite the list (rare).
    order.delete(0, order.length);
    order.push(ids);
    return;
  }
  ids.forEach((id, i) => {
    if (present.has(id)) return;
    const before = ids[i - 1];
    const at = before === undefined ? 0 : current.indexOf(before) + 1;
    current.splice(at, 0, id);
    order.insert(at, [id]);
    present.add(id);
  });
}

export interface WriteOptions {
  /** The comment above the document (`# ...`), which readDiagram reports separately. */
  leadingComment?: string | undefined;
  /** Transaction origin; listeners use it to tell their own changes from others'. */
  origin?: unknown;
}

/**
 * Writes `doc` into the Y.Doc in one transaction, changing only what differs from what is there.
 * Returns false (and changes nothing) when the Y.Doc already holds exactly this document.
 */
export function writeToYDoc(
  ydoc: Y.Doc,
  doc: DiagramDocument,
  { leadingComment, origin = LOCAL_ORIGIN }: WriteOptions = {},
): boolean {
  const normalized = normalizeDiagram(doc) as unknown as Plain;
  const p = parts(ydoc);
  let changed = false;
  const onUpdate = () => (changed = true);
  ydoc.on('update', onUpdate);
  try {
    ydoc.transact(() => {
      const meta: Plain = {};
      let pinned: Plain = {};
      for (const [key, value] of Object.entries(normalized)) {
        if ((LIST_FIELDS as readonly string[]).includes(key) || value === undefined) continue;
        if (key === 'layout' && value && typeof value === 'object') {
          const { pinned: pins, ...rest } = value as Plain;
          pinned = (pins as Plain | undefined) ?? {};
          meta.layout = rest;
        } else {
          meta[key] = value;
        }
      }
      syncRecord(p.meta, meta);
      syncRecord(p.pins, pinned);
      if (leadingComment === undefined) p.extra.delete('leadingComment');
      else if (p.extra.get('leadingComment') !== leadingComment) {
        p.extra.set('leadingComment', leadingComment);
      }
      syncItems(p.elements, p.elementOrder, normalized.elements as Plain[]);
      syncItems(p.relations, p.relationOrder, normalized.relations as Plain[]);
    }, origin);
  } finally {
    ydoc.off('update', onUpdate);
  }
  return changed;
}

function readItems(items: Y.Map<Y.Map<Json>>, order: Y.Array<string>): Plain[] {
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const id of order.toArray()) {
    if (items.has(id) && !seen.has(id)) {
      seen.add(id);
      ids.push(id);
    }
  }
  // Items someone added without a place in the list (it can't happen with this code, but a
  // damaged room must still open) go last, in id order, so every copy agrees.
  for (const id of [...items.keys()].sort()) if (!seen.has(id)) ids.push(id);
  return ids.map((id) => {
    const out: Plain = {};
    for (const [key, value] of (items.get(id) as Y.Map<Json>).entries()) out[key] = clone(value);
    return out;
  });
}

export interface YDocRead {
  doc: DiagramDocument | null;
  leadingComment: string | undefined;
  /** Why the content is not a valid document, when `doc` is null. */
  issues: Issue[];
}

/**
 * Rebuilds the diagram from the Y.Doc and validates it. Relations whose ends were deleted by
 * someone else at the same moment, and `parent` links to deleted elements, are dropped: every
 * copy does the same, so they still agree.
 */
export function readFromYDoc(ydoc: Y.Doc): YDocRead {
  const p = parts(ydoc);
  const leadingComment = p.extra.get('leadingComment') as string | undefined;
  if (p.meta.size === 0) return { doc: null, leadingComment, issues: [] };

  const out: Plain = {};
  for (const [key, value] of p.meta.entries()) out[key] = clone(value);
  if (p.pins.size > 0) {
    const pinned: Plain = {};
    for (const key of [...p.pins.keys()].sort()) pinned[key] = clone(p.pins.get(key));
    out.layout = { ...((out.layout as Plain | undefined) ?? {}), pinned };
  }
  const elements = readItems(p.elements, p.elementOrder);
  const known = new Set(elements.map((e) => e.id as string));
  for (const element of elements) {
    if (typeof element.parent === 'string' && !known.has(element.parent)) delete element.parent;
  }
  out.elements = elements;
  out.relations = readItems(p.relations, p.relationOrder).filter(
    (r) => known.has(r.from as string) && known.has(r.to as string),
  );

  const parsed = DiagramDocumentSchema.safeParse(out);
  if (!parsed.success) {
    return {
      doc: null,
      leadingComment,
      issues: parsed.error.issues.map(
        (issue): Issue => ({
          severity: 'error',
          code: 'schema',
          path: issue.path.join('.') || '$',
          message: issue.message,
        }),
      ),
    };
  }
  return { doc: normalizeDiagram(parsed.data), leadingComment, issues: [] };
}
