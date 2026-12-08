/**
 * Starting a new diagram from the studio: a blank one of a chosen type, or a copy of a template
 * (one of the bundled examples). These build the document; the store's createFile opens it.
 */
import {
  diagramFromTemplate,
  newDiagram,
  slugify,
  type DiagramDocument,
  type DiagramType,
} from '@diagram/core';

export type Start =
  | { kind: 'blank'; type: DiagramType }
  | { kind: 'template'; doc: DiagramDocument };

/** `Pedidos del día` → `pedidos-del-dia.diagram.yaml`. */
export function fileNameFor(title: string): string {
  return `${slugify(title) || 'diagram'}.diagram.yaml`;
}

/** What was typed in the file-name box, made a diagram file name: `notas` → `notas.diagram.yaml`. */
export function normalizeFileName(name: string): string {
  const trimmed = name.trim().replace(/^[\\/]+/, '');
  if (!trimmed) return '';
  return /\.diagram\.ya?ml$/i.test(trimmed)
    ? trimmed
    : `${trimmed.replace(/\.ya?ml$/i, '')}.diagram.yaml`;
}

/** The new document. Throws core's AgentError (message + fix) for an empty title. */
export function buildDiagram(start: Start, title: string, fileName: string): DiagramDocument {
  return start.kind === 'blank'
    ? newDiagram(fileName, { type: start.type, title })
    : diagramFromTemplate(start.doc, { title });
}
