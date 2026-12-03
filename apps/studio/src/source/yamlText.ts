/**
 * Reading the diagram file's text line by line, without a YAML parser, for the source editor:
 * where each element's block is (to highlight it), and what could be typed at the cursor
 * (autocomplete). Files written by core.writeDiagram have a fixed shape, which makes this simple.
 */
import { DIAGRAM_TYPES, DIAGRAM_TYPE_NAMES, type DiagramDocument } from '@diagram/core';

export interface ItemBlock {
  id: string;
  group: 'elements' | 'relations';
  /** First and last line of the block, 1-based and inclusive. */
  fromLine: number;
  toLine: number;
}

const indentOf = (line: string) => line.length - line.trimStart().length;
const TOP_KEY = /^([A-Za-z$][\w$]*):/;

/** The `- id: ...` blocks under `elements:` and `relations:`. */
export function findItemBlocks(text: string): ItemBlock[] {
  const lines = text.split('\n');
  const blocks: ItemBlock[] = [];
  let section: string | null = null;
  let current: ItemBlock | null = null;
  const close = (lastLine: number) => {
    if (current) {
      // Trailing blank lines belong to the gap, not the block.
      let end = lastLine;
      while (end > current.fromLine && lines[end - 1]!.trim() === '') end--;
      current.toLine = end;
      blocks.push(current);
      current = null;
    }
  };
  lines.forEach((line, i) => {
    const lineNo = i + 1;
    const top = TOP_KEY.exec(line);
    if (top && indentOf(line) === 0) {
      close(lineNo - 1);
      section = top[1]!;
      return;
    }
    const item = /^(\s*)- id:\s*['"]?([^'"\s#]+)/.exec(line);
    if (item && (section === 'elements' || section === 'relations')) {
      close(lineNo - 1);
      current = { id: item[2]!, group: section, fromLine: lineNo, toLine: lineNo };
    }
  });
  close(lines.length);
  return blocks;
}

/** The block containing a line, if any. */
export function blockAtLine(blocks: readonly ItemBlock[], line: number): ItemBlock | undefined {
  return blocks.find((b) => line >= b.fromLine && line <= b.toLine);
}

export interface CompletionContext {
  /** Offset in the text where the completed word starts. */
  from: number;
  options: { label: string; detail?: string; apply?: string }[];
}

const TOP_LEVEL_KEYS = [
  '$schema',
  'version',
  'id',
  'type',
  'title',
  'description',
  'elements',
  'relations',
  'style',
  'layout',
  'steps',
];
const NESTED_KEYS: Record<string, string[]> = {
  style: ['theme', 'legend'],
  layout: ['engine', 'direction', 'pinned'],
  steps: ['show', 'hide', 'highlight', 'note'],
};
const VALUE_CHOICES: Record<string, readonly string[]> = {
  engine: ['elk-layered'],
  direction: ['down', 'right', 'up', 'left'],
  theme: ['default', 'light', 'dark'],
  legend: ['true', 'false'],
};

function sectionAt(lines: string[], lineIndex: number): string | null {
  for (let i = lineIndex; i >= 0; i--) {
    const top = TOP_KEY.exec(lines[i]!);
    if (top && indentOf(lines[i]!) === 0) return i === lineIndex ? null : top[1]!;
  }
  return null;
}

function schemaKeys(schema: unknown): string[] {
  const shape = (schema as { shape?: Record<string, unknown> }).shape;
  return shape ? Object.keys(shape) : [];
}

/**
 * What can be typed at `pos`: keys that fit the current section, or values for `type`, `kind`,
 * `from`/`to`, step id lists and layout/style settings. `doc` is the last valid document, used
 * for the diagram type and the existing ids.
 */
export function completionsAt(
  text: string,
  pos: number,
  doc: DiagramDocument | null,
): CompletionContext | null {
  const before = text.slice(0, pos);
  const lines = before.split('\n');
  const lineIndex = lines.length - 1;
  const line = lines[lineIndex]!;
  const allLines = text.split('\n');
  const section = sectionAt(allLines, lineIndex);
  const type = doc?.type;
  const ids = doc ? [...doc.elements.map((e) => e.id), ...doc.relations.map((r) => r.id)] : [];
  const elementIds = doc ? doc.elements.map((e) => e.id) : [];

  // A value after `key: ` (or inside `[...]` for step lists).
  const valueMatch = /^(\s*(?:- )?)([\w$]+):\s*(\[?[^\]]*?)([\w.$-]*)$/.exec(line);
  if (valueMatch) {
    const key = valueMatch[2]!;
    const word = valueMatch[4]!;
    const from = pos - word.length;
    let choices: readonly string[] = [];
    if (key === 'type') choices = DIAGRAM_TYPE_NAMES;
    else if (key === 'kind' && type) {
      choices =
        section === 'relations'
          ? DIAGRAM_TYPES[type].relationKinds
          : DIAGRAM_TYPES[type].elementKinds;
    } else if (key === 'from' || key === 'to') choices = section === 'relations' ? elementIds : [];
    else if (['show', 'hide', 'highlight'].includes(key)) choices = ids;
    else choices = VALUE_CHOICES[key] ?? [];
    if (choices.length === 0) return null;
    return { from, options: choices.map((label) => ({ label, detail: key })) };
  }

  // A key at the start of a line.
  const keyMatch = /^(\s*)(- )?([\w$]*)$/.exec(line);
  if (!keyMatch) return null;
  const indent = keyMatch[1]!.length + (keyMatch[2]?.length ?? 0);
  const word = keyMatch[3]!;
  let keys: string[] = [];
  if (indent === 0) keys = TOP_LEVEL_KEYS;
  else if (section === 'elements' && type) keys = schemaKeys(DIAGRAM_TYPES[type].elementSchema);
  else if (section === 'relations' && type) keys = schemaKeys(DIAGRAM_TYPES[type].relationSchema);
  else if (section && NESTED_KEYS[section]) keys = NESTED_KEYS[section]!;
  if (keys.length === 0) return null;
  return {
    from: pos - word.length,
    options: keys.map((key) => ({ label: key, apply: `${key}: `, detail: section ?? 'diagram' })),
  };
}
