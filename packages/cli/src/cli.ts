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
import { basename, dirname, join, relative, resolve } from 'node:path';
import {
  pngWithSource,
  readDiagram,
  svgWithSource,
  type DiagramDocument,
  type Issue,
} from '@diagram/core';
import { exportHtml } from '@diagram/embed';
import { MIN_STEP_INTERVAL, renderDiagram, THEME_NAMES, type ThemeName } from '@diagram/render';
import { Command, CommanderError, InvalidArgumentError, Option } from 'commander';
import {
  AgentError,
  applyOpsToFile,
  createDiagram,
  describeDiagram,
  listTypes,
  loadDiagram,
  parseOpsJson,
  schemaFor,
} from './agent.js';
import { diffComment, findDiagrams, renderChanges, renderFiles } from './ci.js';
import { exportDrawio } from './drawio.js';
import { registerCodeImports } from './importers/command.js';
import {
  exportMermaidFile,
  importMermaidFile,
  importPlantumlFile,
  type ImportFlags,
} from './interop.js';
import { svgToPng } from './png.js';
import { installSkill } from './skill.js';
import { startStudioServer } from './studioServer.js';

export interface CliIo {
  /** Directory relative paths are resolved against. */
  cwd: string;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  /** Reads standard input (for `--ops @-`). */
  stdin?: () => Promise<string>;
}

export const EXIT = { ok: 0, diagramErrors: 1, failure: 2 } as const;

export const CLI_VERSION = '0.1.0';

function defaultIo(): CliIo {
  return {
    // `pnpm dstudio` runs from the repo root; INIT_CWD is where the user typed the command.
    cwd: process.env.INIT_CWD ?? process.cwd(),
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
    stdin: async () => {
      const chunks: Buffer[] = [];
      for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
      return Buffer.concat(chunks).toString('utf8');
    },
  };
}

/** Prints an AgentError (or any error) with its fix, as text or JSON, and returns the exit code. */
function reportError(io: CliIo, error: unknown, json: boolean | undefined): number {
  if (!(error instanceof AgentError)) throw error;
  if (json) {
    io.stdout(
      `${JSON.stringify({ ok: false, error: error.message, fix: error.fix, code: error.code }, null, 2)}\n`,
    );
  } else {
    io.stderr(`error: ${error.message}\n    fix: ${error.fix}\n`);
  }
  return error.code === 'invalid-diagram' ? EXIT.diagramErrors : EXIT.failure;
}

/** A path as the user would type it: relative to where they are, with forward slashes. */
function relativeTo(cwd: string, file: string): string {
  return relative(cwd, file).replace(/\\/g, '/');
}

function printJson(io: CliIo, value: unknown): void {
  io.stdout(`${JSON.stringify(value, null, 2)}\n`);
}

interface FileCheck {
  file: string;
  ok: boolean;
  /** Set when the file could not be read at all. */
  error?: string;
  issues: Issue[];
  doc?: DiagramDocument;
  /** The file's text, when it could be read. */
  text?: string;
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
  return { file, ok, text, issues: result.issues, ...(result.doc ? { doc: result.doc } : {}) };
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
  view?: string;
  step?: number;
  scale: number;
  embedSource?: boolean;
  json?: boolean;
}

interface ExportFlags {
  format: 'mermaid' | 'animated-svg' | 'html' | 'drawio';
  out?: string;
  interval: number;
  theme?: ThemeName;
  json?: boolean;
}

/**
 * `dstudio export --format animated-svg | html | drawio`. draw.io: mxGraph XML for diagrams.net.
 * Animated SVG: every step of the storyboard in one
 * SVG that plays by itself (CSS only, so GitHub shows it moving). HTML: one self-contained page
 * with the read-only viewer. Returns the exit code.
 */
