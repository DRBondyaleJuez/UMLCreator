/**
 * Inspector forms generated from the Zod schemas in core. Adding a field to an element schema
 * makes it appear in the inspector with no studio change.
 *
 * Each field turns into one edit operation when it changes, so the inspector obeys the golden
 * rule like everything else: it never touches the document directly.
 */
import {
  DIAGRAM_TYPES,
  type DiagramDocument,
  type DiagramElement,
  type DiagramRelation,
  type Operation,
} from '@diagram/core';
import { z } from 'zod';

export type FieldKind =
  | 'id'
  | 'text'
  | 'longText'
  | 'enum'
  | 'ref'
  | 'parent'
  | 'number'
  | 'lines'
  | 'boolean'
  | 'object';

export interface FieldSpec {
  key: string;
  label: string;
  kind: FieldKind;
  optional: boolean;
  /** Choices for `enum` fields. */
  options?: readonly string[];
  /** Sub-fields of an `object` field, e.g. multiplicity's from and to. */
  fields?: FieldSpec[];
}

const LONG_TEXT = new Set(['description']);
const REFERENCES = new Set(['from', 'to']);

function humanize(key: string): string {
  return key.charAt(0).toUpperCase() + key.slice(1).replace(/[A-Z]/g, (c) => ` ${c.toLowerCase()}`);
}

function unwrap(schema: z.ZodTypeAny): { inner: z.ZodTypeAny; optional: boolean } {
  let inner = schema;
  let optional = false;
  while (
    inner instanceof z.ZodOptional ||
    inner instanceof z.ZodDefault ||
    inner instanceof z.ZodNullable
  ) {
    optional = true;
    inner = inner instanceof z.ZodDefault ? inner.removeDefault() : inner.unwrap();
  }
  return { inner, optional };
}

/** The form fields for a Zod object schema, in the schema's key order. */
export function formFields(schema: z.ZodTypeAny): FieldSpec[] {
  const { inner } = unwrap(schema);
  if (!(inner instanceof z.ZodObject)) return [];
  const shape = inner.shape as Record<string, z.ZodTypeAny>;
  return Object.entries(shape).flatMap(([key, value]): FieldSpec[] => {
    const { inner: field, optional } = unwrap(value);
    const base = { key, label: humanize(key), optional };
    if (key === 'id') return [{ ...base, kind: 'id' }];
    if (REFERENCES.has(key)) return [{ ...base, kind: 'ref' }];
    if (key === 'parent') return [{ ...base, kind: 'parent' }];
    if (field instanceof z.ZodEnum)
      return [{ ...base, kind: 'enum', options: field.options as string[] }];
    if (field instanceof z.ZodString)
      return [{ ...base, kind: LONG_TEXT.has(key) ? 'longText' : 'text' }];
    if (field instanceof z.ZodArray && unwrap(field.element).inner instanceof z.ZodString) {
      return [{ ...base, kind: 'lines' }];
    }
    if (field instanceof z.ZodBoolean) return [{ ...base, kind: 'boolean' }];
    if (field instanceof z.ZodObject)
      return [{ ...base, kind: 'object', fields: formFields(field) }];
    return []; // not editable in a form (numbers, nested lists); the source panel covers those
  });
}

export function elementFields(type: DiagramDocument['type']): FieldSpec[] {
  return formFields(DIAGRAM_TYPES[type].elementSchema);
}

export function relationFields(type: DiagramDocument['type']): FieldSpec[] {
  return formFields(DIAGRAM_TYPES[type].relationSchema);
}

/** The text shown in a field for a value from the document. */
export function displayValue(field: FieldSpec, value: unknown): string {
  if (value === undefined || value === null) return '';
  if (field.kind === 'lines' && Array.isArray(value)) return value.join('\n');
  return String(value);
}

/** The document value for what was typed; `null` removes an optional field. */
export function parseValue(field: FieldSpec, text: string): unknown {
  if (field.kind === 'lines') {
    const lines = text
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    return lines.length > 0 ? lines : null;
  }
  const trimmed = field.kind === 'longText' ? text.trim() : text;
  if (trimmed === '' && field.optional) return null;
  return trimmed;
}

/** The operation that sets `field` of an element or relation to `value`. */
export function fieldOperation(
  target: { group: 'element'; item: DiagramElement } | { group: 'relation'; item: DiagramRelation },
  field: FieldSpec,
  value: unknown,
): Operation | null {
  const { item } = target;
  const current = (item as Record<string, unknown>)[field.key];
  if (JSON.stringify(current ?? null) === JSON.stringify(value)) return null;
  if (field.kind === 'id') {
    // Elements can be renamed (core updates every reference); relation ids are fixed.
    return target.group === 'element' && typeof value === 'string' && value !== ''
      ? { op: 'renameElement', id: item.id, newId: value }
      : null;
  }
  const changes = { [field.key]: value };
  return target.group === 'element'
    ? { op: 'updateElement', id: item.id, changes }
    : { op: 'updateRelation', id: item.id, changes };
}

/** A sub-field of an object field (e.g. multiplicity.to) changed: the new whole object. */
export function objectValue(
  current: Record<string, unknown> | undefined,
  key: string,
  value: unknown,
): Record<string, unknown> | null {
  const next = { ...(current ?? {}) };
  if (value === null || value === '') delete next[key];
  else next[key] = value;
  return Object.keys(next).length > 0 ? next : null;
}
