/**
 * The `dstudio import deps|classes|db` subcommands. Kept out of cli.ts: it gets the few helpers it
 * needs from there through `CodeImportContext`.
 */
import { relative, resolve } from 'node:path';
import type { Issue } from '@diagram/core';
import { InvalidArgumentError, type Command } from 'commander';
import { importClasses } from './classes.js';
import type { CodeImportResult } from './common.js';
import { importDb } from './db.js';
import { importDeps } from './deps.js';

export interface CodeImportContext {
  cwd: string;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  /** Sets the exit code. */
  setExit: (code: number) => void;
  /** Prints an AgentError as text or JSON and returns the exit code. */
  reportError: (error: unknown, json: boolean | undefined) => number;
  formatIssue: (file: string, issue: Issue) => string;
  /** Exit code for "the diagram has errors". */
  diagramErrorsCode: number;
}

interface CommonFlags {
  out?: string;
  title?: string;
  dryRun?: boolean;
  json?: boolean;
}

const nonNegativeInt = (value: string) => {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0)
    throw new InvalidArgumentError('must be a whole number, 0 or more');
  return n;
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function registerCodeImports(importCommand: Command, ctx: CodeImportContext): void {
  const show = (r: CodeImportResult, flags: CommonFlags) => {
    const file = relative(ctx.cwd, r.file).replace(/\\/g, '/');
    if (flags.json) {
      ctx.stdout(`${JSON.stringify({ ok: r.ok, files: [{ ...r, file }] }, null, 2)}\n`);
    } else {
      for (const issue of r.issues) ctx.stderr(ctx.formatIssue(file, issue));
      for (const note of r.notes) ctx.stderr(`note: ${note}\n`);
      const what = `${r.type}, ${plural(r.elements, 'element')}, ${plural(r.relations, 'relation')}`;
      if (!r.ok) ctx.stderr(`${file}: not written\n`);
      else {
        const verb = r.kept ? 'Updated' : 'Created';
        ctx.stdout(r.written ? `${verb} ${file} (${what})\n` : `OK (dry run): ${file} (${what})\n`);
        if (r.kept)
          ctx.stdout(
            `Kept ${plural(r.kept.pins, 'pin')}, ${plural(r.kept.steps, 'step')}; dropped ${plural(r.removed!.elements, 'element')} and ${plural(r.removed!.relations, 'relation')} no longer in the source\n`,
          );
      }
    }
    if (!r.ok) ctx.setExit(ctx.diagramErrorsCode);
  };

  const command = (name: string, description: string, arg: string, argHelp: string, def: string) =>
    importCommand
      .command(name)
      .description(description)
      .argument(arg, argHelp)
      .option('--out <file>', `output file; updated in place if it exists (default: ${def})`)
      .option('--title <title>', 'diagram title')
      .option('--dry-run', 'check without writing the file')
      .option('--json', 'print machine-readable JSON');

  const run = async (
    flags: CommonFlags,
    defaultName: string,
    work: (out: string) => Promise<CodeImportResult>,
  ) => {
    try {
      const out = resolve(ctx.cwd, flags.out ?? defaultName);
      show(await work(out), flags);
    } catch (error) {
      ctx.setExit(ctx.reportError(error, flags.json));
    }
  };

  command(
    'deps',
    'import a workspace as a package diagram (package.json dependencies and imports)',
    '<path>',
    'the workspace root folder',
    'deps.diagram.yaml',
  ).action((path: string, flags: CommonFlags) =>
    run(flags, 'deps.diagram.yaml', (out) =>
      importDeps(resolve(ctx.cwd, path), {
        out,
        ...(flags.title ? { title: flags.title } : {}),
        ...(flags.dryRun ? { dryRun: true } : {}),
      }),
    ),
  );

  command(
    'classes',
    'import TypeScript classes, interfaces and enums as a class diagram',
    '<path>',
    'a .ts file or a folder',
    'classes.diagram.yaml',
  )
    .option('--all', 'include declarations that are not exported')
    .option('--types', 'include exported object type aliases as classes')
    .option(
      '--max <n>',
      'show the n most connected declarations (0 = all; default 40)',
      nonNegativeInt,
    )
    .option('--members <n>', 'members listed per box (0 = all; default 12)', nonNegativeInt)
    .action(
      (
        path: string,
        flags: CommonFlags & { all?: boolean; types?: boolean; max?: number; members?: number },
      ) =>
        run(flags, 'classes.diagram.yaml', (out) =>
          importClasses(resolve(ctx.cwd, path), {
            out,
            ...(flags.title ? { title: flags.title } : {}),
            ...(flags.dryRun ? { dryRun: true } : {}),
            ...(flags.all ? { all: true } : {}),
            ...(flags.types ? { types: true } : {}),
            ...(flags.max !== undefined ? { max: flags.max } : {}),
            ...(flags.members !== undefined ? { members: flags.members } : {}),
          }),
        ),
    );

  command(
    'db',
    'import a Prisma schema or SQL DDL file as an ER diagram',
    '<file>',
    'a .prisma or .sql file',
    'db.diagram.yaml',
  ).action((path: string, flags: CommonFlags) =>
    run(flags, 'db.diagram.yaml', (out) =>
      importDb(resolve(ctx.cwd, path), {
        out,
        ...(flags.title ? { title: flags.title } : {}),
        ...(flags.dryRun ? { dryRun: true } : {}),
      }),
    ),
  );
}
