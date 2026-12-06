/**
 * Pieces shared by the text importers (Mermaid, PlantUML): readable ids from labels, building a
 * document through `applyOps`, and the class-diagram helpers both languages need.
 */
import { applyOps } from './ops.js';
import type { Operation } from './ops.js';
import type { Issue } from './issues.js';
import type { DiagramDocument, DiagramType } from './schema.js';
import { slugify } from './suggest.js';
import { validateDiagram } from './validate.js';

export interface ImportResult {
  doc?: DiagramDocument;
  issues: Issue[];
}

export interface ImportOptions {
  /** Diagram id and title for the result. */
  id?: string;
  title?: string;
}

/** Unique readable ids: the slug of a label, or with -2, -3... when taken. */
export function idMaker(): (label: string, fallback: string) => string {
  const taken = new Set<string>();
  return (label, fallback) => {
    const base = slugify(label) || slugify(fallback) || 'item';
    let id = base;
    for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
    taken.add(id);
    return id;
  };
}

/** Builds a document from operations, so the result goes through the same checks as any edit. */
export function buildDocument(
  type: DiagramType,
  options: ImportOptions,
  fallbackTitle: string,
  fallbackId: string,
  ops: Operation[],
  issues: Issue[],
): ImportResult {
  const title = options.title ?? fallbackTitle;
  const base = {
    version: 1,
    id: options.id ?? (slugify(title) || fallbackId),
    type,
    title,
    elements: [],
    relations: [],
  } as unknown as DiagramDocument;
  const result = applyOps(base, ops, { allowNewErrors: true });
  if (!result.ok) return { issues: [...issues, ...result.issues] };
  return { doc: result.doc, issues: [...issues, ...validateDiagram(result.doc)] };
}

/** An `<<interface>>`-style annotation, as the class kind it stands for. */
export function annotationKind(annotation: string): string {
  const a = annotation.toLowerCase();
  if (a === 'interface') return 'interface';
  if (a === 'abstract') return 'abstract';
  if (a === 'enumeration' || a === 'enum') return 'enum';
  return 'class';
}

/** Members written "+String id" become "+id: String"; methods and "+id: String" stay as they are. */
export function memberText(raw: string): string {
  const text = raw.trim();
  if (text.includes('(')) return text;
  const match = /^([+\-#~]?)\s*(\S+)\s+(\S+)$/.exec(text);
  return match && !match[2]!.endsWith(':') && !match[3]!.startsWith(':')
    ? `${match[1]}${match[3]}: ${match[2]}`
    : text;
}

/** A skipped-syntax warning with its line number, for the importer named by `prefix`. */
export function unsupportedWarning(
  prefix: string,
  line: number,
  message: string,
  fix?: string,
): Issue {
  return {
    severity: 'warning',
    code: 'unsupported-syntax',
    path: `${prefix}.line${line}`,
    message: `line ${line}: ${message}`,
    ...(fix ? { fix } : {}),
    line,
  };
}

/** Class relation arrows shared by Mermaid and PlantUML (`A <|-- B`: B inherits from A). */
export const CLASS_ARROWS: [string, string, boolean][] = [
  // [arrow, kind, reversed: true when Mermaid's left side is our `to`]
  ['<|--', 'inheritance', true],
  ['--|>', 'inheritance', false],
  ['<|..', 'realization', true],
  ['..|>', 'realization', false],
  ['*--', 'composition', false],
  ['--*', 'composition', true],
  ['o--', 'aggregation', false],
  ['--o', 'aggregation', true],
  ['-->', 'association', false],
  ['<--', 'association', true],
  ['..>', 'dependency', false],
  ['<..', 'dependency', true],
  ['--', 'association', false],
  ['..', 'dependency', false],
];
