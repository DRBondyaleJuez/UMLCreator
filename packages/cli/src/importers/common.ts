/**
 * Shared by the code importers (`dstudio import deps|classes|db`): files to skip, and writing a
 * generated document on top of an earlier import without losing what a person added by hand.
 */
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import {
  readDiagram,
  slugify,
  writeDiagram,
  type DiagramDocument,
  type Issue,
  type Step,
} from '@diagram/core';
import { AgentError } from '../agent.js';

/** What every code importer reports back. */
export interface CodeImportResult {
  file: string;
  ok: boolean;
  written: boolean;
  type: string;
  elements: number;
  relations: number;
  /** Things the importer left out on purpose (limits, unsupported syntax). */
  notes: string[];
  /** Set when an earlier file was updated: what was carried over. */
  kept?: { pins: number; steps: number; descriptions: number };
  removed?: { elements: number; relations: number };
  issues: Issue[];
}

export interface CodeImportFlags {
  out: string;
  title?: string;
  dryRun?: boolean;
}

export const SKIPPED_DIRS = new Set([
  'node_modules',
  'dist',
  'build',
  'coverage',
  '__fixtures__',
  '__tests__',
]);

export const isTestFile = (name: string) => /\.(test|spec)\.[cm]?[jt]sx?$/.test(name);

const byName = (a: { name: string }, b: { name: string }) =>
  a.name < b.name ? -1 : a.name > b.name ? 1 : 0;

/** Source files under `dir`, sorted, skipping tests, dist, node_modules and fixtures. */
export async function sourceFiles(dir: string, extensions: RegExp): Promise<string[]> {
  const found: string[] = [];
  const walk = async (current: string) => {
    const entries = await readdir(current, { withFileTypes: true }).catch(() => []);
    for (const entry of entries.sort(byName)) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) {
        if (!SKIPPED_DIRS.has(entry.name) && !entry.name.startsWith('.')) await walk(path);
      } else if (
        extensions.test(entry.name) &&
        !entry.name.endsWith('.d.ts') &&
        !isTestFile(entry.name)
      ) {
        found.push(path);
      }
    }
  };
  await walk(dir);
  return found;
}

export async function pathKind(path: string): Promise<'file' | 'dir'> {
  const info = await stat(path).catch(() => {
    throw new AgentError(`Cannot read '${path}'.`, 'Check the path.');
  });
  return info.isDirectory() ? 'dir' : 'file';
}

/** Gives every name a unique kebab-case id: the second "Foo" becomes `foo-2`. */
export class IdAllocator {
  private used = new Set<string>();
  allocate(label: string, fallback = 'item'): string {
    const base = slugify(label) || fallback;
    let id = base;
    for (let n = 2; this.used.has(id); n++) id = `${base}-${n}`;
    this.used.add(id);
    return id;
  }
}

function filterStep(step: Step, valid: Set<string>): Step {
  const next: Step = {};
  for (const key of ['show', 'hide', 'highlight', 'flow', 'pulse'] as const) {
    const list = step[key]?.filter((ref) => valid.has(ref));
    if (list && list.length > 0) next[key] = list;
  }
  if (step.highlightPath && valid.has(step.highlightPath.from) && valid.has(step.highlightPath.to))
    next.highlightPath = step.highlightPath;
  if (step.note !== undefined) next.note = step.note;
  return next;
}

/**
 * Lays a fresh import over an earlier version of the same file. Elements and relations are matched
 * by id; what stays: pinned positions, steps (minus references to ids that are gone), descriptions
 * the importer did not produce, relation animation, and the file's id, title, style and layout.
 * Anything no longer in the code is not in `fresh`, so it disappears.
 */
