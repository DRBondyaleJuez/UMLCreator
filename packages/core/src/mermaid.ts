/**
 * Mermaid import and export. Mermaid is the text diagram language GitHub renders in Markdown; the
 * course PDF draws its five diagrams with it. Import turns `flowchart` (with subgraphs),
 * `classDiagram` and `sequenceDiagram` text into normal diagram documents with readable ids;
 * export writes flowchart, class and sequence diagrams (and any type with containers, as a
 * flowchart with subgraphs) back as Mermaid.
 *
 * Anything the importer doesn't understand becomes a warning with its line number, never a silent
 * loss.
 */
import { DIAGRAM_TYPES } from './diagramTypes.js';
import { applyOps } from './ops.js';
import type { Operation } from './ops.js';
import type { Issue } from './issues.js';
import type { DiagramDocument, DiagramType } from './schema.js';
import { slugify } from './suggest.js';
import { validateDiagram } from './validate.js';

export interface MermaidImport {
  doc?: DiagramDocument;
  issues: Issue[];
}

export interface MermaidImportOptions {
  /** Diagram id and title for the result. */
  id?: string;
  title?: string;
  /** For flowcharts: import as this type (default: guessed from the shapes and subgraphs). */
  type?: 'flowchart' | 'usecase' | 'component';
}

/** The ```mermaid blocks of a Markdown file, with the heading above each and its first line. */
export function mermaidBlocks(
  markdown: string,
): { code: string; heading?: string; line: number }[] {
  const blocks: { code: string; heading?: string; line: number }[] = [];
  const lines = markdown.split(/\r?\n/);
  let heading: string | undefined;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const h = /^#{1,6}\s+(.+?)\s*#*$/.exec(line);
    if (h) heading = h[1]!.replace(/^\d+\.\s*/, '');
    if (/^```\s*mermaid\s*$/.test(line)) {
      const start = i + 1;
      const body: string[] = [];
      for (i++; i < lines.length && !/^```\s*$/.test(lines[i]!); i++) body.push(lines[i]!);
      blocks.push({ code: body.join('\n'), ...(heading ? { heading } : {}), line: start + 1 });
    }
  }
  return blocks;
}

const warn = (line: number, message: string, fix?: string): Issue => ({
  severity: 'warning',
  code: 'unsupported-syntax',
  path: `mermaid.line${line}`,
  message: `line ${line}: ${message}`,
  ...(fix ? { fix } : {}),
  line,
});

/** Unique readable ids: the slug of a label, or with -2, -3... when taken. */
function idMaker(): (label: string, fallback: string) => string {
  const taken = new Set<string>();
  return (label, fallback) => {
    const base = slugify(label) || slugify(fallback) || 'item';
    let id = base;
    for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
    taken.add(id);
    return id;
  };
}

