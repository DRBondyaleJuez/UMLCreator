/**
 * What an AI agent needs to work on diagram files without writing YAML by hand: the list of
 * diagram types, their schemas, a compact summary of a file, creating a file, and applying edit
 * operations to a file. The `dstudio` CLI and the MCP server both call these, so the two give the
 * same answers and the same error messages.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, relative, resolve } from 'node:path';
import {
  AgentError,
  applyOpsToText,
  newDiagram,
  parseDiagramText,
  writeDiagram,
  type DiagramDocument,
  type Issue,
  type NewDiagramOptions,
  type OpsResult,
} from '@diagram/core';

// The file-free parts live in core, so the remote MCP server (no file system) shares them.
export {
  AgentError,
  checkDiagramType,
  describeDiagram,
  listTypes,
  parseOpsJson,
  schemaFor,
} from '@diagram/core';
export type { DiagramSummary, NewDiagramOptions, OpsResult, TypeSummary } from '@diagram/core';

const require = createRequire(import.meta.url);

export interface LoadedDiagram {
  doc: DiagramDocument;
  leadingComment: string | undefined;
  issues: Issue[];
}

/** Reads and validates a diagram file. Throws AgentError when it can't be used at all. */
export async function loadDiagram(path: string): Promise<LoadedDiagram> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch {
    throw notFound(path);
  }
  return parseDiagramText(text, path);
}

function notFound(path: string): AgentError {
  return new AgentError(
    `Cannot read '${path}'.`,
    'Check the path, or create the file first with `new` / create_diagram.',
    'not-found',
  );
}

/** Path for the `$schema` line of a file, relative to it, so editors find the schema. */
export function schemaReference(file: string): string {
  const schemaPath = require.resolve('@diagram/core/schema/v1.json');
  return relative(dirname(resolve(file)), schemaPath).replaceAll('\\', '/');
}

/** Creates an empty diagram file and returns its document. */
export async function createDiagram(
  file: string,
  options: NewDiagramOptions,
): Promise<DiagramDocument> {
  const doc = newDiagram(file, options, schemaReference(file));
  if (!options.force) {
    const exists = await readFile(file).then(
      () => true,
      () => false,
    );
    if (exists) {
      throw new AgentError(
        `'${file}' already exists.`,
        'Edit it with `ops` / apply_ops, or pass --force (force: true) to replace it.',
        'exists',
      );
    }
  }
  await mkdir(dirname(resolve(file)), { recursive: true });
  await writeFile(file, writeDiagram(doc));
  return doc;
}

/**
 * Applies operations to a file through core.applyOps, all or nothing, and writes the result.
 * A rejected batch leaves the file untouched; `issues` says why and how to fix it.
 */
export async function applyOpsToFile(
  file: string,
  ops: unknown,
  { dryRun = false }: { dryRun?: boolean } = {},
): Promise<OpsResult> {
  let source: string;
  try {
    source = await readFile(file, 'utf8');
  } catch {
    throw notFound(file);
  }
  const { result, text } = applyOpsToText(source, file, ops);
  if (text !== undefined && !dryRun) await writeFile(file, text);
  return { ...result, changed: text !== undefined && !dryRun };
}