export function mergeReimport(
  fresh: DiagramDocument,
  old: DiagramDocument,
): {
  doc: DiagramDocument;
  kept: NonNullable<CodeImportResult['kept']>;
  removed: NonNullable<CodeImportResult['removed']>;
} {
  const elementIds = new Set(fresh.elements.map((e) => e.id));
  const relationIds = new Set(fresh.relations.map((r) => r.id));
  const valid = new Set([...elementIds, ...relationIds]);
  const doc = { ...fresh, id: old.id, title: old.title } as DiagramDocument;
  if (old.$schema !== undefined) doc.$schema = old.$schema;
  if (old.style) doc.style = old.style;
  if (old.description && !fresh.description) doc.description = old.description;

  let pins = 0;
  if (old.layout) {
    const pinned = Object.fromEntries(
      Object.entries(old.layout.pinned ?? {}).filter(([id]) => elementIds.has(id)),
    );
    pins = Object.keys(pinned).length;
    const { pinned: _dropped, ...rest } = old.layout;
    doc.layout = { ...rest, ...(pins > 0 ? { pinned } : {}) };
  }
  let steps = 0;
  if (old.steps && old.steps.length > 0) {
    doc.steps = old.steps.map((s) => filterStep(s, valid));
    steps = doc.steps.length;
  }

  let descriptions = 0;
  const oldElements = new Map(old.elements.map((e) => [e.id, e]));
  doc.elements = fresh.elements.map((e) => {
    const before = oldElements.get(e.id);
    if (before?.description && !e.description) {
      descriptions++;
      return { ...e, description: before.description };
    }
    return e;
  }) as DiagramDocument['elements'];
  const oldRelations = new Map(old.relations.map((r) => [r.id, r]));
  doc.relations = fresh.relations.map((r) => {
    const before = oldRelations.get(r.id);
    if (!before) return r;
    const next = { ...r };
    if (before.animate) next.animate = before.animate;
    if (before.description && !r.description) {
      descriptions++;
      next.description = before.description;
    }
    return next;
  }) as DiagramDocument['relations'];

  return {
    doc,
    kept: { pins, steps, descriptions },
    removed: {
      elements: old.elements.filter((e) => !elementIds.has(e.id)).length,
      relations: old.relations.filter((r) => !relationIds.has(r.id)).length,
    },
  };
}

/** Writes `fresh` to `flags.out`, merging with the file already there if there is one. */
export async function writeImported(
  fresh: DiagramDocument,
  flags: CodeImportFlags,
  notes: string[],
): Promise<CodeImportResult> {
  let doc = fresh;
  let leadingComment: string | undefined;
  let kept: CodeImportResult['kept'];
  let removed: CodeImportResult['removed'];
  const existing = await readFile(flags.out, 'utf8').catch(() => undefined);
  if (existing !== undefined) {
    const read = readDiagram(existing);
    if (!read.doc || read.issues.some((i) => i.severity === 'error')) {
      throw new AgentError(
        `'${flags.out}' exists but has errors, so its pins and steps cannot be kept.`,
        `Run \`dstudio validate ${flags.out}\` and fix it, or delete it to start over.`,
        'invalid-diagram',
      );
    }
    if (read.doc.type !== fresh.type) {
      throw new AgentError(
        `'${flags.out}' is a ${read.doc.type} diagram, but this import makes a ${fresh.type} diagram.`,
        'Pass another --out.',
        'exists',
      );
    }
    ({ doc, kept, removed } = mergeReimport(fresh, read.doc));
    leadingComment = read.leadingComment;
  }
  const text = writeDiagram(doc, { leadingComment });
  const check = readDiagram(text);
  const ok = !!check.doc && !check.issues.some((i) => i.severity === 'error');
  const result: CodeImportResult = {
    file: flags.out,
    ok,
    written: false,
    type: doc.type,
    elements: doc.elements.length,
    relations: doc.relations.length,
    notes,
    ...(kept ? { kept } : {}),
    ...(removed ? { removed } : {}),
    issues: check.issues,
  };
  if (ok && !flags.dryRun) {
    await mkdir(dirname(flags.out), { recursive: true });
    await writeFile(flags.out, text, 'utf8');
    result.written = true;
  }
  return result;
}