const unquote = (text: string) =>
  text
    .trim()
    .replace(/^"(.*)"$/, '$1')
    .replace(/#quot;/g, '"');

/** Builds a document from operations, so the result goes through the same checks as any edit. */
function build(
  type: DiagramType,
  options: MermaidImportOptions,
  fallbackTitle: string,
  ops: Operation[],
  issues: Issue[],
): MermaidImport {
  const title = options.title ?? fallbackTitle;
  const base = {
    version: 1,
    id: options.id ?? (slugify(title) || 'mermaid'),
    type,
    title,
    elements: [],
    relations: [],
  } as unknown as DiagramDocument;
  const result = applyOps(base, ops, { allowNewErrors: true });
  if (!result.ok) return { issues: [...issues, ...result.issues] };
  return { doc: result.doc, issues: [...issues, ...validateDiagram(result.doc)] };
}

// ---------------------------------------------------------------------------------------------
// Flowchart (and use case / component views drawn as flowcharts)
// ---------------------------------------------------------------------------------------------

type NodeShape = 'box' | 'round' | 'stadium' | 'decision' | 'database' | 'circle' | 'io';

interface FlowNode {
  mermaidId: string;
  label: string;
  shape: NodeShape;
  subgraph?: string;
}

// A label is "quoted" (may hold brackets) or the shortest text up to the closing bracket, so two
// nodes on one line (`A([x]) --> B([y])`) stay two.
const LABEL = '("[^"]*"|.*?)';
const shape = (open: string, close: string) => new RegExp(`^${open}${LABEL}${close}`);
const SHAPES: [RegExp, NodeShape][] = [
  [shape('\\(\\[', '\\]\\)'), 'stadium'],
  [shape('\\[\\(', '\\)\\]'), 'database'],
  [shape('\\(\\(', '\\)\\)'), 'circle'],
  [shape('\\[/', '/\\]'), 'io'],
  [shape('\\[\\\\', '\\\\\\]'), 'io'],
  [shape('\\[', '\\]'), 'box'],
  [shape('\\(', '\\)'), 'round'],
  [shape('\\{', '\\}'), 'decision'],
  [shape('>', '\\]'), 'box'],
];

const EDGE =
  /^\s*(?:--\s+(?!>)(.+?)\s+-->|-->\s*\|([^|]*)\||-\.->\s*\|([^|]*)\||==>\s*\|([^|]*)\||(-->|---|-\.->|-\.-|==>))\s*/;

const DIRECTIONS: Record<string, string> = {
  TB: 'down',
  TD: 'down',
  BT: 'up',
  LR: 'right',
  RL: 'left',
};

function importFlowchart(
  code: string,
  options: MermaidImportOptions,
  startLine: number,
): MermaidImport {
  const issues: Issue[] = [];
  const nodes = new Map<string, FlowNode>();
  const edges: { from: string; to: string; label?: string; dotted: boolean; line: number }[] = [];
  const subgraphs: { mermaidId: string; title: string; parent?: string }[] = [];
  const stack: string[] = [];
  let direction: string | undefined;

  const readNode = (text: string, line: number): { id: string; rest: string } | null => {
    const id = /^\s*([A-Za-z0-9_]+)/.exec(text);
    if (!id) return null;
    let rest = text.slice(id[0].length);
    const mermaidId = id[1]!;
    for (const [pattern, shape] of SHAPES) {
      const match = pattern.exec(rest);
      if (!match) continue;
      const existing = nodes.get(mermaidId);
      nodes.set(mermaidId, {
        mermaidId,
        label: unquote(match[1]!),
        shape,
        ...(existing?.subgraph
          ? { subgraph: existing.subgraph }
          : stack.length
            ? { subgraph: stack.at(-1)! }
            : {}),
      });
      rest = rest.slice(match[0].length);
      return { id: mermaidId, rest };
    }
    if (!nodes.has(mermaidId)) {
      nodes.set(mermaidId, {
        mermaidId,
        label: mermaidId,
        shape: 'box',
        ...(stack.length ? { subgraph: stack.at(-1)! } : {}),
      });
    }
    void line;
    return { id: mermaidId, rest };
  };

  const readGroup = (text: string, line: number): { ids: string[]; rest: string } | null => {
    const ids: string[] = [];
    let rest = text;
    for (;;) {
      const node = readNode(rest, line);
      if (!node) return ids.length ? { ids, rest } : null;
      ids.push(node.id);
      rest = node.rest;
      const amp = /^\s*&\s*/.exec(rest);
      if (!amp) return { ids, rest };
      rest = rest.slice(amp[0].length);
    }
  };

  code.split('\n').forEach((raw, index) => {
    const lineNo = startLine + index;
    const line = raw.replace(/%%.*$/, '').trim();
    if (!line) return;
    const header = /^(?:flowchart|graph)\s*([A-Z]{2})?\s*$/.exec(line);
    if (header) {
      if (header[1]) direction = DIRECTIONS[header[1]];
      return;
    }
    const sub = /^subgraph\s+([A-Za-z0-9_]+)?\s*(?:\[(.*)\])?\s*(.*)$/.exec(line);
    if (sub) {
      const mermaidId = sub[1] ?? `subgraph${subgraphs.length + 1}`;
      const title = unquote(sub[2] ?? (sub[3] || sub[1] || mermaidId));
      subgraphs.push({ mermaidId, title, ...(stack.length ? { parent: stack.at(-1)! } : {}) });
      stack.push(mermaidId);
      return;
    }
    if (line === 'end') {
      stack.pop();
      return;
    }
    if (/^(classDef|class|style|linkStyle|click|direction)\b/.test(line)) {
      issues.push(
        warn(
          lineNo,
          `styling ("${line.split(/\s/)[0]}") is not imported.`,
          'Styles come from the theme.',
        ),
      );
      return;
    }
    let group = readGroup(line, lineNo);
    if (!group) {
      issues.push(
        warn(
          lineNo,
          `could not read "${line}".`,
          'Use node and edge statements like A[Label] --> B.',
        ),
      );
      return;
    }
    let rest = group.rest;
    while (rest.trim()) {
      const edge = EDGE.exec(rest);
      if (!edge) {
        issues.push(
          warn(
            lineNo,
            `could not read "${rest.trim()}".`,
            'Check the arrow syntax (-->, -.->, -- text -->).',
          ),
        );
        break;
      }
      const label = edge[1] ?? edge[2] ?? edge[3] ?? edge[4];
      const dotted = edge[0].includes('.');
      rest = rest.slice(edge[0].length);
      const next = readGroup(rest, lineNo);
      if (!next) {
        issues.push(warn(lineNo, `an arrow points at nothing in "${line}".`));
        break;
      }
      for (const from of group.ids) {
        for (const to of next.ids) {
          edges.push({
            from,
            to,
            ...(label ? { label: unquote(label) } : {}),
            dotted,
            line: lineNo,
          });
        }
      }
      group = next;
      rest = next.rest;
    }
  });

  // Which type? Subgraphs mean groups; rounded "stadium" nodes outside them look like actors.
  const outsideStadium = [...nodes.values()].some((n) => n.shape === 'stadium' && !n.subgraph);
  const type =
    options.type ??
    (subgraphs.length === 0 ? 'flowchart' : outsideStadium ? 'usecase' : 'component');

  const makeId = idMaker();
  const ids = new Map<string, string>();
  for (const s of subgraphs) ids.set(s.mermaidId, makeId(s.title, s.mermaidId));
  for (const n of nodes.values()) ids.set(n.mermaidId, makeId(n.label, n.mermaidId));
  const incoming = new Set(edges.map((e) => e.to));
  const outgoing = new Set(edges.map((e) => e.from));

  const kindOf = (n: FlowNode): string => {
    if (type === 'usecase') return n.subgraph ? 'usecase' : 'actor';
    if (type === 'component') {
      if (n.shape === 'database') return 'database';
      const group = subgraphs.find((s) => s.mermaidId === n.subgraph);
      return group && /extern/i.test(group.title) ? 'external' : 'component';
    }
    if (n.shape === 'decision') return 'decision';
    if (n.shape === 'io') return 'io';
    if (n.shape === 'stadium' || n.shape === 'circle' || n.shape === 'round') {
      if (!incoming.has(n.mermaidId)) return 'start';
      if (!outgoing.has(n.mermaidId)) return 'end';
    }
    return 'process';
  };

  const ops: Operation[] = [];
  if (type === 'flowchart' && subgraphs.length > 0) {
    issues.push(
      warn(
        startLine,
        'flowcharts have no groups, so subgraphs were left out.',
        'Import with --type component or usecase to keep them.',
      ),
    );
  }
  if (type !== 'flowchart') {
    const containerKind = type === 'usecase' ? 'system' : 'group';
    for (const s of subgraphs) {
      ops.push({
        op: 'addElement',
        element: {
          id: ids.get(s.mermaidId)!,
          kind: containerKind,
          name: s.title,
          ...(s.parent ? { parent: ids.get(s.parent)! } : {}),
        },
      });
    }
  }
  for (const n of nodes.values()) {
    const kind = kindOf(n);
    const parent =
      type !== 'flowchart' && n.subgraph && kind !== 'actor' ? ids.get(n.subgraph) : undefined;
    ops.push({
      op: 'addElement',
      element: { id: ids.get(n.mermaidId)!, kind, name: n.label, ...(parent ? { parent } : {}) },
    });
  }
  const kindOfNode = new Map([...nodes.values()].map((n) => [n.mermaidId, kindOf(n)]));
  const relationIds = idMaker();
  for (const id of ids.values()) relationIds(id, id); // keep relation ids apart from element ids
  for (const e of edges) {
    let kind: string;
    if (type === 'usecase') {
      const bothUseCases =
        kindOfNode.get(e.from) === 'usecase' && kindOfNode.get(e.to) === 'usecase';
      kind = bothUseCases ? (/extend/i.test(e.label ?? '') ? 'extend' : 'include') : 'association';
    } else if (type === 'component') kind = e.dotted ? 'dependency' : 'connector';
    else kind = 'flow';
    const from = ids.get(e.from)!;
    const to = ids.get(e.to)!;
    const label = type === 'usecase' && kind !== 'association' ? undefined : e.label;
    ops.push({
      op: 'addRelation',
      relation: {
        id: relationIds(`${from}-${to}`, 'relation'),
        kind,
        from,
        to,
        ...(label ? { label } : {}),
      },
    });
  }
  if (direction) ops.push({ op: 'setLayout', changes: { direction } });
  return build(type, options, 'Mermaid flowchart', ops, issues);
}

// ---------------------------------------------------------------------------------------------
// Class diagrams
// ---------------------------------------------------------------------------------------------

const CLASS_ARROWS: [string, string, boolean][] = [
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

/** Mermaid writes attributes "+String id"; this format writes "+id: String". */
function memberText(raw: string): string {
  const text = raw.trim();
  if (text.includes('(')) return text;
  const match = /^([+\-#~]?)\s*(\S+)\s+(\S+)$/.exec(text);
  return match ? `${match[1]}${match[3]}: ${match[2]}` : text;
}

function importClass(
  code: string,
  options: MermaidImportOptions,
  startLine: number,
): MermaidImport {
  const issues: Issue[] = [];
  const classes = new Map<string, { attributes: string[]; methods: string[]; kind: string }>();
  const relations: {
    from: string;
    to: string;
    kind: string;
    label?: string;
    mult: { from?: string; to?: string };
  }[] = [];
  const ensure = (name: string) => {
    if (!classes.has(name)) classes.set(name, { attributes: [], methods: [], kind: 'class' });
    return classes.get(name)!;
  };
  let open: string | undefined;
  const addMember = (name: string, member: string) => {
    const target = ensure(name);
    const text = memberText(member);
    if (text.includes('(')) target.methods.push(text);
    else target.attributes.push(text);
  };

  code.split('\n').forEach((raw, index) => {
    const lineNo = startLine + index;
    const line = raw.replace(/%%.*$/, '').trim();
    if (!line || line === 'classDiagram') return;
    if (open) {
      if (line === '}') {
        open = undefined;
        return;
      }
      const annotation = /^<<\s*(\w+)\s*>>$/.exec(line);
      if (annotation) {
        ensure(open).kind = annotationKind(annotation[1]!);
        return;
      }
      addMember(open, line);
      return;
    }
    const classLine = /^class\s+(\w+)\s*(?:~\w+~)?\s*(\{)?\s*$/.exec(line);
    if (classLine) {
      ensure(classLine[1]!);
      if (classLine[2]) open = classLine[1]!;
      return;
    }
    const annotation = /^<<\s*(\w+)\s*>>\s*(\w+)$/.exec(line);
    if (annotation) {
      ensure(annotation[2]!).kind = annotationKind(annotation[1]!);
      return;
    }
    const memberLine = /^(\w+)\s*:\s*(.+)$/.exec(line);
    if (memberLine && !CLASS_ARROWS.some(([arrow]) => line.includes(arrow))) {
      addMember(memberLine[1]!, memberLine[2]!);
      return;
    }
    const rel =
      /^(\w+)\s*(?:"([^"]*)")?\s*(<\|--|--\|>|<\|\.\.|\.\.\|>|\*--|--\*|o--|--o|-->|<--|\.\.>|<\.\.|--|\.\.)\s*(?:"([^"]*)")?\s*(\w+)\s*(?::\s*(.+))?$/.exec(
        line,
      );
    if (rel) {
      const [, left, leftMult, arrow, rightMult, right, label] = rel;
      const [, kind, reversed] = CLASS_ARROWS.find(([a]) => a === arrow)!;
      ensure(left!);
      ensure(right!);
      relations.push({
        from: reversed ? right! : left!,
        to: reversed ? left! : right!,
        kind,
        ...(label ? { label: label.trim() } : {}),
        mult: reversed
          ? { ...(rightMult ? { from: rightMult } : {}), ...(leftMult ? { to: leftMult } : {}) }
          : { ...(leftMult ? { from: leftMult } : {}), ...(rightMult ? { to: rightMult } : {}) },
      });
      return;
    }
    issues.push(
      warn(
        lineNo,
        `could not read "${line}".`,
        'Use class blocks, members and relations like A "1" --> "*" B : label.',
      ),
    );
  });

  const makeId = idMaker();
  const ids = new Map([...classes.keys()].map((name) => [name, makeId(name, name)]));
  const ops: Operation[] = [...classes].map(([name, c]) => ({
    op: 'addElement',
    element: {
      id: ids.get(name)!,
      kind: c.kind,
      name,
      ...(c.attributes.length ? { attributes: c.attributes } : {}),
      ...(c.methods.length ? { methods: c.methods } : {}),
    },
  }));
  const relationIds = idMaker();
  for (const id of ids.values()) relationIds(id, id);
  for (const r of relations) {
    const from = ids.get(r.from)!;
    const to = ids.get(r.to)!;
    const multiplicity = r.mult.from || r.mult.to ? { multiplicity: r.mult } : {};
    ops.push({
      op: 'addRelation',
      relation: {
        id: relationIds(`${from} ${r.label ?? ''} ${to}`, `${from}-${to}`),
        kind: r.kind,
        from,
        to,
        ...(r.label ? { label: r.label } : {}),
        ...multiplicity,
      },
    });
  }
  return build('class', options, 'Mermaid class diagram', ops, issues);
}

function annotationKind(annotation: string): string {
  const a = annotation.toLowerCase();
  if (a === 'interface') return 'interface';
  if (a === 'abstract') return 'abstract';
  if (a === 'enumeration' || a === 'enum') return 'enum';
  return 'class';
}

// ---------------------------------------------------------------------------------------------
// Sequence diagrams
// ---------------------------------------------------------------------------------------------

const SEQ_ARROWS: [string, string][] = [
  ['-->>', 'reply'],
  ['->>', 'sync'],
  ['--)', 'async'],
  ['-)', 'async'],
  ['--x', 'reply'],
  ['-x', 'sync'],
  ['-->', 'reply'],
  ['->', 'sync'],
];

function importSequence(
  code: string,
  options: MermaidImportOptions,
  startLine: number,
): MermaidImport {
  const issues: Issue[] = [];
  const makeId = idMaker();
  const participants = new Map<string, { id: string; kind: string; name: string }>();
  const ensure = (alias: string, name = alias, kind = 'participant') => {
    if (!participants.has(alias)) participants.set(alias, { id: makeId(name, alias), kind, name });
    return participants.get(alias)!;
  };
  const messages: { id: string; kind: string; from: string; to: string; label?: string }[] = [];
  const messageIds = idMaker();
  const fragments: {
    id: string;
    kind: string;
    label?: string;
    first?: string;
    last?: string;
    else: { label?: string; at?: string }[];
  }[] = [];
  const stack: (typeof fragments)[number][] = [];

  code.split('\n').forEach((raw, index) => {
    const lineNo = startLine + index;
    const line = raw.replace(/%%.*$/, '').trim();
    if (!line || line === 'sequenceDiagram' || line === 'autonumber') return;
    const decl = /^(participant|actor)\s+(\S+)(?:\s+as\s+(.+))?$/.exec(line);
    if (decl) {
      ensure(decl[2]!, decl[3]?.trim() ?? decl[2]!, decl[1] === 'actor' ? 'actor' : 'participant');
      return;
    }
    if (/^(activate|deactivate)\s/.test(line)) return; // activations come from calls and replies
    const frag = /^(alt|opt|loop|par|break|critical)\b\s*(.*)$/.exec(line);
    if (frag) {
      const fragment = {
        id: makeId(`${frag[1]} ${frag[2]}`, frag[1]!),
        kind: frag[1]!,
        ...(frag[2] ? { label: frag[2].trim() } : {}),
        else: [],
      };
      fragments.push(fragment);
      stack.push(fragment);
      return;
    }
    const section = /^(else|and|option)\b\s*(.*)$/.exec(line);
    if (section && stack.length) {
      stack.at(-1)!.else.push(section[2] ? { label: section[2].trim() } : {});
      return;
    }
    if (line === 'end') {
      stack.pop();
      return;
    }
    const msg =
      /^([^-\s+]+?)\s*(-->>|->>|--\)|-\)|--x|-x|-->|->)\s*[+-]?\s*([^:]+?)\s*:\s*(.*)$/.exec(line);
    if (msg) {
      const [, fromAlias, arrow, toAlias, label] = msg;
      const kind = SEQ_ARROWS.find(([a]) => a === arrow)![1];
      const from = ensure(fromAlias!.trim()).id;
      const to = ensure(toAlias!.trim()).id;
      const id = messageIds(label!.trim(), `${from}-${to}`);
      messages.push({ id, kind, from, to, ...(label!.trim() ? { label: label!.trim() } : {}) });
      for (const open of stack) {
        open.first ??= id;
        open.last = id;
        const pending = open.else.at(-1);
        if (pending && !pending.at) pending.at = id;
      }
      return;
    }
    issues.push(
      warn(
        lineNo,
        `"${line.split(/\s/)[0]}" is not imported.`,
        /^note/i.test(line) ? 'Put notes in the message label or in steps.' : undefined,
      ),
    );
  });

  const ops: Operation[] = [
    ...[...participants.values()].map(
      (p): Operation => ({ op: 'addElement', element: { id: p.id, kind: p.kind, name: p.name } }),
    ),
    ...messages.map((m): Operation => ({ op: 'addRelation', relation: m })),
    ...fragments
      .filter((f) => f.first && f.last)
      .map(
        (f): Operation => ({
          op: 'addFragment',
          fragment: {
            id: f.id,
            kind: f.kind,
            ...(f.label ? { label: f.label } : {}),
            from: f.first!,
            to: f.last!,
            ...(f.else.some((s) => s.at)
              ? {
                  else: f.else
                    .filter((s) => s.at)
                    .map((s) => ({ at: s.at!, ...(s.label ? { label: s.label } : {}) })),
                }
              : {}),
          },
        }),
      ),
  ];
  return build('sequence', options, 'Mermaid sequence diagram', ops, issues);
}

// ---------------------------------------------------------------------------------------------
// Import entry point
// ---------------------------------------------------------------------------------------------

/** Imports one Mermaid diagram (the text of a ```mermaid block or a .mmd file). */
export function importMermaid(
  code: string,
  options: MermaidImportOptions = {},
  startLine = 1,
): MermaidImport {
  const lines = code.split('\n');
  const first = lines.findIndex((l) => l.trim() && !l.trim().startsWith('%%'));
  const header = first >= 0 ? lines[first]!.trim() : '';
  if (/^(flowchart|graph)\b/.test(header)) return importFlowchart(code, options, startLine);
  if (/^classDiagram\b/.test(header)) return importClass(code, options, startLine);
  if (/^sequenceDiagram\b/.test(header)) return importSequence(code, options, startLine);
  return {
    issues: [
      {
        severity: 'error',
        code: 'unsupported-syntax',
        path: `mermaid.line${startLine + Math.max(first, 0)}`,
        message: `"${header.split(/\s/)[0] || '(empty)'}" diagrams can't be imported yet.`,
        fix: 'Import flowchart, classDiagram or sequenceDiagram.',
        line: startLine + Math.max(first, 0),
      },
    ],
  };
}

// ---------------------------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------------------------

/** Words Mermaid reads as syntax: a node called `end` would close a subgraph. */
const RESERVED = new Set(['end', 'subgraph', 'graph', 'flowchart', 'class', 'style', 'click']);
const mermaidId = (id: string) => {
  const safe = id.replace(/-/g, '_');
  return RESERVED.has(safe) ? `${safe}_` : safe;
};
/** Mermaid draws fragment conditions in brackets itself, so "[ok]" would show as "[[ok]]". */
const fragmentLabel = (label?: string) => (label ? ` ${label.replace(/^\[(.*)\]$/, '$1')}` : '');
const quoted = (text: string) => `"${text.replace(/"/g, '#quot;')}"`;

/** Mermaid text for a diagram, or an error issue for types Mermaid can't express. */
export function exportMermaid(doc: DiagramDocument): { text?: string; issues: Issue[] } {
  if (doc.type === 'class') return { text: exportClass(doc), issues: [] };
  if (doc.type === 'sequence') return { text: exportSequence(doc), issues: [] };
  if (
    ['flowchart', 'usecase', 'component', 'package', 'deployment', 'activity', 'state'].includes(
      doc.type,
    )
  ) {
    return { text: exportFlowchart(doc), issues: [] };
  }
  return {
    issues: [
      {
        severity: 'error',
        code: 'unsupported-syntax',
        path: 'type',
        message: `${doc.type} diagrams can't be exported to Mermaid.`,
        fix: 'Export as SVG or PNG instead.',
      },
    ],
  };
}

const FLOW_SHAPES: Record<string, [string, string]> = {
  start: ['([', '])'],
  end: ['([', '])'],
  decision: ['{', '}'],
  io: ['[/', '/]'],
  actor: ['([', '])'],
  usecase: ['(', ')'],
  database: ['[(', ')]'],
  initial: ['((', '))'],
  final: ['((', '))'],
  choice: ['{', '}'],
  merge: ['{', '}'],
};

function exportFlowchart(doc: DiagramDocument): string {
  const direction = { down: 'TB', right: 'LR', up: 'BT', left: 'RL' }[
    doc.layout?.direction ?? 'down'
  ];
  const elements = doc.elements as (DiagramDocument['elements'][number] & { parent?: string })[];
  const children = (parent: string | undefined) => elements.filter((e) => e.parent === parent);
  const hasChildren = (id: string) => elements.some((e) => e.parent === id);
  const lines = [`flowchart ${direction}`];
  const isGroup = (e: { id: string; kind: string }) =>
    hasChildren(e.id) || DIAGRAM_TYPES[doc.type].containerKinds.includes(e.kind);
  const write = (parent: string | undefined, indent: string) => {
    // Plain nodes first, then groups: the order an import of the result gives back.
    const list = children(parent);
    for (const element of [...list.filter((e) => !isGroup(e)), ...list.filter(isGroup)]) {
      if (isGroup(element)) {
        lines.push(`${indent}subgraph ${mermaidId(element.id)}[${quoted(element.name)}]`);
        write(element.id, `${indent}  `);
        lines.push(`${indent}end`);
      } else {
        const [open, close] = FLOW_SHAPES[element.kind] ?? ['[', ']'];
        lines.push(`${indent}${mermaidId(element.id)}${open}${quoted(element.name)}${close}`);
      }
    }
  };
  write(undefined, '  ');
  for (const relation of doc.relations) {
    const dotted = /dependency|include|extend|import|realization/.test(relation.kind);
    const arrow = dotted ? '-.->' : '-->';
    const label = relation.label ? `|${quoted(relation.label)}|` : '';
    lines.push(`  ${mermaidId(relation.from)} ${arrow}${label} ${mermaidId(relation.to)}`);
  }
  return `${lines.join('\n')}\n`;
}

const CLASS_EXPORT: Record<string, string> = {
  association: '-->',
  aggregation: 'o--',
  composition: '*--',
  inheritance: '--|>',
  realization: '..|>',
  dependency: '..>',
};

function exportClass(doc: DiagramDocument & { type: 'class' }): string {
  const lines = ['classDiagram'];
  const nameOf = new Map(doc.elements.map((e) => [e.id, e.name.replace(/\W/g, '_')]));
  for (const element of doc.elements) {
    lines.push(`  class ${nameOf.get(element.id)} {`);
    if (element.kind !== 'class') {
      lines.push(`    <<${element.kind === 'enum' ? 'enumeration' : element.kind}>>`);
    }
    for (const member of [...(element.attributes ?? []), ...(element.methods ?? [])]) {
      lines.push(`    ${member}`);
    }
    lines.push('  }');
  }
  for (const r of doc.relations) {
    const from = r.multiplicity?.from ? ` "${r.multiplicity.from}"` : '';
    const to = r.multiplicity?.to ? `"${r.multiplicity.to}" ` : '';
    const label = r.label ? ` : ${r.label}` : '';
    lines.push(
      `  ${nameOf.get(r.from)}${from} ${CLASS_EXPORT[r.kind] ?? '-->'} ${to}${nameOf.get(r.to)}${label}`,
    );
  }
  return `${lines.join('\n')}\n`;
}

const SEQ_EXPORT: Record<string, string> = { sync: '->>', async: '-)', reply: '-->>' };

function exportSequence(doc: DiagramDocument & { type: 'sequence' }): string {
  const lines = ['sequenceDiagram'];
  for (const p of doc.elements) {
    lines.push(`  ${p.kind === 'actor' ? 'actor' : 'participant'} ${mermaidId(p.id)} as ${p.name}`);
  }
  const order = new Map(doc.relations.map((r, i) => [r.id, i]));
  // Outer fragments first: earlier start, then later end.
  const fragments = [...(doc.fragments ?? [])].sort(
    (a, b) => order.get(a.from)! - order.get(b.from)! || order.get(b.to)! - order.get(a.to)!,
  );
  const open: typeof fragments = [];
  const indent = (depth: number) => '  '.repeat(depth + 1);
  doc.relations.forEach((m, i) => {
    for (const f of fragments.filter((f) => order.get(f.from) === i)) {
      lines.push(`${indent(open.length)}${f.kind}${fragmentLabel(f.label)}`);
      open.push(f);
    }
    open.forEach((f, depth) => {
      const section = f.else?.find((s) => s.at === m.id);
      if (!section) return;
      const word = f.kind === 'par' ? 'and' : f.kind === 'critical' ? 'option' : 'else';
      lines.push(`${indent(depth)}${word}${fragmentLabel(section.label)}`);
    });
    const arrow = SEQ_EXPORT[m.kind] ?? '->>';
    lines.push(
      `${indent(open.length)}${mermaidId(m.from)}${arrow}${mermaidId(m.to)}: ${m.label ?? ''}`,
    );
    while (open.length && order.get(open.at(-1)!.to) === i) {
      open.pop();
      lines.push(`${indent(open.length)}end`);
    }
  });
  return `${lines.join('\n')}\n`;
}
