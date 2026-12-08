/**
 * What agents (the CLI and the MCP servers) need to work with diagram text, without touching a
 * file system: errors that say how to fix the problem, summaries of the types and of a diagram,
 * and creating or editing a diagram's text through applyOps. The CLI and the local MCP server
 * wrap these with file reads and writes; the remote MCP server with a store (e.g. GitHub).
 */
import { DIAGRAM_TYPE_NAMES, DIAGRAM_TYPES, isDiagramType } from './diagramTypes.js';
import type { Issue } from './issues.js';
import { diagramJsonSchema, typeJsonSchema } from './jsonSchema.js';
import { applyOps } from './ops.js';
import type { DiagramDocument, DiagramType } from './schema.js';
import { slugify } from './suggest.js';
import { validateDiagram } from './validate.js';
import { readDiagram, writeDiagram } from './yaml.js';

/** A problem an agent can act on: what went wrong, and how to fix it. */
export class AgentError extends Error {
  constructor(
    message: string,
    readonly fix: string,
    readonly code:
      | 'not-found'
      | 'exists'
      | 'bad-input'
      | 'invalid-diagram'
      | 'conflict' = 'bad-input',
  ) {
    super(message);
  }
}

export interface TypeSummary {
  type: DiagramType;
  label: string;
  description: string;
  elementKinds: readonly string[];
  relationKinds: readonly string[];
}

export function listTypes(): TypeSummary[] {
  return DIAGRAM_TYPE_NAMES.map((type) => {
    const info = DIAGRAM_TYPES[type];
    return {
      type,
      label: info.label,
      description: info.description,
      elementKinds: info.elementKinds,
      relationKinds: info.relationKinds,
    };
  });
}

export function checkDiagramType(type: string): DiagramType {
  if (!isDiagramType(type)) {
    throw new AgentError(
      `Unknown diagram type '${type}'.`,
      `Use one of: ${DIAGRAM_TYPE_NAMES.join(', ')}.`,
    );
  }
  return type;
}

/** The JSON Schema of every diagram type, or of one. */
export function schemaFor(type?: string): Record<string, unknown> {
  return type ? typeJsonSchema(checkDiagramType(type)) : diagramJsonSchema();
}

export interface ParsedDiagram {
  doc: DiagramDocument;
  leadingComment: string | undefined;
  issues: Issue[];
}

/** Reads diagram text named `name`; throws an AgentError when it can't be used at all. */
export function parseDiagramText(text: string, name: string): ParsedDiagram {
  const result = readDiagram(text);
  if (!result.ok || !result.doc) {
    const first = result.issues[0];
    throw new AgentError(
      `'${name}' is not a valid diagram: ${first ? `${first.line ? `line ${first.line}, ` : ''}${first.path}: ${first.message}` : 'unknown problem'}`,
      first?.fix ?? 'Fix the file so `validate` reports no errors.',
      'invalid-diagram',
    );
  }
  return { doc: result.doc, leadingComment: result.leadingComment, issues: result.issues };
}

export interface DiagramSummary {
  file?: string;
  id: string;
  type: DiagramType;
  title: string;
  description?: string;
  elements: { id: string; kind: string; name: string }[];
  relations: { id: string; kind: string; from: string; to: string; label?: string }[];
  pinned: string[];
  steps: number;
  issues: Issue[];
}

/** A compact JSON picture of a diagram: everything an agent needs to plan its next edit. */
export function describeDiagram(
  doc: DiagramDocument,
  issues = validateDiagram(doc),
): DiagramSummary {
  return {
    id: doc.id,
    type: doc.type,
    title: doc.title,
    ...(doc.description ? { description: doc.description } : {}),
    elements: doc.elements.map((e) => ({ id: e.id, kind: e.kind, name: e.name })),
    relations: doc.relations.map((r) => ({
      id: r.id,
      kind: r.kind,
      from: r.from,
      to: r.to,
      ...(r.label ? { label: r.label } : {}),
    })),
    pinned: Object.keys(doc.layout?.pinned ?? {}),
    steps: doc.steps?.length ?? 0,
    issues,
  };
}

/** True for names that tools recognise as diagram files. */
export function isDiagramFileName(name: string): boolean {
  return /\.diagram\.ya?ml$/i.test(name);
}

