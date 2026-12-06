/**
 * `dstudio import deps <path>`: one `package` diagram of the workspace. One box per workspace
 * package; an arrow from A to B when A lists B in `dependencies` (kind `dependency`) or only
 * imports it in its non-test source (kind `import`).
 */
import { readFile, readdir } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import type { DiagramDocument } from '@diagram/core';
import ts from 'typescript';
import { AgentError } from '../agent.js';
import {
  IdAllocator,
  pathKind,
  sourceFiles,
  writeImported,
  type CodeImportFlags,
  type CodeImportResult,
} from './common.js';

interface PackageJson {
  name?: string;
  description?: string;
  workspaces?: string[] | { packages?: string[] };
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
}

interface WorkspacePackage {
  name: string;
  dir: string;
  description?: string;
  declared: Set<string>;
}

async function readJson(file: string): Promise<PackageJson | undefined> {
  const text = await readFile(file, 'utf8').catch(() => undefined);
  if (text === undefined) return undefined;
  try {
    return JSON.parse(text) as PackageJson;
  } catch {
    throw new AgentError(`'${file}' is not valid JSON.`, 'Fix the file and try again.');
  }
}

/** The `packages:` list of a pnpm-workspace.yaml (the only part we need; no YAML parser). */
export function parseWorkspaceGlobs(yamlText: string): string[] {
  const globs: string[] = [];
  let inPackages = false;
  for (const raw of yamlText.split(/\r?\n/)) {
    const line = raw.replace(/\s+#.*$/, '').trimEnd();
    if (/^packages\s*:/.test(line)) {
      inPackages = true;
      continue;
    }
    if (inPackages) {
      const item = /^\s*-\s*['"]?([^'"]+?)['"]?\s*$/.exec(line);
      if (item) globs.push(item[1]!);
      else if (/^\S/.test(line)) inPackages = false;
    }
  }
  return globs;
}

/** Expands `dir/*` and plain `dir` patterns (what pnpm and npm workspaces use in practice). */
async function expandGlob(root: string, glob: string): Promise<string[]> {
  if (glob.startsWith('!')) return [];
  const clean = glob.replace(/^\.\//, '').replace(/\/+$/, '');
  if (!/[*?]/.test(clean)) return [join(root, clean)];
  const star = /^(.*)\/\*\*?$/.exec(clean);
  if (!star || /[*?]/.test(star[1]!)) return [];
  const base = join(root, star[1]!);
  const entries = await readdir(base, { withFileTypes: true }).catch(() => []);
  return entries
    .filter((e) => e.isDirectory() && e.name !== 'node_modules')
    .map((e) => join(base, e.name));
}

async function findPackages(root: string): Promise<WorkspacePackage[]> {
  const rootJson = await readJson(join(root, 'package.json'));
  let globs: string[] = [];
  const yamlText = await readFile(join(root, 'pnpm-workspace.yaml'), 'utf8').catch(() => undefined);
  if (yamlText !== undefined) globs = parseWorkspaceGlobs(yamlText);
  else if (rootJson?.workspaces) {
    globs = Array.isArray(rootJson.workspaces)
      ? rootJson.workspaces
      : (rootJson.workspaces.packages ?? []);
  }
  if (globs.length === 0) {
    throw new AgentError(
      `'${root}' has no workspaces.`,
      'Point at a folder with a pnpm-workspace.yaml or a package.json "workspaces" list.',
      'bad-input',
    );
  }
  const dirs = new Set<string>();
  for (const glob of globs) for (const dir of await expandGlob(root, glob)) dirs.add(dir);
  const packages: WorkspacePackage[] = [];
  for (const dir of [...dirs].sort()) {
    const json = await readJson(join(dir, 'package.json'));
    if (!json?.name) continue;
    packages.push({
      name: json.name,
      dir,
      ...(json.description ? { description: json.description } : {}),
      declared: new Set([
        ...Object.keys(json.dependencies ?? {}),
        ...Object.keys(json.optionalDependencies ?? {}),
      ]),
    });
  }
  return packages;
}

/** Package names a file imports (static, dynamic and require), as written in the source. */
export function importedSpecifiers(text: string): string[] {
  return ts.preProcessFile(text, true, true).importedFiles.map((f) => f.fileName);
}

async function importedPackages(pkg: WorkspacePackage, names: string[]): Promise<Set<string>> {
  const srcDir = join(pkg.dir, 'src');
  const hasSrc = await pathKind(srcDir).then(
    (k) => k === 'dir',
    () => false,
  );
  const files = await sourceFiles(hasSrc ? srcDir : pkg.dir, /\.(?:[cm]?[jt]sx?)$/);
  const found = new Set<string>();
  for (const file of files) {
    const text = await readFile(file, 'utf8');
    for (const spec of importedSpecifiers(text)) {
      const target = names.find((n) => spec === n || spec.startsWith(`${n}/`));
      if (target && target !== pkg.name) found.add(target);
    }
  }
  return found;
}

export async function importDeps(root: string, flags: CodeImportFlags): Promise<CodeImportResult> {
  if ((await pathKind(root)) !== 'dir') {
    throw new AgentError(`'${root}' is not a folder.`, 'Pass the workspace root folder.');
  }
  const packages = await findPackages(root);
  const rootName = (await readJson(join(root, 'package.json')))?.name ?? basename(resolve(root));
  if (packages.length === 0) {
    throw new AgentError(
      `No workspace packages found under '${root}'.`,
      'Each package needs a package.json with a "name".',
      'bad-input',
    );
  }
  const names = packages.map((p) => p.name);
  const ids = new IdAllocator();
  // Short ids ("core" for "@diagram/core"); the full name is the box label.
  const idOf = new Map<string, string>();
  for (const pkg of packages) idOf.set(pkg.name, ids.allocate(pkg.name.replace(/^@[^/]+\//, '')));

  const doc = {
    version: 1,
    id: 'dependencies',
    type: 'package',
    title: flags.title ?? `Dependencies of ${rootName}`,
    elements: packages.map((pkg) => ({
      id: idOf.get(pkg.name)!,
      kind: 'package',
      name: pkg.name,
      ...(pkg.description ? { description: pkg.description } : {}),
    })),
    relations: [] as { id: string; kind: string; from: string; to: string }[],
  };
  let imports = 0;
  for (const pkg of packages) {
    const used = await importedPackages(pkg, names);
    for (const target of names) {
      if (target === pkg.name) continue;
      const declared = pkg.declared.has(target);
      if (!declared && !used.has(target)) continue;
      if (!declared) imports++;
      doc.relations.push({
        id: `${idOf.get(pkg.name)}-${idOf.get(target)}`,
        kind: declared ? 'dependency' : 'import',
        from: idOf.get(pkg.name)!,
        to: idOf.get(target)!,
      });
    }
  }
  const notes = [
    'Only packages named in the workspace are shown; npm libraries are left out.',
    'devDependencies and test files are ignored.',
  ];
  if (imports > 0) notes.push(`${imports} import-only relations (not listed in package.json).`);
  return writeImported(doc as unknown as DiagramDocument, flags, notes);
}
