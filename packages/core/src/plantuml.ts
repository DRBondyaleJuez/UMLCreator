/**
 * PlantUML import. PlantUML is the other widely used text diagram language; this reads the common
 * subset of its class and sequence diagrams into normal diagram documents, with readable ids built
 * by the same rules as the Mermaid importer (`importCommon.ts`).
 *
 * Supported:
 * - class: `class`, `abstract class`, `interface`, `enum` (also with `as` aliases and a
 *   `<<stereotype>>`), members in `{ ... }` or as `Name : member`, and the relations
 *   `<|--  --|>  <|..  ..|>  *--  --*  o--  --o  -->  <--  ..>  <..  --  ..` with multiplicities
 *   and labels (direction hints such as `-down->` are ignored).
 * - sequence: `participant` / `actor` / `database`, `->  ->>  -->  -->>` and their reversed forms,
 *   `return`, `activate` / `deactivate` (derived from calls, so skipped quietly),
 *   `alt` / `opt` / `loop` / `par` / `break` / `critical` with `else` and `end`, `title`.
 *
 * Anything else becomes a warning with its line number, never a silent loss.
 */
import {
  annotationKind,
  buildDocument,
  CLASS_ARROWS,
  idMaker,
  memberText,
  unsupportedWarning,
  type ImportOptions,
  type ImportResult,
} from './importCommon.js';
import type { Issue } from './issues.js';
import type { Operation } from './ops.js';

export type PlantumlImport = ImportResult;
export type PlantumlImportOptions = ImportOptions;

const warn = (line: number, message: string, fix?: string): Issue =>
  unsupportedWarning('plantuml', line, message, fix);

interface Line {
  text: string;
  no: number;
}

/** A name: letters (accents included), digits, `_`, `.`, `$`. */
const NAME = '[\\p{L}\\p{N}_.$]+';
const QUOTED = '"[^"]+"';
const unquote = (text: string) => text.trim().replace(/^"(.*)"$/, '$1');

/** Multi-line blocks that are skipped whole, with the word that closes them (`end note`). */
const BLOCK_WORDS = /^(note|legend|header|footer|title|caption)\b/i;

// ---------------------------------------------------------------------------------------------
// Shared line handling
// ---------------------------------------------------------------------------------------------

/** The lines between `@startuml` and `@enduml`, without comments, with their line numbers. */
function cleanLines(code: string, startLine: number, issues: Issue[]): Line[] {
  const lines: Line[] = [];
  let inBlockComment = false;
  let started = false;
  let ended = false;
  for (const [index, raw] of code.split(/\r?\n/).entries()) {
    const no = startLine + index;
    const text = raw.trim();
    if (inBlockComment) {
      if (text.includes("'/")) inBlockComment = false;
      continue;
    }
    if (!text || text.startsWith("'")) continue;
    if (text.startsWith("/'")) {
      if (!text.includes("'/", 2)) inBlockComment = true;
      continue;
    }
    if (/^@startuml\b/i.test(text)) {
      if (started) {
        issues.push(warn(no, 'only the first @startuml diagram of a file is imported.'));
        break;
      }
      started = true;
      continue;
    }
    if (/^@enduml\b/i.test(text)) {
      started = true;
      ended = true;
      continue;
    }
    if (ended) {
      issues.push(warn(no, `"${text.split(/\s/)[0]}" after @enduml is not imported.`));
      continue;
    }
    lines.push({ text, no });
  }
  return lines;
}

/** Walks the lines, skipping `note ... end note` style blocks (reported once). */
function* statements(
  lines: Line[],
  issues: Issue[],
): Generator<{ text: string; no: number; title?: string }> {
  let closing: RegExp | undefined;
  for (const line of lines) {
    if (closing) {
      if (closing.test(line.text)) closing = undefined;
      continue;
    }
    const block = BLOCK_WORDS.exec(line.text);
    if (block) {
      const word = block[1]!.toLowerCase();
      const rest = line.text.slice(block[0].length).trim();
      if (word === 'title' && rest && !rest.startsWith(':')) {
        yield { ...line, title: rest.replace(/\\n/g, ' ') };
        continue;
      }
      const single = word === 'note' ? rest.includes(':') : !!rest && word !== 'legend';
      if (!single) closing = new RegExp(`^end\\s*${word}\\b`, 'i');
      const fix = word === 'note' ? 'Put notes in the element description or in steps.' : undefined;
      issues.push(warn(line.no, `"${word}" is not imported.`, fix));
      continue;
    }
    yield line;
  }
}