export interface NewDiagramOptions {
  type: string;
  title: string;
  id?: string;
  description?: string;
  /** Replace an existing file. */
  force?: boolean;
}

/** A new, empty diagram for `file`, checked; `schema` becomes its `$schema` line. */
export function newDiagram(
  file: string,
  options: NewDiagramOptions,
  schema?: string,
): DiagramDocument {
  const type = checkDiagramType(options.type);
  const title = options.title.trim();
  if (!title) throw new AgentError('The title is empty.', 'Pass a title, e.g. "Order service".');
  if (!isDiagramFileName(file)) {
    throw new AgentError(
      `'${file}' doesn't end in .diagram.yaml.`,
      `Name it like '${file.replace(/\.ya?ml$/i, '')}.diagram.yaml' so tools recognise it.`,
    );
  }
  const id = options.id ?? (slugify(title) || 'diagram');
  const doc = {
    ...(schema ? { $schema: schema } : {}),
    version: 1,
    id,
    type,
    title,
    ...(options.description ? { description: options.description } : {}),
    elements: [],
    relations: [],
  } as DiagramDocument;
  const issues = validateDiagram(doc).filter((i) => i.severity === 'error');
  if (issues.length > 0) {
    throw new AgentError(`Can't create the diagram: ${issues[0]!.message}`, issues[0]!.fix ?? '');
  }
  return doc;
}

export interface FromTemplateOptions {
  title: string;
  /** Defaults to the title, slugified. */
  id?: string;
}

/**
 * A copy of `template` to start a new diagram from: same type, elements, relations, steps and
 * layout, with its own title and id. The template's `$schema` path and description belong to
 * the template's file, so they are dropped.
 */
export function diagramFromTemplate(
  template: DiagramDocument,
  options: FromTemplateOptions,
): DiagramDocument {
  const title = options.title.trim();
  if (!title) throw new AgentError('The title is empty.', 'Pass a title, e.g. "Order service".');
  // A deep copy (a document is plain JSON data): the new diagram must not share objects with
  // the template.
  const copy = JSON.parse(JSON.stringify(template)) as DiagramDocument;
  const { $schema: _schema, description: _description, ...rest } = copy;
  return { ...rest, id: options.id ?? (slugify(title) || 'diagram'), title } as DiagramDocument;
}

/** Parses operations given as JSON text: an array, or one operation object. */
export function parseOpsJson(text: string): unknown[] {
  let value: unknown;
  try {
    // Windows tools (PowerShell's Set-Content, Notepad) often start UTF-8 files with a BOM.
    value = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch (error) {
    throw new AgentError(
      `The operations are not valid JSON (${error instanceof Error ? error.message : String(error)}).`,
      'Pass a JSON array, e.g. [{"op":"addElement","element":{"id":"pago","kind":"class","name":"Pago"}}].',
    );
  }
  if (Array.isArray(value)) return value;
  if (value && typeof value === 'object') return [value];
  throw new AgentError('The operations must be a JSON array of objects.', 'Wrap them in [ ... ].');
}

export interface OpsResult {
  ok: boolean;
  /** True when the file was written. */
  changed: boolean;
  /** Problems of the result (ok) or the reasons for rejecting the batch (not ok). */
  issues: Issue[];
  summary: DiagramSummary;
}

/**
 * Applies operations to diagram text through applyOps, all or nothing. `text` is the new file
 * text when the batch was accepted and changed something; otherwise it is undefined.
 */
export function applyOpsToText(
  source: string,
  name: string,
  ops: unknown,
): { result: Omit<OpsResult, 'changed'>; text?: string } {
  const { doc, leadingComment } = parseDiagramText(source, name);
  const applied = applyOps(doc, ops);
  if (!applied.ok) {
    return { result: { ok: false, issues: applied.issues, summary: describeDiagram(doc) } };
  }
  const before = writeDiagram(doc, { leadingComment });
  const after = writeDiagram(applied.doc, { leadingComment });
  return {
    result: {
      ok: true,
      issues: applied.issues,
      summary: describeDiagram(applied.doc, applied.issues),
    },
    ...(before !== after ? { text: after } : {}),
  };
}