async function exportFile(
  io: CliIo,
  file: string,
  flags: ExportFlags & { format: 'animated-svg' | 'html' | 'drawio' },
): Promise<number> {
  const check = await checkFile(io, file);
  if (!check.ok || !check.doc) {
    if (flags.json) io.stdout(`${JSON.stringify(jsonCheck(check), null, 2)}\n`);
    else {
      printChecks(io, [check], io.stderr);
      io.stderr(`Not exported: fix the errors above first.\n`);
    }
    return check.error ? EXIT.failure : EXIT.diagramErrors;
  }
  const animated = flags.format === 'animated-svg';
  if (animated && !check.doc.steps?.length) {
    const error = `${file} has no steps, so there is nothing to animate.`;
    const fix = 'add a steps list (see docs/format.md), or use `dstudio render` for a still image';
    if (flags.json) printJson(io, { ok: false, file, error, fix });
    else io.stderr(`${error}\n    fix: ${fix}.\n`);
    return EXIT.failure;
  }
  const theme = flags.theme ? { theme: flags.theme } : {};
  const drawio = flags.format === 'drawio';
  const text = drawio
    ? await exportDrawio(check.doc)
    : animated
      ? await renderDiagram(check.doc, { animate: { interval: flags.interval }, ...theme })
      : await exportHtml(check.doc, {
          ...theme,
          ...(check.text !== undefined ? { source: check.text } : {}),
          fileName: basename(file),
        });
  const out =
    flags.out ?? defaultOutPath(file, drawio ? 'drawio' : animated ? 'animated.svg' : 'html');
  try {
    const outPath = resolve(io.cwd, out);
    await mkdir(dirname(outPath), { recursive: true });
    await writeFile(outPath, text, 'utf8');
  } catch (error) {
    io.stderr(`${out}: error cannot write file (${errorCode(error)})\n`);
    return EXIT.failure;
  }
  const steps = check.doc.steps?.length ?? 0;
  const size = svgSize(text);
  const warnings = check.issues.filter((i) => i.severity === 'warning');
  if (flags.json) {
    printJson(io, {
      ok: true,
      file,
      out,
      format: flags.format,
      steps,
      ...(animated ? { interval: flags.interval, ...size } : {}),
      bytes: Buffer.byteLength(text),
      issues: warnings,
    });
  } else {
    for (const issue of warnings) io.stderr(formatIssue(file, issue));
    io.stdout(
      drawio
        ? `Wrote ${out} (draw.io, ${plural(check.doc.elements.length, 'element')}, ${plural(check.doc.relations.length, 'relation')})\n`
        : animated
          ? `Wrote ${out} (animated svg, ${steps} steps × ${flags.interval} ms, ${size.width}×${size.height})\n`
          : `Wrote ${out} (interactive html, ${Math.ceil(Buffer.byteLength(text) / 1024)} KB)\n`,
    );
  }
  return EXIT.ok;
}