// ---------------------------------------------------------------------------------------------
// Class diagrams
// ---------------------------------------------------------------------------------------------

const CLASS_DECL = new RegExp(
  `^(abstract\\s+class|abstract|class|interface|enum|annotation|entity|struct|protocol|exception)\\s+` +
    `(?:(${QUOTED})\\s+as\\s+(${NAME})|(${NAME})(?:\\s+as\\s+(${QUOTED}))?)` +
    `\\s*(?:<<([^>]*)>>)?\\s*(?:#\\S+)?\\s*(\\{)?\\s*$`,
  'u',
);

const CLASS_RELATION = new RegExp(
  `^(${NAME}|${QUOTED})\\s*(?:"([^"]*)")?\\s*` +
    `((?:<\\||[<*o#+^x])?[-.][-.\\w\\[\\]]*?(?:\\|>|[>*o#+^x])?)` +
    `\\s*(?:"([^"]*)")?\\s*(${NAME}|${QUOTED})\\s*(?::\\s*(.*))?$`,
  'u',
);

/** `-down->` → `-->`, `.>` → `..>`, `<|-` → `<|--`: one spelling per arrow. */
function normalizeArrow(arrow: string): string {
  return arrow
    .replace(/\[[^\]]*\]/g, '')
    .replace(/(?<=[-.])(left|right|up|down|l|r|u|d)(?=[-.])/g, '')
    .replace(/-+/g, '--')
    .replace(/\.+/g, '..');
}

/** PlantUML writes "n" for many; this format writes "*". */
const multiplicity = (text: string) => text.trim().replace(/\bn\b/g, '*');

/** "+id : String" and "+total() : Money" → "+id: String", "+total(): Money". */
function member(raw: string): string {
  const text = raw.trim();
  const colon = /^(.*?)\s*:\s*(.+)$/.exec(text);
  return colon ? `${colon[1]}: ${colon[2]}` : memberText(text);
}

interface ClassEntry {
  name: string;
  kind: string;
  attributes: string[];
  methods: string[];
}

