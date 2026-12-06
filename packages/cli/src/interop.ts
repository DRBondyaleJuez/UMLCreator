/**
 * Mermaid and PlantUML files in, Mermaid out: `dstudio import mermaid|plantuml` and `dstudio
 * export --format mermaid`. The parsing lives in core; this file reads and writes files around it.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import {
  exportMermaid,
  importMermaid,
  importPlantuml,
  mermaidBlocks,
  readDiagram,
  slugify,
  writeDiagram,
  type Issue,
  type MermaidImportOptions,
} from '@diagram/core';
import { AgentError } from './agent.js';

export interface ImportedFile {
  /** Where the diagram was (or would be) written. */
  file: string;
  /** Where in the source it came from, e.g. "uml-examples.md:22". */
  source: string;
  ok: boolean;
  written: boolean;
  type?: string;
  elements?: number;
  relations?: number;
  issues: Issue[];
}

export interface ImportFlags {
  out?: string;
  type?: MermaidImportOptions['type'];
  title?: string;
  force?: boolean;
  dryRun?: boolean;
}

const exists = (file: string) =>
  readFile(file).then(
    () => true,
    () => false,
  );

/**
 * Imports a .mmd file (one diagram) or a Markdown file (every ```mermaid block). A diagram with
 * errors is not written; warnings (skipped syntax) are reported next to the written file.
 */
export async function importMermaidFile(path: string, flags: ImportFlags): Promise<ImportedFile[]> {
  const text = await readFile(path, 'utf8').catch(() => {
    throw new AgentError(`Cannot read '${path}'.`, 'Check the path.');
  });
  const isMarkdown = /\.(md|markdown)$/i.test(path);
  const name = basename(path).replace(/\.[^.]+$/, '');
  const blocks = isMarkdown
    ? mermaidBlocks(text)
    : [{ code: text, line: 1, heading: undefined as string | undefined }];
  if (blocks.length === 0) {
    throw new AgentError(
      `'${path}' has no \`\`\`mermaid blocks.`,
      'Pass a .mmd file or Markdown with mermaid code blocks.',
    );
  }
  if (blocks.length > 1 && flags.out && /\.ya?ml$/i.test(flags.out)) {
    throw new AgentError(
      `'${path}' has ${blocks.length} diagrams but --out names one file.`,
      'Pass a folder as --out; each diagram is named after the heading above it.',
    );
  }
  const results: ImportedFile[] = [];
  const used = new Set<string>();
  for (const [index, block] of blocks.entries()) {
    const title = flags.title ?? block.heading ?? name;
    let slug =
      slugify(block.heading ?? '') ||
      (blocks.length > 1 ? `${name}-${index + 1}` : slugify(name) || 'diagram');
    for (let n = 2; used.has(slug); n++) slug = `${slug}-${n}`;
    used.add(slug);
    const file =
      flags.out && /\.ya?ml$/i.test(flags.out)
        ? flags.out
        : join(flags.out ?? dirname(path), `${slug}.diagram.yaml`);
    const result = importMermaid(
      block.code,
      { title, id: slug, ...(flags.type ? { type: flags.type } : {}) },
      block.line,
    );
    const ok = !!result.doc && !result.issues.some((i) => i.severity === 'error');
    const entry: ImportedFile = {
      file,
      source: `${basename(path)}:${block.line}`,
      ok,
      written: false,
      issues: result.issues,
      ...(result.doc
        ? {
            type: result.doc.type,
            elements: result.doc.elements.length,
            relations: result.doc.relations.length,
          }
        : {}),
    };
    if (ok && !flags.dryRun) {
      if (!flags.force && (await exists(file))) {
        throw new AgentError(
          `'${file}' already exists.`,
          'Pass --force to replace it, or --out somewhere else.',
          'exists',
        );
      }
      await writeFile(file, writeDiagram(result.doc!), 'utf8');
      entry.written = true;
    }
    results.push(entry);
  }
  return results;
}

/**
 * Imports a PlantUML file (one diagram, `@startuml` ... `@enduml`) next to the input, or at --out.
 * Same rules as Mermaid: a diagram with errors is not written, skipped syntax is reported.
 */
export async function importPlantumlFile(path: string, flags: ImportFlags): Promise<ImportedFile> {
  const text = await readFile(path, 'utf8').catch(() => {
    throw new AgentError(`Cannot read '${path}'.`, 'Check the path.');
  });
  const name = basename(path).replace(/\.[^.]+$/, '');
  const slug = slugify(name) || 'diagram';
  const file =
    flags.out && /\.ya?ml$/i.test(flags.out)
      ? flags.out
      : join(flags.out ?? dirname(path), `${slug}.diagram.yaml`);
  const result = importPlantuml(text, { id: slug, ...(flags.title ? { title: flags.title } : {}) });
  const ok = !!result.doc && !result.issues.some((i) => i.severity === 'error');
  const entry: ImportedFile = {
    file,
    source: basename(path),
    ok,
    written: false,
    issues: result.issues,
    ...(result.doc
      ? {
          type: result.doc.type,
          elements: result.doc.elements.length,
          relations: result.doc.relations.length,
        }
      : {}),
  };
  if (ok && !flags.dryRun) {
    if (!flags.force && (await exists(file))) {
      throw new AgentError(
        `'${file}' already exists.`,
        'Pass --force to replace it, or --out somewhere else.',
        'exists',
      );
    }
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, writeDiagram(result.doc!), 'utf8');
    entry.written = true;
  }
  return entry;
}

/** Mermaid text for a diagram file. */
export async function exportMermaidFile(path: string): Promise<{ text?: string; issues: Issue[] }> {
  const text = await readFile(path, 'utf8').catch(() => {
    throw new AgentError(`Cannot read '${path}'.`, 'Check the path.');
  });
  const read = readDiagram(text);
  if (!read.doc || read.issues.some((i) => i.severity === 'error')) {
    throw new AgentError(
      `'${path}' has errors.`,
      `Run \`dstudio validate ${path}\` and fix them first.`,
      'invalid-diagram',
    );
  }
  return exportMermaid(read.doc);
}
