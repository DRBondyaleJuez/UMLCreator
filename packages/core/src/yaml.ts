/**
 * Reading and writing *.diagram.yaml files.
 *
 * writeDiagram is deterministic: the same document always produces the same bytes, so saving an
 * unchanged diagram never shows up in git. It achieves this by rebuilding the YAML from scratch
 * with a fixed key order and fixed formatting rules, instead of editing the original text.
 * The one piece of free text kept from the original file is its leading comment block.
 */
import {
  Document,
  isMap,
  isPair,
  isScalar,
  isSeq,
  LineCounter,
  parseDocument,
  Scalar,
  visit,
  type Node as YamlNode,
} from 'yaml';
import { parsePath, type Issue, type PathSegment } from './issues.js';
import { DiagramDocumentSchema, type DiagramDocument } from './schema.js';
import { schemaIssues } from './schemaIssues.js';
import { checkDocument } from './validate.js';

// ---------------------------------------------------------------------------------------------
// Canonical form
// ---------------------------------------------------------------------------------------------

const DOCUMENT_KEYS = [
  '$schema',
  'version',
  'id',
  'type',
  'title',
  'description',
  'elements',
  'relations',
  'fragments',
  'style',
  'layout',
  'steps',
];
const ELEMENT_KEYS = [
  'id',
  'kind',
  'name',
  'parent',
  'stereotype',
  'technology',
  'start',
  'end',
  'progress',
  'description',
  'attributes',
  'methods',
];
const RELATION_KEYS = [
  'id',
  'kind',
  'from',
  'to',
  'label',
  'technology',
  'multiplicity',
  'cardinality',
  'animate',
  'description',
];
const ANIMATE_KEYS = ['flow', 'speed', 'pulse'];
const PATH_KEYS = ['from', 'to'];
const MULTIPLICITY_KEYS = ['from', 'to'];
const STYLE_KEYS = ['theme', 'legend'];
const LAYOUT_KEYS = ['engine', 'direction', 'pinned'];
const POINT_KEYS = ['x', 'y'];
const STEP_KEYS = ['show', 'hide', 'highlight', 'highlightPath', 'flow', 'pulse', 'note'];
const FRAGMENT_KEYS = ['id', 'kind', 'label', 'from', 'to', 'else', 'description'];
const FRAGMENT_SECTION_KEYS = ['at', 'label'];

/** Top-level sections preceded by a blank line, for readability. */
const SPACED_SECTIONS = new Set(['elements', 'relations', 'fragments', 'style', 'layout', 'steps']);

type Plain = Record<string, unknown>;

