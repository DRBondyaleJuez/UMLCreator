/**
 * The `dstudio` command. Built with commander, a small library that parses arguments, checks
 * option values and prints `--help`.
 *
 * Every command takes `--json` for machine-readable output (agents and CI), and exits with:
 *   0  success
 *   1  the diagram has errors (details printed)
 *   2  a file could not be read or written, or the command line was wrong
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { readDiagram, type DiagramDocument, type Issue } from '@diagram/core';
import { renderDiagram, THEME_NAMES, type ThemeName } from '@diagram/render';
import { Command, CommanderError, InvalidArgumentError, Option } from 'commander';
import { svgToPng } from './png.js';

export interface CliIo {
  /** Directory relative paths are resolved against. */
  cwd: string;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
}

export const EXIT = { ok: 0, diagramErrors: 1, failure: 2 } as const;

export const CLI_VERSION = '0.1.0';

function defaultIo(): CliIo {
  return {
    // `pnpm dstudio` runs from the repo root; INIT_CWD is where the user typed the command.
    cwd: process.env.INIT_CWD ?? process.cwd(),
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
  };
}

interface FileCheck {
  file: string;
  ok: boolean;
  /** Set when the file could not be read at all. */
  error?: string;
  issues: Issue[];
  doc?: DiagramDocument;
}

async function checkFile(io: CliIo, file: string): Promise<FileCheck> {
  let text: string;
  try {
    text = await readFile(resolve(io.cwd, file), 'utf8');
  } catch (error) {
    return { file, ok: false, error: `cannot read file (${errorCode(error)})`, issues: [] };
  }
  const result = readDiagram(text);
  const ok = result.ok && !result.issues.some((i) => i.severity === 'error');
  return { file, ok, issues: result.issues, ...(result.doc ? { doc: result.doc } : {}) };
}

function errorCode(error: unknown): string {
  return error instanceof Error && 'code' in error ? String(error.code) : String(error);
}

/** `file:12: error [unknown-reference] relations[1].to: message` plus an indented fix line. */
export function formatIssue(file: string, issue: Issue): string {
  const where = issue.line ? `${file}:${issue.line}` : file;
  const head = `${where}: ${issue.severity} [${issue.code}] ${issue.path}: ${issue.message}`;
  return issue.fix ? `${head}\n    fix: ${issue.fix}\n` : `${head}\n`;
}

