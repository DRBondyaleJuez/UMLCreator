import { SCHEMA_VERSION } from '@diagram/core';

/** Placeholder: the window title, showing which file-format version the studio reads. */
export function studioTitle(): string {
  return `Diagram Studio (format v${SCHEMA_VERSION})`;
}
