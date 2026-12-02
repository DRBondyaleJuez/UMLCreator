/**
 * Turns Zod schema errors into Issues with messages a person or an AI agent can act on:
 * which item is wrong (by id, not just by index), what was expected, and the likely fix.
 */
import { z, type ZodError, type ZodIssue } from 'zod';
import { DIAGRAM_TYPE_NAMES, DIAGRAM_TYPES, isDiagramType } from './diagramTypes.js';
import { formatPath, type Issue, type PathSegment } from './issues.js';
import {
  ID_PATTERN,
  LayoutSchema,
  MultiplicitySchema,
  PointSchema,
  StepSchema,
  StyleSchema,
  type DiagramType,
} from './schema.js';
import { didYouMean, slugify } from './suggest.js';

function getAt(input: unknown, path: readonly PathSegment[]): unknown {
  let current = input;
  for (const seg of path) {
    if (current === null || typeof current !== 'object') return undefined;
    current = (current as Record<string | number, unknown>)[seg];
  }
  return current;
}

function show(value: unknown): string {
  return typeof value === 'string' ? `'${value}'` : JSON.stringify(value);
}

function keysOf(schema: z.ZodTypeAny): string[] {
  return schema instanceof z.ZodObject ? Object.keys(schema.shape as object) : [];
}

/** Fields allowed in the object at `path`, used to suggest a fix for an unknown field. */
function allowedKeysAt(path: readonly PathSegment[], type: DiagramType | undefined): string[] {
  const info = type ? DIAGRAM_TYPES[type] : undefined;
  const [first, , third] = path;
  if (path.length === 0) return info ? keysOf(info.documentSchema) : [];
  if (first === 'elements' && path.length === 2) return info ? keysOf(info.elementSchema) : [];
  if (first === 'relations' && path.length === 2) return info ? keysOf(info.relationSchema) : [];
  if (first === 'relations' && third === 'multiplicity') return keysOf(MultiplicitySchema);
  if (first === 'style') return keysOf(StyleSchema);
  if (first === 'layout' && path.length === 1) return keysOf(LayoutSchema);
  if (first === 'layout' && path.length === 3) return keysOf(PointSchema);
  if (first === 'steps' && path.length === 2) return keysOf(StepSchema);
  return [];
}

/** "elements[2] ('item-pedido')" — the item's id makes the location obvious. */
function describeLocation(input: unknown, path: readonly PathSegment[]): string {
  if (path.length === 0) return 'the document';
  const [first, index] = path;
  if ((first === 'elements' || first === 'relations') && typeof index === 'number') {
    const itemPath = path.slice(0, 2);
    const id = getAt(input, [...itemPath, 'id']);
    const base = formatPath(itemPath);
    const rest = path.length > 2 ? formatPath(path.slice(2)) : '';
    const named = typeof id === 'string' ? `${base} ('${id}')` : base;
    return rest ? `${rest} of ${named}` : named;
  }
  return formatPath(path);
}

function convert(zi: ZodIssue, input: unknown, prefix: PathSegment[]): Issue[] {
  const path = zi.path;
  const fullPath = formatPath([...prefix, ...path]);
  const docType = getAt(input, ['type']);
  const type = isDiagramType(docType) ? docType : undefined;
  const typeLabel = type ? DIAGRAM_TYPES[type].label.toLowerCase() : 'diagram';
  const where = describeLocation(input, path);
  const value = getAt(input, path);
  const field = String(path[path.length - 1] ?? '');
  const base = { severity: 'error' as const, code: 'schema' as const, path: fullPath };

  switch (zi.code) {
    case 'invalid_type': {
      if (zi.received === 'undefined') {
        const parent = describeLocation(input, path.slice(0, -1));
        return [
          {
            ...base,
            message: `${parent} is missing the required field '${field}'.`,
            fix: `Add '${field}' (${zi.expected}).`,
          },
        ];
      }
      return [
        {
          ...base,
          message: `${where} must be ${zi.expected === 'array' ? 'a list' : `a ${zi.expected}`}, but it is ${zi.received}.`,
        },
      ];
    }

    case 'invalid_literal':
      if (field === 'version') {
        return [
          {
            ...base,
            message: `version is ${show(value)}, but this tool reads diagram format version 1.`,
            fix: 'Set "version: 1".',
          },
        ];
      }
      return [{ ...base, message: `${where} must be ${show(zi.expected)}.` }];

    case 'unrecognized_keys': {
      const allowed = allowedKeysAt(path, type);
      return zi.keys.map((key) => {
        const suggestion = didYouMean(key, allowed);
        return {
          ...base,
          path: formatPath([...prefix, ...path, key]),
          message: `${where} has an unknown field '${key}'.`,
          fix:
            suggestion ??
            (allowed.length > 0
              ? `Remove it. Allowed fields: ${allowed.join(', ')}.`
              : 'Remove it.'),
        };
      });
    }

    case 'invalid_union_discriminator': {
      const suggestion =
        typeof value === 'string' ? didYouMean(value, DIAGRAM_TYPE_NAMES) : undefined;
      return [
        {
          ...base,
          message: `type ${show(value)} is not a supported diagram type. Supported types: ${DIAGRAM_TYPE_NAMES.join(', ')}.`,
          fix: suggestion ?? 'Use one of the supported types.',
        },
      ];
    }

    case 'invalid_enum_value': {
      const options = zi.options.map(String);
      const context =
        field === 'kind' && path[0] === 'elements'
          ? ` for an element in a ${typeLabel}`
          : field === 'kind' && path[0] === 'relations'
            ? ` for a relation in a ${typeLabel}`
            : '';
      const suggestion = typeof value === 'string' ? didYouMean(value, options) : undefined;
      return [
        {
          ...base,
          message: `${where} is ${show(value)}, which is not valid${context}. Expected one of: ${options.join(', ')}.`,
          fix: suggestion ?? `Use one of: ${options.join(', ')}.`,
        },
      ];
    }

    case 'invalid_string':
      if (field === 'id' && typeof value === 'string' && !ID_PATTERN.test(value)) {
        const slug = slugify(value);
        return [
          {
            ...base,
            message: `${describeLocation(input, path.slice(0, -1))} has id ${show(value)}; ids must be lowercase kebab-case (letters, digits and single hyphens).`,
            ...(slug ? { fix: `Use '${slug}'.` } : {}),
          },
        ];
      }
      return [{ ...base, message: `${where} is ${show(value)}, which ${zi.message}.` }];

    case 'too_small':
      return [
        {
          ...base,
          message: `${where} must not be empty.`,
          fix: `Give '${field}' a value.`,
        },
      ];

    default:
      return [{ ...base, message: `${where}: ${zi.message}.` }];
  }
}

/**
 * Convert a ZodError into Issues. `input` is the data that was validated (used to name items by
 * id); `prefix` is prepended to every path (e.g. `['ops', 2, 'element']` for operation input).
 */
export function schemaIssues(error: ZodError, input: unknown, prefix: PathSegment[] = []): Issue[] {
  return error.issues.flatMap((zi) => convert(zi, input, prefix));
}