function importClass(
  lines: Line[],
  options: PlantumlImportOptions,
  issues: Issue[],
): PlantumlImport {
  const classes = new Map<string, ClassEntry>();
  const names = new Map<string, string>(); // display name → key
  const relations: {
    from: string;
    to: string;
    kind: string;
    label?: string;
    mult: { from?: string; to?: string };
  }[] = [];
  let title: string | undefined;

  const declare = (key: string, name = key): ClassEntry => {
    let entry = classes.get(key);
    if (!entry) {
      entry = { name, kind: 'class', attributes: [], methods: [] };
      classes.set(key, entry);
      names.set(name, key);
    }
    return entry;
  };
  const resolve = (token: string): ClassEntry & { key: string } => {
    const bare = unquote(token);
    const key = classes.has(bare) ? bare : (names.get(bare) ?? bare);
    return { ...declare(key), key };
  };
  const addMember = (key: string, raw: string) => {
    const entry = declare(key);
    const text = member(raw);
    if (text.includes('(')) entry.methods.push(text);
    else entry.attributes.push(text);
  };

  /** What `{` opened, so the matching `}` knows what it closes. */
  const blocks: ('members' | 'skip')[] = [];
  let current: string | undefined;

  for (const line of statements(lines, issues)) {
    if (line.title) {
      title = line.title;
      continue;
    }
    const { text, no } = line;
    const top = blocks.at(-1);
    if (top === 'members') {
      if (text === '}') {
        blocks.pop();
        current = undefined;
      } else if (!/^(--|\.\.|==|__)/.test(text)) addMember(current!, text);
      continue;
    }
    if (top === 'skip') {
      if (text === '}') blocks.pop();
      else if (text.endsWith('{')) blocks.push('skip');
      continue;
    }
    const decl = CLASS_DECL.exec(text);
    if (decl) {
      const [, word, quotedName, quotedAlias, bareKey, asName, stereotype, open] = decl;
      const key = quotedAlias ?? bareKey!;
      const entry = declare(key, quotedName ? unquote(quotedName) : asName ? unquote(asName) : key);
      names.set(entry.name, key);
      const kindWord = word!.replace(/\s+/g, ' ');
      if (kindWord === 'abstract class' || kindWord === 'abstract') entry.kind = 'abstract';
      else if (kindWord === 'interface' || kindWord === 'enum') entry.kind = kindWord;
      else {
        if (kindWord !== 'class')
          issues.push(warn(no, `"${kindWord}" is drawn as a class.`, 'Use class or interface.'));
        entry.kind = stereotype ? annotationKind(stereotype.trim()) : 'class';
      }
      if (open) {
        blocks.push('members');
        current = key;
      }
      continue;
    }
    const memberLine = new RegExp(`^(${NAME}|${QUOTED})\\s*:\\s*(.+)$`, 'u').exec(text);
    if (memberLine && !CLASS_ARROWS.some(([arrow]) => text.includes(arrow))) {
      addMember(resolve(memberLine[1]!).key, memberLine[2]!);
      continue;
    }
    const rel = CLASS_RELATION.exec(text);
    if (rel) {
      const [, left, leftMult, rawArrow, rightMult, right, label] = rel;
      const arrow = normalizeArrow(rawArrow!);
      const known = CLASS_ARROWS.find(([a]) => a === arrow);
      if (known) {
        const [, kind, reversed] = known;
        const a = resolve(left!).key;
        const b = resolve(right!).key;
        relations.push({
          from: reversed ? b : a,
          to: reversed ? a : b,
          kind,
          ...(label ? { label: label.trim() } : {}),
          mult: reversed
            ? {
                ...(rightMult ? { from: multiplicity(rightMult) } : {}),
                ...(leftMult ? { to: multiplicity(leftMult) } : {}),
              }
            : {
                ...(leftMult ? { from: multiplicity(leftMult) } : {}),
                ...(rightMult ? { to: multiplicity(rightMult) } : {}),
              },
        });
        continue;
      }
      issues.push(
        warn(
          no,
          `the arrow "${rawArrow}" is not imported.`,
          'Use <|--, *--, o--, -->, ..> or ..|> (see docs/format.md).',
        ),
      );
      continue;
    }
    if (text.endsWith('{')) {
      blocks.push('skip');
      issues.push(
        warn(
          no,
          `"${text.split(/\s/)[0]}" blocks are not imported; classes inside are skipped.`,
          'Draw packages as containers in the diagram file.',
        ),
      );
      continue;
    }
    issues.push(
      warn(
        no,
        `could not read "${text}".`,
        'Use class blocks, members and relations like A "1" --> "*" B : label.',
      ),
    );
  }

  const makeId = idMaker();
  const ids = new Map([...classes.keys()].map((key) => [key, makeId(classes.get(key)!.name, key)]));
  const ops: Operation[] = [...classes].map(([key, c]) => ({
    op: 'addElement',
    element: {
      id: ids.get(key)!,
      kind: c.kind,
      name: c.name,
      ...(c.attributes.length ? { attributes: c.attributes } : {}),
      ...(c.methods.length ? { methods: c.methods } : {}),
    },
  }));
  for (const r of relations) {
    const from = ids.get(r.from)!;
    const to = ids.get(r.to)!;
    const mult = r.mult.from || r.mult.to ? { multiplicity: r.mult } : {};
    ops.push({
      op: 'addRelation',
      relation: {
        id: makeId(`${from} ${r.label ?? ''} ${to}`, `${from}-${to}`),
        kind: r.kind,
        from,
        to,
        ...(r.label ? { label: r.label } : {}),
        ...mult,
      },
    });
  }
  return buildDocument(
    'class',
    { ...options, ...(options.title ? {} : title ? { title } : {}) },
    'PlantUML class diagram',
    'plantuml',
    ops,
    issues,
  );
}

// ---------------------------------------------------------------------------------------------
// Sequence diagrams
// ---------------------------------------------------------------------------------------------