function countBy(checks: FileCheck[], severity: Issue['severity']): number {
  return checks.reduce((n, c) => n + c.issues.filter((i) => i.severity === severity).length, 0);
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

function printChecks(io: CliIo, checks: FileCheck[], write: (text: string) => void): void {
  for (const check of checks) {
    if (check.error) write(`${check.file}: error ${check.error}\n`);
    else if (check.issues.length === 0) write(`${check.file}: ok\n`);
    else for (const issue of check.issues) write(formatIssue(check.file, issue));
  }
}

function jsonCheck(check: FileCheck) {
  return {
    file: check.file,
    ok: check.ok,
    ...(check.error ? { error: check.error } : {}),
    issues: check.issues,
  };
}

interface RenderFlags {
  format?: 'svg' | 'png';
  theme?: ThemeName;
  out?: string;
  legend?: boolean;
  scale: number;
  json?: boolean;
}

/** `examples/a.diagram.yaml` → `examples/a.svg`. */
export function defaultOutPath(file: string, format: 'svg' | 'png'): string {
  const base = file.replace(/\.diagram\.ya?ml$/i, '').replace(/\.ya?ml$/i, '');
  return `${base}.${format}`;
}

function svgSize(svg: string): { width: number; height: number } {
  const match = /<svg[^>]*\swidth="(\d+)"[^>]*\sheight="(\d+)"/.exec(svg);
  return { width: Number(match?.[1] ?? 0), height: Number(match?.[2] ?? 0) };
}

export function createProgram(io: CliIo, setExit: (code: number) => void): Command {
  const program = new Command('dstudio')
    .description('Validate and render *.diagram.yaml files.')
    .version(CLI_VERSION)
    .showHelpAfterError()
    .configureOutput({ writeOut: io.stdout, writeErr: io.stderr })
    .exitOverride();

  program
    .command('validate')
    .description('check diagram files and print every issue with a suggested fix')
    .argument('<files...>', 'one or more *.diagram.yaml files')
    .option('--json', 'print machine-readable JSON')
    .action(async (files: string[], flags: { json?: boolean }) => {
      const checks = await Promise.all(files.map((file) => checkFile(io, file)));
      const errors = countBy(checks, 'error') + checks.filter((c) => c.error).length;
      const warnings = countBy(checks, 'warning');
      if (flags.json) {
        io.stdout(
          `${JSON.stringify({ ok: errors === 0, errors, warnings, files: checks.map(jsonCheck) }, null, 2)}\n`,
        );
      } else {
        printChecks(io, checks, io.stdout);
        io.stdout(
          `${plural(checks.length, 'file')} checked: ${plural(errors, 'error')}, ${plural(warnings, 'warning')}\n`,
        );
      }
      if (checks.some((c) => c.error)) setExit(EXIT.failure);
      else if (errors > 0) setExit(EXIT.diagramErrors);
    });

  program
    .command('render')
    .description('draw a diagram as SVG or PNG')
    .argument('<file>', 'a *.diagram.yaml file')
    .addOption(
      new Option('-f, --format <format>', 'output format (default: from --out, else svg)').choices([
        'svg',
        'png',
      ]),
    )
    .addOption(
      new Option('-t, --theme <theme>', "colour theme (default: the file's style.theme)").choices(
        THEME_NAMES,
      ),
    )
    .option('-o, --out <path>', 'output file (default: next to the input, e.g. a.svg)')
    .option('--legend', 'draw the legend')
    .option('--no-legend', "don't draw the legend (default: the file's style.legend)")
    .option(
      '--scale <n>',
      'PNG pixel density',
      (value) => {
        const n = Number(value);
        if (!(n > 0 && n <= 8)) throw new InvalidArgumentError('Use a number from 0.1 to 8.');
        return n;
      },
      2,
    )
    .option('--json', 'print machine-readable JSON')
    .action(async (file: string, flags: RenderFlags) => {
      const check = await checkFile(io, file);
      if (!check.ok || !check.doc) {
        if (flags.json) io.stdout(`${JSON.stringify(jsonCheck(check), null, 2)}\n`);
        else {
          printChecks(io, [check], io.stderr);
          io.stderr(`Not rendered: fix the errors above first.\n`);
        }
        setExit(check.error ? EXIT.failure : EXIT.diagramErrors);
        return;
      }
      const format = flags.format ?? (flags.out?.toLowerCase().endsWith('.png') ? 'png' : 'svg');
      const out = flags.out ?? defaultOutPath(file, format);
      const svg = await renderDiagram(check.doc, {
        ...(flags.theme ? { theme: flags.theme } : {}),
        ...(flags.legend !== undefined ? { legend: flags.legend } : {}),
      });
      let bytes: Buffer;
      let size: { width: number; height: number };
      if (format === 'png') {
        const result = svgToPng(svg, { scale: flags.scale });
        bytes = result.png;
        size = { width: result.width, height: result.height };
      } else {
        bytes = Buffer.from(svg, 'utf8');
        size = svgSize(svg);
      }
      try {
        const outPath = resolve(io.cwd, out);
        await mkdir(dirname(outPath), { recursive: true });
        await writeFile(outPath, bytes);
      } catch (error) {
        io.stderr(`${out}: error cannot write file (${errorCode(error)})\n`);
        setExit(EXIT.failure);
        return;
      }
      const warnings = check.issues.filter((i) => i.severity === 'warning');
      if (flags.json) {
        io.stdout(
          `${JSON.stringify({ ok: true, file, out, format, ...size, bytes: bytes.length, issues: warnings }, null, 2)}\n`,
        );
      } else {
        for (const issue of warnings) io.stderr(formatIssue(file, issue));
        io.stdout(`Wrote ${out} (${format}, ${size.width}×${size.height})\n`);
      }
    });

  return program;
}

/** Runs `dstudio` with the arguments after the command name; resolves to the exit code. */
export async function runCli(args: readonly string[], io: CliIo = defaultIo()): Promise<number> {
  let exitCode: number = EXIT.ok;
  const program = createProgram(io, (code) => {
    exitCode = Math.max(exitCode, code);
  });
  try {
    await program.parseAsync([...args], { from: 'user' });
  } catch (error) {
    if (error instanceof CommanderError) {
      // --help and --version also arrive here, with exit code 0.
      return error.exitCode === 0 ? EXIT.ok : EXIT.failure;
    }
    io.stderr(`dstudio: ${error instanceof Error ? error.message : String(error)}\n`);
    return EXIT.failure;
  }
  return exitCode;
}
