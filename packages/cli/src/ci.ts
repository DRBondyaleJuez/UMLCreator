/**
 * `dstudio ci`: what the GitHub Action (action.yml) runs.
 *
 * - `render`: find every *.diagram.yaml, validate it, and draw it into an output folder.
 * - `diff`: for a pull request, draw the before (base commit) and after (working tree) version of
 *   each changed diagram as PNG, and write the Markdown of a comment that shows them side by side.
 *
 * Git is called as a program (`git diff`, `git show`), so this works in any checkout.
 */
import { execFile } from 'node:child_process';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import { readDiagram, type Issue } from '@diagram/core';
import { renderDiagram, type ThemeName } from '@diagram/render';
import { svgToPng } from './png.js';

const run = promisify(execFile);
const DIAGRAM = /\.diagram\.ya?ml$/i;
const SKIP = new Set(['node_modules', '.git', 'dist', 'coverage']);
/** Marks the comment, so a new push updates it instead of adding another. */
export const COMMENT_MARKER = '<!-- diagram-studio-diff -->';
/** GitHub comments get long; past this many diagrams the rest are listed without images. */
export const MAX_PREVIEWS = 20;

const posix = (path: string) => path.split(sep).join('/');

/** Every *.diagram.yaml under `folders` (relative to `cwd`), as sorted POSIX paths. */
export async function findDiagrams(cwd: string, folders: string[]): Promise<string[]> {
  const found = new Set<string>();
  const walk = async (dir: string): Promise<void> => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!SKIP.has(entry.name) && !entry.name.startsWith('.')) await walk(join(dir, entry.name));
      } else if (DIAGRAM.test(entry.name)) {
        found.add(posix(relative(cwd, join(dir, entry.name))));
      }
    }
  };
  for (const folder of folders.length ? folders : ['.']) await walk(resolve(cwd, folder));
  return [...found].sort();
}

/** `docs/a.diagram.yaml` → `docs/a` (outputs keep the folder layout). */
export function stem(path: string): string {
  return path.replace(DIAGRAM, '');
}

export interface RenderedFile {
  file: string;
  ok: boolean;
  out?: string;
  issues: Issue[];
  error?: string;
}

/** Validates and draws each file into `outDir`, mirroring its folders. */
export async function renderFiles(
  cwd: string,
  files: string[],
  outDir: string,
  { format = 'svg', theme }: { format?: 'svg' | 'png'; theme?: ThemeName } = {},
): Promise<RenderedFile[]> {
  const results: RenderedFile[] = [];
  for (const file of files) {
    const text = await readFile(resolve(cwd, file), 'utf8');
    const read = readDiagram(text);
    const errors = read.issues.filter((i) => i.severity === 'error');
    if (!read.doc || errors.length > 0) {
      results.push({ file, ok: false, issues: read.issues });
      continue;
    }
    try {
      const svg = await renderDiagram(read.doc, theme ? { theme } : {});
      const out = posix(join(outDir, `${stem(file)}.${format}`));
      await mkdir(dirname(resolve(cwd, out)), { recursive: true });
      await writeFile(resolve(cwd, out), format === 'png' ? svgToPng(svg).png : svg);
      results.push({ file, ok: true, out, issues: read.issues });
    } catch (error) {
      results.push({ file, ok: false, issues: read.issues, error: String(error) });
    }
  }
  return results;
}

export type ChangeStatus = 'added' | 'modified' | 'deleted' | 'renamed';

export interface Change {
  status: ChangeStatus;
  path: string;
  /** For renames: the path in the base commit. */
  oldPath?: string;
}

/** Reads `git diff --name-status -M` output, keeping diagram files only. */
export function parseNameStatus(output: string): Change[] {
  const changes: Change[] = [];
  for (const line of output.split('\n')) {
    const [code = '', first = '', second] = line.trim().split('\t');
    const kind = code[0];
    if (kind === 'R' && second && (DIAGRAM.test(second) || DIAGRAM.test(first))) {
      changes.push({ status: 'renamed', path: second, oldPath: first });
    } else if (kind && 'AMD'.includes(kind) && DIAGRAM.test(first)) {
      const status = kind === 'A' ? 'added' : kind === 'D' ? 'deleted' : 'modified';
      changes.push({ status, path: first });
    }
  }
  return changes.sort((a, b) => a.path.localeCompare(b.path));
}