const PARTICIPANT_WORDS: Record<string, string> = {
  participant: 'participant',
  actor: 'actor',
  database: 'database',
  boundary: 'participant',
  control: 'participant',
  entity: 'participant',
  collections: 'participant',
  queue: 'participant',
};

const PARTICIPANT_DECL = new RegExp(
  `^(${Object.keys(PARTICIPANT_WORDS).join('|')})\\s+(${QUOTED}|[^\\s"]+)` +
    `(?:\\s+as\\s+(${QUOTED}|[^\\s"]+))?\\s*(?:<<[^>]*>>)?\\s*(?:#\\S+)?\\s*$`,
);

const SEQUENCE_ARROWS: Record<string, { kind: string; reversed: boolean }> = {
  '->': { kind: 'sync', reversed: false },
  '->>': { kind: 'async', reversed: false },
  '-->': { kind: 'reply', reversed: false },
  '-->>': { kind: 'reply', reversed: false },
  '<-': { kind: 'sync', reversed: true },
  '<<-': { kind: 'async', reversed: true },
  '<--': { kind: 'reply', reversed: true },
  '<<--': { kind: 'reply', reversed: true },
};

const SEQUENCE_MESSAGE = new RegExp(
  `^(${QUOTED}|[^\\s\\-<>:"]+)\\s*(<<--|<<-|<--|<-|-->>|-->|->>|->)\\s*` +
    `(${QUOTED}|[^\\s:+*!"]+)\\s*(?:\\+\\+|--|\\*\\*|!!)?\\s*(?::\\s*(.*))?$`,
);

const FRAGMENT = /^(alt|opt|loop|par|break|critical)\b\s*(.*)$/;

interface FragmentDraft {
  id: string;
  kind: string;
  label?: string;
  first?: string;
  last?: string;
  else: { label?: string; at?: string }[];
}

function importSequence(
  lines: Line[],
  options: PlantumlImportOptions,
  issues: Issue[],
): PlantumlImport {
  const makeId = idMaker();
  const participants = new Map<string, { id: string; kind: string; name: string }>();
  const byName = new Map<string, string>(); // display name → alias
  const ensure = (token: string) => {
    const bare = unquote(token);
    const alias = participants.has(bare) ? bare : (byName.get(bare) ?? bare);
    if (!participants.has(alias)) {
      participants.set(alias, { id: makeId(bare, alias), kind: 'participant', name: bare });
      byName.set(bare, alias);
    }
    return participants.get(alias)!;
  };
  const messages: { id: string; kind: string; from: string; to: string; label?: string }[] = [];
  const fragments: FragmentDraft[] = [];
  /** Open fragments; null for blocks (`group`) that are skipped but still need their `end`. */
  const stack: (FragmentDraft | null)[] = [];
  /** Calls waiting for their `return`. */
  const calls: { from: string; to: string }[] = [];
  let title: string | undefined;

  const addMessage = (kind: string, from: string, to: string, label: string) => {
    const id = makeId(label, `${from}-${to}`);
    messages.push({ id, kind, from, to, ...(label ? { label } : {}) });
    for (const open of stack) {
      if (!open) continue;
      open.first ??= id;
      open.last = id;
      const pending = open.else.at(-1);
      if (pending && !pending.at) pending.at = id;
    }
  };

  for (const line of statements(lines, issues)) {
    if (line.title) {
      title = line.title;
      continue;
    }
    const { text, no } = line;
    const decl = PARTICIPANT_DECL.exec(text);
    if (decl) {
      const [, word, first, second] = decl;
      const quotedFirst = first!.startsWith('"');
      const alias = quotedFirst ? (second ?? unquote(first!)) : first!;
      const name = quotedFirst ? unquote(first!) : second ? unquote(second) : first!;
      if (!participants.has(alias)) {
        participants.set(alias, { id: makeId(name, alias), kind: PARTICIPANT_WORDS[word!]!, name });
      }
      byName.set(name, alias);
      if (!['participant', 'actor', 'database'].includes(word!)) {
        issues.push(warn(no, `"${word}" is drawn as a participant.`));
      }
      continue;
    }
    if (/^(activate|deactivate)\b/.test(text) || text === 'autonumber') continue;
    const frag = FRAGMENT.exec(text);
    if (frag) {
      const label = frag[2]!.trim();
      const draft: FragmentDraft = {
        id: makeId(`${frag[1]} ${label}`, frag[1]!),
        kind: frag[1]!,
        ...(label ? { label } : {}),
        else: [],
      };
      fragments.push(draft);
      stack.push(draft);
      continue;
    }
    const section = /^(else|and)\b\s*(.*)$/.exec(text);
    if (section && stack.length) {
      stack.at(-1)?.else.push(section[2] ? { label: section[2].trim() } : {});
      continue;
    }
    if (/^group\b/.test(text)) {
      stack.push(null);
      issues.push(warn(no, '"group" is not imported; its messages are kept.'));
      continue;
    }
    if (/^end$/.test(text)) {
      stack.pop();
      continue;
    }
    const ret = /^return\b\s*(.*)$/.exec(text);
    if (ret) {
      const call = calls.pop();
      if (call) addMessage('reply', call.to, call.from, ret[1]!.trim());
      else issues.push(warn(no, '"return" has no call to answer.'));
      continue;
    }
    const msg = SEQUENCE_MESSAGE.exec(text);
    if (msg) {
      const [, left, arrow, right, label] = msg;
      const { kind, reversed } = SEQUENCE_ARROWS[arrow!]!;
      const a = ensure(left!).id;
      const b = ensure(right!).id;
      const [from, to] = reversed ? [b, a] : [a, b];
      addMessage(kind, from, to, (label ?? '').trim());
      if (kind !== 'reply') calls.push({ from, to });
      continue;
    }
    const word = text.split(/\s/)[0]!;
    issues.push(
      warn(
        no,
        `"${/^[\p{L}]/u.test(word) ? word : text}" is not imported.`,
        'Supported: participant/actor, ->, -->, return, alt/opt/loop/par/break/critical, else, end.',
      ),
    );
  }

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
  return buildDocument(
    'sequence',
    { ...options, ...(options.title ? {} : title ? { title } : {}) },
    'PlantUML sequence diagram',
    'plantuml',
    ops,
    issues,
  );
}