/** `examples/a.diagram.yaml` → `examples/a.svg`. */
export function defaultOutPath(
  file: string,
  format: 'svg' | 'png' | 'diagram.svg' | 'diagram.png' | 'animated.svg' | 'html' | 'drawio',
): string {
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
    .option(
      '--embed-source',
      'put the diagram file inside the image (a .diagram.svg or .diagram.png the studio can open)',
    )
    .option('--view <id>', 'C4 models: the system or container to zoom into (default: top level)')
    .option(
      '--step <n>',
      'draw only step n of the storyboard (from 1), with its highlight and effects',
      (value) => {
        const n = Number(value);
        if (!Number.isInteger(n) || n < 1)
          throw new InvalidArgumentError('Use a step number: 1, 2…');
        return n;
      },
    )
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
      const steps = check.doc.steps?.length ?? 0;
      if (flags.step !== undefined && flags.step > steps) {
        const message = `${file} has ${steps} step${steps === 1 ? '' : 's'}, so there is no step ${flags.step}.`;
        if (flags.json)
          io.stdout(`${JSON.stringify({ ok: false, file, error: message }, null, 2)}\n`);
        else io.stderr(`${message}\n`);
        setExit(EXIT.failure);
        return;
      }
      const format = flags.format ?? (flags.out?.toLowerCase().endsWith('.png') ? 'png' : 'svg');
      // A name like a.diagram.svg promises the source is inside, so it is put there.
      const embed = flags.embedSource || /\.diagram\.(svg|png)$/i.test(flags.out ?? '');
      const out = flags.out ?? defaultOutPath(file, embed ? `diagram.${format}` : format);
      const svg = await renderDiagram(check.doc, {
        ...(flags.step !== undefined ? { step: flags.step - 1 } : {}),
        ...(flags.theme ? { theme: flags.theme } : {}),
        ...(flags.legend !== undefined ? { legend: flags.legend } : {}),
        ...(flags.view ? { view: flags.view } : {}),
      });
      let bytes: Buffer;
      let size: { width: number; height: number };
      if (format === 'png') {
        const result = svgToPng(svg, { scale: flags.scale });
        bytes = embed ? Buffer.from(pngWithSource(result.png, check.text!)) : result.png;
        size = { width: result.width, height: result.height };
      } else {
        bytes = Buffer.from(embed ? svgWithSource(svg, check.text!) : svg, 'utf8');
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
          `${JSON.stringify({ ok: true, file, out, format, ...size, bytes: bytes.length, embeddedSource: embed, issues: warnings }, null, 2)}\n`,
        );
      } else {
        for (const issue of warnings) io.stderr(formatIssue(file, issue));
        io.stdout(`Wrote ${out} (${format}, ${size.width}×${size.height})\n`);
      }
    });

  program
    .command('types')
    .description('list the diagram types with their element and relation kinds')
    .option('--json', 'print machine-readable JSON')
    .action((flags: { json?: boolean }) => {
      const types = listTypes();
      if (flags.json) return printJson(io, types);
      for (const t of types) {
        io.stdout(
          `${t.type}: ${t.description}\n  elements: ${t.elementKinds.join(', ')}\n  relations: ${t.relationKinds.join(', ')}\n`,
        );
      }
    });

  program
    .command('schema')
    .description('print the JSON Schema of the file format (all types, or one)')
    .argument('[type]', 'a diagram type, e.g. class')
    .option('--json', 'accepted for consistency; the schema is always JSON')
    .action((type: string | undefined, flags: { json?: boolean }) => {
      try {
        printJson(io, schemaFor(type));
      } catch (error) {
        setExit(reportError(io, error, flags.json));
      }
    });

  program
    .command('describe')
    .description('summarise a diagram: ids, kinds, names, relations and problems')
    .argument('<file>', 'a *.diagram.yaml file')
    .option('--json', 'print machine-readable JSON')
    .action(async (file: string, flags: { json?: boolean }) => {
      try {
        const { doc, issues } = await loadDiagram(resolve(io.cwd, file));
        const summary = { file, ...describeDiagram(doc, issues) };
        if (flags.json) return printJson(io, summary);
        io.stdout(`${summary.title} (${summary.type}, id ${summary.id})\n`);
        io.stdout(`elements (${summary.elements.length}):\n`);
        for (const e of summary.elements) io.stdout(`  ${e.id} [${e.kind}] ${e.name}\n`);
        io.stdout(`relations (${summary.relations.length}):\n`);
        for (const r of summary.relations) {
          io.stdout(
            `  ${r.id} [${r.kind}] ${r.from} -> ${r.to}${r.label ? ` "${r.label}"` : ''}\n`,
          );
        }
        if (summary.pinned.length) io.stdout(`pinned: ${summary.pinned.join(', ')}\n`);
        for (const issue of issues) io.stdout(formatIssue(file, issue));
      } catch (error) {
        setExit(reportError(io, error, flags.json));
      }
    });

  program
    .command('new')
    .description('create an empty diagram file')
    .argument('<file>', 'the new *.diagram.yaml file')
    .requiredOption(
      '--type <type>',
      `diagram type: ${listTypes()
        .map((t) => t.type)
        .join(', ')}`,
    )
    .requiredOption('--title <title>', 'title shown above the diagram')
    .option('--id <id>', 'diagram id (default: from the title)')
    .option('--description <text>', 'one or two sentences on what it explains')
    .option('--force', 'replace the file if it exists')
    .option('--json', 'print machine-readable JSON')
    .action(
      async (
        file: string,
        flags: {
          type: string;
          title: string;
          id?: string;
          description?: string;
          force?: boolean;
          json?: boolean;
        },
      ) => {
        try {
          const doc = await createDiagram(resolve(io.cwd, file), flags);
          if (flags.json) printJson(io, { ok: true, file, ...describeDiagram(doc) });
          else io.stdout(`Created ${file} (${doc.type}, id ${doc.id})\n`);
        } catch (error) {
          setExit(reportError(io, error, flags.json));
        }
      },
    );

  program
    .command('ops')
    .description('apply edit operations (JSON) to a diagram file, all or nothing')
    .argument('<file>', 'a *.diagram.yaml file')
    .requiredOption(
      '--ops <json>',
      'a JSON array of operations, @path to read a file, or @- for stdin',
    )
    .option('--dry-run', 'check the operations without writing the file')
    .option('--json', 'print machine-readable JSON')
    .action(async (file: string, flags: { ops: string; dryRun?: boolean; json?: boolean }) => {
      try {
        let text = flags.ops;
        if (text === '@-') {
          if (!io.stdin) throw new AgentError('No standard input here.', 'Pass the JSON directly.');
          text = await io.stdin();
        } else if (text.startsWith('@')) {
          text = await readFile(resolve(io.cwd, text.slice(1)), 'utf8').catch(() => {
            throw new AgentError(`Cannot read '${text.slice(1)}'.`, 'Check the path after @.');
          });
        }
        const result = await applyOpsToFile(resolve(io.cwd, file), parseOpsJson(text), {
          dryRun: flags.dryRun ?? false,
        });
        if (flags.json) printJson(io, { file, ...result });
        else if (!result.ok) {
          for (const issue of result.issues) io.stderr(formatIssue(file, issue));
          io.stderr('Nothing was changed.\n');
        } else {
          for (const issue of result.issues) io.stderr(formatIssue(file, issue));
          io.stdout(
            result.changed
              ? `Updated ${file}: ${result.summary.elements.length} elements, ${result.summary.relations.length} relations\n`
              : flags.dryRun
                ? `OK (dry run): ${file} was not written\n`
                : `No change to ${file}\n`,
          );
        }
        if (!result.ok) setExit(EXIT.diagramErrors);
      } catch (error) {
        setExit(reportError(io, error, flags.json));
      }
    });

  const importCommand = program
    .command('import')
    .description('turn diagrams from other tools into *.diagram.yaml files');
  importCommand
    .command('mermaid')
    .description('import a .mmd file, or every ```mermaid block of a Markdown file')
    .argument('<file>', 'a .mmd or .md file')
    .option('--out <path>', 'output file (one diagram) or folder (default: next to the input)')
    .addOption(
      new Option('--type <type>', 'import flowcharts as this type (default: guessed)').choices([
        'flowchart',
        'usecase',
        'component',
      ]),
    )
    .option('--title <title>', 'diagram title (default: the heading above the block)')
    .option('--force', 'replace files that exist')
    .option('--dry-run', 'check without writing files')
    .option('--json', 'print machine-readable JSON')
    .action(async (file: string, flags: ImportFlags & { json?: boolean }) => {
      try {
        const results = await importMermaidFile(resolve(io.cwd, file), {
          ...flags,
          ...(flags.out ? { out: resolve(io.cwd, flags.out) } : {}),
        });
        const shown = results.map((r) => ({ ...r, file: relativeTo(io.cwd, r.file) }));
        const ok = results.every((r) => r.ok);
        if (flags.json) printJson(io, { ok, files: shown });
        else {
          for (const r of shown) {
            for (const issue of r.issues)
              io.stderr(formatIssue(r.source.replace(/:\d+$/, ''), issue));
            if (!r.ok) io.stderr(`${r.source}: not imported\n`);
            else {
              const what = `${r.type}, ${plural(r.elements!, 'element')}, ${plural(r.relations!, 'relation')}`;
              io.stdout(
                r.written ? `Created ${r.file} (${what})\n` : `OK (dry run): ${r.file} (${what})\n`,
              );
            }
          }
        }
        if (!ok) setExit(EXIT.diagramErrors);
      } catch (error) {
        setExit(reportError(io, error, flags.json));
      }
    });

  importCommand
    .command('plantuml')
    .description('import a PlantUML class or sequence diagram (.puml)')
    .argument('<file>', 'a .puml, .plantuml or .txt file with @startuml ... @enduml')
    .option('--out <path>', 'output file or folder (default: next to the input)')
    .option('--title <title>', 'diagram title (default: the title line, else the file name)')
    .option('--force', 'replace files that exist')
    .option('--dry-run', 'check without writing files')
    .option('--json', 'print machine-readable JSON')
    .action(async (file: string, flags: ImportFlags & { json?: boolean }) => {
      try {
        const result = await importPlantumlFile(resolve(io.cwd, file), {
          ...flags,
          ...(flags.out ? { out: resolve(io.cwd, flags.out) } : {}),
        });
        const shown = { ...result, file: relativeTo(io.cwd, result.file) };
        if (flags.json) printJson(io, { ok: result.ok, files: [shown] });
        else {
          for (const issue of shown.issues) io.stderr(formatIssue(shown.source, issue));
          if (!shown.ok) io.stderr(`${shown.source}: not imported\n`);
          else {
            const what = `${shown.type}, ${plural(shown.elements!, 'element')}, ${plural(shown.relations!, 'relation')}`;
            io.stdout(
              shown.written
                ? `Created ${shown.file} (${what})\n`
                : `OK (dry run): ${shown.file} (${what})\n`,
            );
          }
        }
        if (!result.ok) setExit(EXIT.diagramErrors);
      } catch (error) {
        setExit(reportError(io, error, flags.json));
      }
    });

  registerCodeImports(importCommand, {
    cwd: io.cwd,
    stdout: io.stdout,
    stderr: io.stderr,
    setExit,
    reportError: (error, json) => reportError(io, error, json),
    formatIssue,
    diagramErrorsCode: EXIT.diagramErrors,
  });

  program
    .command('export')
    .description("write a diagram in another tool's format")
    .argument('<file>', 'a *.diagram.yaml file')
    .addOption(
      new Option('--format <format>', 'output format')
        .choices(['mermaid', 'animated-svg', 'html', 'drawio'])
        .makeOptionMandatory(),
    )
    .option(
      '--out <file>',
      'write to this file (default: print Mermaid; other formats go next to the input)',
    )
    .option(
      '--interval <ms>',
      `animated-svg: how long each step stays on screen, in ms (at least ${MIN_STEP_INTERVAL})`,
      (value) => {
        const n = Number(value);
        if (!Number.isFinite(n) || n < MIN_STEP_INTERVAL)
          throw new InvalidArgumentError(`Use a number of milliseconds from ${MIN_STEP_INTERVAL}.`);
        return n;
      },
      2000,
    )
    .addOption(
      new Option('-t, --theme <theme>', "colour theme to start with (default: the file's)").choices(
        THEME_NAMES,
      ),
    )
    .option('--json', 'print machine-readable JSON')
    .action(async (file: string, flags: ExportFlags) => {
      if (flags.format !== 'mermaid') {
        setExit(await exportFile(io, file, { ...flags, format: flags.format }));
        return;
      }
      try {
        const { text, issues } = await exportMermaidFile(resolve(io.cwd, file));
        if (text !== undefined && flags.out) {
          const out = resolve(io.cwd, flags.out);
          await mkdir(dirname(out), { recursive: true });
          await writeFile(out, text, 'utf8');
        }
        if (flags.json) {
          printJson(io, {
            ok: text !== undefined,
            file,
            format: flags.format,
            ...(flags.out ? { out: flags.out } : { text }),
            issues,
          });
        } else {
          for (const issue of issues) io.stderr(formatIssue(file, issue));
          if (text !== undefined) io.stdout(flags.out ? `Wrote ${flags.out}\n` : text);
        }
        if (text === undefined) setExit(EXIT.diagramErrors);
      } catch (error) {
        setExit(reportError(io, error, flags.json));
      }
    });

  const ci = program
    .command('ci')
    .description('for continuous integration: render every diagram, or the changes of a PR');

  ci.command('render')
    .description('validate every *.diagram.yaml under the folders and draw it into --out')
    .argument('[folders...]', 'folders to search (default: the current one)')
    .option('-o, --out <dir>', 'where the images go, mirroring the folders', 'rendered-diagrams')
    .addOption(
      new Option('-f, --format <format>', 'image format').choices(['svg', 'png']).default('svg'),
    )
    .addOption(
      new Option('-t, --theme <theme>', "colour theme (default: each file's)").choices(THEME_NAMES),
    )
    .option('--json', 'print machine-readable JSON')
    .action(
      async (
        folders: string[],
        flags: { out: string; format: 'svg' | 'png'; theme?: ThemeName; json?: boolean },
      ) => {
        const files = await findDiagrams(io.cwd, folders);
        const results = await renderFiles(io.cwd, files, flags.out, {
          format: flags.format,
          ...(flags.theme ? { theme: flags.theme } : {}),
        });
        const failed = results.filter((r) => !r.ok);
        if (flags.json) {
          printJson(io, { ok: failed.length === 0, out: flags.out, files: results });
        } else {
          for (const result of results) {
            for (const issue of result.issues) io.stdout(formatIssue(result.file, issue));
            if (result.error) io.stdout(`${result.file}: error ${result.error}\n`);
            if (result.out) io.stdout(`${result.file} → ${result.out}\n`);
          }
          io.stdout(
            `${results.length} diagram${results.length === 1 ? '' : 's'} found, ` +
              `${results.length - failed.length} drawn into ${flags.out}, ${failed.length} with errors\n`,
          );
        }
        if (failed.length > 0) setExit(EXIT.diagramErrors);
      },
    );

  ci.command('diff')
    .description('draw before/after PNGs of the diagrams changed since --base, plus a PR comment')
    .requiredOption('--base <ref>', 'the commit to compare with, e.g. the PR base sha')
    .option('-o, --out <dir>', 'where the PNGs and comment.md go', 'diagram-diff')
    .option(
      '--image-url <prefix>',
      'address the PNGs will be published under (the comment links to <prefix>/<name>.png)',
    )
    .option('--commit <sha>', 'named at the end of the comment')
    .addOption(
      new Option('-t, --theme <theme>', "colour theme (default: each file's)").choices(THEME_NAMES),
    )
    .option('--json', 'print machine-readable JSON')
    .action(
      async (flags: {
        base: string;
        out: string;
        imageUrl?: string;
        commit?: string;
        theme?: ThemeName;
        json?: boolean;
      }) => {
        let changes;
        try {
          changes = await renderChanges(io.cwd, flags.base, flags.out, {
            ...(flags.theme ? { theme: flags.theme } : {}),
          });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          if (flags.json) printJson(io, { ok: false, error: message });
          else io.stderr(`Could not compare with ${flags.base}: ${message}\n`);
          setExit(EXIT.failure);
          return;
        }
        const prefix = (flags.imageUrl ?? '.').replace(/\/$/, '');
        const comment = diffComment(
          changes,
          (image) => `${prefix}/${image.split('/').pop()}`,
          flags.commit ? { commit: flags.commit } : {},
        );
        const commentPath = join(flags.out, 'comment.md');
        await mkdir(resolve(io.cwd, flags.out), { recursive: true });
        await writeFile(resolve(io.cwd, commentPath), comment, 'utf8');
        if (flags.json) {
          printJson(io, { ok: true, changes, comment: commentPath });
        } else {
          for (const change of changes) io.stdout(`${change.status}: ${change.path}\n`);
          io.stdout(
            changes.length
              ? `${changes.length} changed diagram${changes.length === 1 ? '' : 's'}; comment in ${commentPath}\n`
              : 'No diagram changed.\n',
          );
        }
      },
    );

  program
    .command('studio')
    .description('open the studio on a folder, with live reload of changes made on disk')
    .argument('[folder]', 'folder with *.diagram.yaml files', '.')
    .option('--port <n>', 'port to listen on', (value) => Number(value), 4321)
    .option(
      '--collab',
      'let several people edit the same diagram at once (shared cursors and selections)',
    )
    .action(async (folder: string, flags: { port: number; collab?: boolean }) => {
      try {
        const server = await startStudioServer({
          root: resolve(io.cwd, folder),
          port: flags.port,
          collab: flags.collab === true,
        });
        io.stdout(
          `Diagram Studio is running at ${server.url}\nWatching ${resolve(io.cwd, folder)} for changes. Press Ctrl+C to stop.\n` +
            (flags.collab
              ? 'Collaboration is on: everyone who opens this address edits the same diagrams together.\n'
              : ''),
        );
      } catch (error) {
        io.stderr(
          `Could not start the studio: ${error instanceof Error ? error.message : String(error)}\n    fix: choose another port with --port, or stop the program using ${flags.port}.\n`,
        );
        setExit(EXIT.failure);
      }
    });

  program
    .command('install-skill')
    .description('copy the Claude Code skill into a project so Claude can make diagrams there')
    .option('--dir <path>', 'skills folder of the project', '.claude/skills')
    .option('--force', 'replace an existing copy')
    .option('--json', 'print machine-readable JSON')
    .action(async (flags: { dir: string; force?: boolean; json?: boolean }) => {
      try {
        const result = await installSkill(resolve(io.cwd, flags.dir), {
          force: flags.force ?? false,
        });
        if (flags.json) return printJson(io, { ok: true, ...result });
        io.stdout(
          `Installed the skill at ${result.path}\nClaude Code runs dstudio there as: ${result.command}\n`,
        );
        if (!result.cliBuilt)
          io.stderr('note: run `pnpm build` in Diagram Studio so that command works.\n');
      } catch (error) {
        setExit(reportError(io, error, flags.json));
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
