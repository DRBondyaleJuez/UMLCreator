import type { DiagramDocument } from '@diagram/core';

/** Ids of elements and relations that are new or different in `after`, in document order. */
export function changedIds(before: DiagramDocument | null, after: DiagramDocument): string[] {
  const previous = new Map<string, string>();
  for (const item of [...(before?.elements ?? []), ...(before?.relations ?? [])]) {
    previous.set(item.id, JSON.stringify(item));
  }
  return [...after.elements, ...after.relations]
    .filter((item) => previous.get(item.id) !== JSON.stringify(item))
    .map((item) => item.id);
}
