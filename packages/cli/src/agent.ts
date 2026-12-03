/**
 * What an AI agent needs to work on diagram files without writing YAML by hand: the list of
 * diagram types, their schemas, a compact summary of a file, creating a file, and applying edit
 * operations to a file. The `dstudio` CLI and the MCP server both call these, so the two give the
 * same answers and the same error messages.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, relative, resolve } from 'node:path';
import {
  applyOps,
  DIAGRAM_TYPE_NAMES,
  DIAGRAM_TYPES,
  diagramJsonSchema,
  isDiagramType,
  readDiagram,
  slugify,
  typeJsonSchema,
  validateDiagram,
  writeDiagram,
  type DiagramDocument,
  type DiagramType,
  type Issue,
} from '@diagram/core';

const require = createRequire(import.meta.url);

/** A problem the caller can fix, with the fix spelled out. */
export class AgentError extends Error {
  constructor(
    message: string,
    readonly fix: string,
    readonly code: 'not-found' | 'exists' | 'bad-input' | 'invalid-diagram' = 'bad-input',
  ) {
    super(message);
  }
}

// ---------------------------------------------------------------------------------------------
// Types and schemas
// ---------------------------------------------------------------------------------------------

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

function checkType(type: string): DiagramType {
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
  return type ? typeJsonSchema(checkType(type)) : diagramJsonSchema();
}

// ---------------------------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------------------------

export interface LoadedDiagram {
  doc: DiagramDocument;
  leadingComment: string | undefined;
  issues: Issue[];
}

/** Reads and validates a diagram file. Throws AgentError when it can't be used at all. */
export async function loadDiagram(path: string): Promise<LoadedDiagram> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch {
    throw new AgentError(
      `Cannot read '${path}'.`,
      'Check the path, or create the file first with `new` / create_diagram.',
      'not-found',
    );
  }
  const result = readDiagram(text);
  if (!result.ok || !result.doc) {
    const first = result.issues[0];
    throw new AgentError(
      `'${path}' is not a valid diagram: ${first ? `${first.line ? `line ${first.line}, ` : ''}${first.path}: ${first.message}` : 'unknown problem'}`,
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

/** Path for the `$schema` line of a file, relative to it, so editors find the schema. */
export function schemaReference(file: string): string {
  const schemaPath = require.resolve('@diagram/core/schema/v1.json');
  return relative(dirname(resolve(file)), schemaPath).replaceAll('\\', '/');
}

export interface NewDiagramOptions {
  type: string;
  title: string;
  id?: string;
  description?: string;
  /** Replace an existing file. */
  force?: boolean;
}

/** Creates an empty diagram file and returns its document. */
export async function createDiagram(
  file: string,
  options: NewDiagramOptions,
): Promise<DiagramDocument> {
  const type = checkType(options.type);
  const title = options.title.trim();
  if (!title) throw new AgentError('The title is empty.', 'Pass a title, e.g. "Order service".');
  if (!/\.diagram\.ya?ml$/i.test(file)) {
    throw new AgentError(
      `'${file}' doesn't end in .diagram.yaml.`,
      `Name it like '${file.replace(/\.ya?ml$/i, '')}.diagram.yaml' so tools recognise it.`,
    );
  }
  if (!options.force) {
    const exists = await readFile(file).then(
      () => true,
      () => false,
    );
    if (exists) {
      throw new AgentError(
        `'${file}' already exists.`,
        'Edit it with `ops` / apply_ops, or pass --force (force: true) to replace it.',
        'exists',
      );
    }
  }
  const id = options.id ?? (slugify(title) || 'diagram');
  const doc = {
    $schema: schemaReference(file),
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
  await mkdir(dirname(resolve(file)), { recursive: true });
  await writeFile(file, writeDiagram(doc));
  return doc;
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
 * Applies operations to a file through core.applyOps, all or nothing, and writes the result.
 * A rejected batch leaves the file untouched; `issues` says why and how to fix it.
 */
export async function applyOpsToFile(
  file: string,
  ops: unknown,
  { dryRun = false }: { dryRun?: boolean } = {},
): Promise<OpsResult> {
  const { doc, leadingComment } = await loadDiagram(file);
  const result = applyOps(doc, ops);
  if (!result.ok) {
    return { ok: false, changed: false, issues: result.issues, summary: describeDiagram(doc) };
  }
  const before = writeDiagram(doc, { leadingComment });
  const after = writeDiagram(result.doc, { leadingComment });
  const changed = before !== after;
  if (changed && !dryRun) await writeFile(file, after);
  return {
    ok: true,
    changed: changed && !dryRun,
    issues: result.issues,
    summary: describeDiagram(result.doc, result.issues),
  };
}