/** One side of a change: the PNG drawn, or why there is none. */
export interface Side {
  image?: string;
  problem?: string;
}

export interface RenderedChange extends Change {
  before: Side;
  after: Side;
}

type Git = (args: string[]) => Promise<string>;

const gitIn =
  (cwd: string): Git =>
  async (args) =>
    (await run('git', args, { cwd, maxBuffer: 64 * 1024 * 1024 })).stdout;

async function drawSide(
  text: string | null,
  out: string,
  cwd: string,
  theme: ThemeName | undefined,
): Promise<Side> {
  if (text === null) return {};
  const read = readDiagram(text);
  const error = read.issues.find((i) => i.severity === 'error');
  if (!read.doc || error) return { problem: error?.message ?? 'the file could not be read' };
  const svg = await renderDiagram(read.doc, theme ? { theme } : {});
  await mkdir(dirname(resolve(cwd, out)), { recursive: true });
  await writeFile(resolve(cwd, out), svgToPng(svg, { scale: 1.5 }).png);
  return { image: posix(out) };
}

/**
 * Draws the before and after of each diagram changed since `base`. Before comes from git
 * (`git show base:path`), after from the files on disk (the pull request's checkout).
 */
export async function renderChanges(
  cwd: string,
  base: string,
  outDir: string,
  { theme, git = gitIn(cwd) }: { theme?: ThemeName; git?: Git } = {},
): Promise<RenderedChange[]> {
  const changes = parseNameStatus(await git(['diff', '--name-status', '-M', base, '--']));
  const rendered: RenderedChange[] = [];
  for (const change of changes) {
    const name = stem(change.path).replace(/\//g, '__');
    const oldText =
      change.status === 'added'
        ? null
        : await git(['show', `${base}:${change.oldPath ?? change.path}`]).catch(() => null);
    const newText =
      change.status === 'deleted'
        ? null
        : await readFile(resolve(cwd, change.path), 'utf8').catch(() => null);
    rendered.push({
      ...change,
      before: await drawSide(oldText, join(outDir, `${name}.before.png`), cwd, theme),
      after: await drawSide(newText, join(outDir, `${name}.after.png`), cwd, theme),
    });
  }
  return rendered;
}

/** The pull request comment: a table with the before and after image of each diagram. */
export function diffComment(
  changes: RenderedChange[],
  imageUrl: (image: string) => string,
  { commit }: { commit?: string } = {},
): string {
  const cell = (side: Side, empty: string) =>
    side.image
      ? `<img src="${imageUrl(side.image)}" width="420" alt="">`
      : side.problem
        ? `⚠️ not drawn: ${side.problem.replace(/\|/g, '\\|').replace(/\n/g, ' ')}`
        : empty;
  const shown = changes.slice(0, MAX_PREVIEWS);
  const lines = [
    COMMENT_MARKER,
    `### Diagram changes (${changes.length})`,
    '',
    '| Diagram | Before | After |',
    '| --- | --- | --- |',
    ...shown.map((change) => {
      const label =
        change.status === 'renamed'
          ? `\`${change.oldPath}\` → \`${change.path}\``
          : `\`${change.path}\``;
      return `| ${label}<br>${change.status} | ${cell(change.before, '_new_')} | ${cell(change.after, '_deleted_')} |`;
    }),
  ];
  if (changes.length > shown.length) {
    lines.push('', `And ${changes.length - shown.length} more without previews:`);
    lines.push(...changes.slice(MAX_PREVIEWS).map((c) => `- \`${c.path}\` (${c.status})`));
  }
  lines.push(
    '',
    `<sub>Drawn by Diagram Studio${commit ? ` for ${commit.slice(0, 7)}` : ''}.</sub>`,
    '',
  );
  return lines.join('\n');
}