function isPlainObject(value: unknown): value is Plain {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isEmpty(value: unknown): boolean {
  if (value === undefined) return true;
  if (Array.isArray(value)) return value.length === 0;
  if (isPlainObject(value)) return Object.keys(value).length === 0;
  return false;
}

/**
 * Copy `source` with keys in `order` first, then any other keys sorted alphabetically.
 * Drops undefined values, and drops the keys in `dropIfEmpty` when they hold `[]` or `{}`.
 */
function ordered(
  source: Plain,
  order: readonly string[],
  dropIfEmpty: readonly string[] = [],
): Plain {
  const out: Plain = {};
  const rest = Object.keys(source)
    .filter((k) => !order.includes(k))
    .sort();
  for (const key of [...order, ...rest]) {
    const value = source[key];
    if (value === undefined) continue;
    if (dropIfEmpty.includes(key) && isEmpty(value)) continue;
    out[key] = value;
  }
  return out;
}

function orderedList(value: unknown, fn: (item: Plain) => Plain): unknown {
  return Array.isArray(value)
    ? value.map((item) => (isPlainObject(item) ? fn(item) : item))
    : value;
}

/**
 * The canonical form of a document: fixed key order, no undefined values, and no empty optional
 * sections (`style: {}`, `layout.pinned: {}`, `steps: []`, `attributes: []` are omitted).
 * Two documents that mean the same thing have the same canonical form.
 */
export function normalizeDiagram<T extends DiagramDocument>(doc: T): T {
  const src = doc as unknown as Plain;
  const top: Plain = { ...src };

  top.elements = orderedList(src.elements, (el) =>
    ordered(el, ELEMENT_KEYS, ['attributes', 'methods']),
  );
  top.relations = orderedList(src.relations, (rel) => {
    const r = ordered(rel, RELATION_KEYS, ['multiplicity']);
    if (isPlainObject(r.multiplicity)) r.multiplicity = ordered(r.multiplicity, MULTIPLICITY_KEYS);
    if (isEmpty(r.multiplicity)) delete r.multiplicity;
    if (isPlainObject(r.cardinality)) r.cardinality = ordered(r.cardinality, MULTIPLICITY_KEYS);
    if (isEmpty(r.cardinality)) delete r.cardinality;
    if (isPlainObject(r.animate)) r.animate = ordered(r.animate, ANIMATE_KEYS);
    if (isEmpty(r.animate)) delete r.animate;
    return r;
  });
  if (isPlainObject(src.style)) top.style = ordered(src.style, STYLE_KEYS);
  if (isPlainObject(src.layout)) {
    const layout = ordered(src.layout, LAYOUT_KEYS, ['pinned']);
    if (isPlainObject(layout.pinned)) {
      const pins = layout.pinned;
      layout.pinned = Object.fromEntries(
        Object.keys(pins)
          .sort()
          .map((id) => {
            const point = pins[id];
            return [id, isPlainObject(point) ? ordered(point, POINT_KEYS) : point];
          }),
      );
    }
    top.layout = layout;
  }
  top.steps = orderedList(src.steps, (step) => {
    const out = ordered(step, STEP_KEYS);
    if (isPlainObject(out.highlightPath)) out.highlightPath = ordered(out.highlightPath, PATH_KEYS);
    return out;
  });
  top.fragments = orderedList(src.fragments, (fragment) => {
    const f = ordered(fragment, FRAGMENT_KEYS, ['else']);
    f.else = orderedList(f.else, (section) => ordered(section, FRAGMENT_SECTION_KEYS));
    if (f.else === undefined) delete f.else;
    return f;
  });

  return ordered(top, DOCUMENT_KEYS, ['fragments', 'style', 'layout', 'steps']) as unknown as T;
}

// ---------------------------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------------------------

export interface WriteDiagramOptions {
  /** Comment block to put above the document, as returned by readDiagram (without `#`). */
  leadingComment?: string | undefined;
}

/** Strings that YAML 1.1 tools read as booleans or null; always quoted to be safe everywhere. */
const AMBIGUOUS_SCALAR = /^(?:y|n|yes|no|on|off|true|false|null|~)$/i;

/** Serialise a document to YAML text. Same document in, same bytes out. */
export function writeDiagram(doc: DiagramDocument, options: WriteDiagramOptions = {}): string {
  const canonical = normalizeDiagram(doc);
  const yamlDoc = new Document(canonical, { version: '1.2' });

  // A blank line before each main section.
  const root = yamlDoc.contents;
  if (isMap(root)) {
    root.items.forEach((pair, index) => {
      if (index > 0 && isScalar(pair.key) && SPACED_SECTIONS.has(String(pair.key.value))) {
        pair.key.spaceBefore = true;
      }
    });
  }

  // Short lists of text and small maps stay on one line: `[a, b]`, `{ x: 1, y: 2 }`.
  const flow = (path: PathSegment[], quote: boolean) => {
    const node = yamlDoc.getIn(path, true);
    if (!isSeq(node) && !isMap(node)) return;
    node.flow = true;
    if (!quote) return;
    const scalars = isSeq(node) ? node.items : node.items.map((p) => (isPair(p) ? p.value : null));
    for (const item of scalars) if (isScalar(item)) item.type = Scalar.QUOTE_DOUBLE;
  };
  canonical.elements.forEach((_el, i) => {
    flow(['elements', i, 'attributes'], true);
    flow(['elements', i, 'methods'], true);
  });
  canonical.relations.forEach((_rel, i) => {
    flow(['relations', i, 'multiplicity'], true);
    flow(['relations', i, 'cardinality'], false);
    flow(['relations', i, 'animate'], false);
  });
  for (const id of Object.keys(canonical.layout?.pinned ?? {}))
    flow(['layout', 'pinned', id], false);
  (canonical.steps ?? []).forEach((_step, i) => {
    for (const key of ['show', 'hide', 'highlight', 'highlightPath', 'flow', 'pulse'])
      flow(['steps', i, key], false);
  });
  const fragments = (canonical as { fragments?: { else?: unknown[] }[] }).fragments ?? [];
  fragments.forEach((fragment, i) => {
    (fragment.else ?? []).forEach((_section, j) => flow(['fragments', i, 'else', j], false));
  });

  visit(yamlDoc, {
    Scalar(key, node) {
      // Only values: map keys come from the schema (e.g. `y` in a point) and stay plain.
      if (key === 'key') return;
      if (typeof node.value === 'string' && AMBIGUOUS_SCALAR.test(node.value)) {
        node.type = Scalar.QUOTE_DOUBLE;
      }
    },
  });

  if (options.leadingComment) yamlDoc.commentBefore = options.leadingComment;

  return yamlDoc.toString({
    indent: 2,
    indentSeq: true,
    lineWidth: 0,
    flowCollectionPadding: false,
  });
}

// ---------------------------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------------------------

export type ReadDiagramResult =
  | { ok: true; doc: DiagramDocument; leadingComment?: string; issues: Issue[] }
  | { ok: false; doc?: undefined; leadingComment?: string; issues: Issue[] };

/**
 * Parse YAML text into a diagram document.
 *
 * `ok: false` means the text is not a usable diagram (YAML syntax or schema errors); `issues`
 * says why, with line numbers. `ok: true` may still carry issues from validateDiagram's
 * semantic rules (duplicate ids, unknown references, ...), also with line numbers.
 */
export function readDiagram(text: string): ReadDiagramResult {
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const lineCounter = new LineCounter();
  const yamlDoc = parseDocument(source, { lineCounter, version: '1.2', uniqueKeys: true });

  const leadingComment = extractLeadingComment(yamlDoc);
  const withComment = leadingComment === undefined ? {} : { leadingComment };

  if (yamlDoc.errors.length > 0) {
    const issues: Issue[] = yamlDoc.errors.map((err) => ({
      severity: 'error',
      code: 'yaml-syntax',
      path: '$',
      message: `Invalid YAML: ${err.message.split('\n')[0]}`,
      fix: 'Check indentation and quoting on this line.',
      ...(err.linePos ? { line: err.linePos[0].line } : {}),
    }));
    return { ok: false, issues, ...withComment };
  }

  const data: unknown = yamlDoc.toJS();
  if (!isPlainObject(data)) {
    return {
      ok: false,
      issues: [
        {
          severity: 'error',
          code: 'not-a-mapping',
          path: '$',
          message: 'A diagram file must be a YAML mapping (key: value pairs) at the top level.',
          fix: 'Start the file with "version: 1", "id", "type", "title", "elements" and "relations".',
        },
      ],
      ...withComment,
    };
  }

  const parsed = DiagramDocumentSchema.safeParse(data);
  if (!parsed.success) {
    const issues = schemaIssues(parsed.error, data).map((issue) =>
      withLine(issue, yamlDoc, lineCounter),
    );
    return { ok: false, issues, ...withComment };
  }

  // The document is usable even with semantic errors (e.g. a dangling reference): the studio
  // opens it and shows the problems, instead of refusing the file.
  const issues = checkDocument(parsed.data).map((issue) => withLine(issue, yamlDoc, lineCounter));
  return { ok: true, doc: parsed.data, issues, ...withComment };
}

function extractLeadingComment(yamlDoc: Document.Parsed): string | undefined {
  if (yamlDoc.commentBefore) return yamlDoc.commentBefore;
  // A comment directly above the first key (no blank line) is attached to that key instead.
  const root = yamlDoc.contents;
  if (isMap(root)) {
    const first = root.items[0];
    if (first && isScalar(first.key) && first.key.commentBefore) {
      const comment = first.key.commentBefore;
      first.key.commentBefore = undefined;
      return comment;
    }
  }
  return undefined;
}

/** Attach the YAML line number of the closest existing node on the issue's path. */
export function withLine(issue: Issue, yamlDoc: Document, lineCounter: LineCounter): Issue {
  const segments = parsePath(issue.path);
  for (let len = segments.length; len >= 0; len--) {
    const node = yamlDoc.getIn(segments.slice(0, len), true) as YamlNode | undefined;
    const offset = node?.range?.[0];
    if (offset !== undefined) return { ...issue, line: lineCounter.linePos(offset).line };
  }
  return issue;
}