// ---------------------------------------------------------------------------------------------
// Import entry point
// ---------------------------------------------------------------------------------------------

const CLASS_SIGNAL = new RegExp(
  `^(abstract|class|interface|enum|annotation|struct|protocol|exception)\\s|` +
    `(<\\|--|--\\|>|<\\|\\.\\.|\\.\\.\\|>|\\*--|--\\*|\\bo--|--o\\b|\\.\\.>|<\\.\\.)`,
);
const SEQUENCE_SIGNAL = new RegExp(
  `^(${Object.keys(PARTICIPANT_WORDS)
    .filter((w) => w !== 'entity' && w !== 'database')
    .join('|')}|activate|deactivate|return|autonumber|alt|opt|loop|par|critical)\\b`,
);

/** Imports one PlantUML diagram (a .puml file: `@startuml` ... `@enduml`). */
export function importPlantuml(
  code: string,
  options: PlantumlImportOptions = {},
  startLine = 1,
): PlantumlImport {
  const issues: Issue[] = [];
  const lines = cleanLines(code, startLine, issues);
  const bodies = lines.map((l) => l.text);
  const isClass = bodies.some((t) => CLASS_SIGNAL.test(t));
  const isSequence =
    bodies.some((t) => SEQUENCE_SIGNAL.test(t)) || bodies.some((t) => SEQUENCE_MESSAGE.test(t));
  if (isClass) return importClass(lines, options, issues);
  if (isSequence) return importSequence(lines, options, issues);
  const at = lines[0]?.no ?? startLine;
  return {
    issues: [
      {
        severity: 'error',
        code: 'unsupported-syntax',
        path: `plantuml.line${at}`,
        message: lines.length
          ? `line ${at}: this is not a PlantUML class or sequence diagram.`
          : 'the file has no PlantUML diagram.',
        fix: 'Import class diagrams (class, interface, relations) or sequence diagrams (participant, ->).',
        line: at,
      },
    ],
  };
}
