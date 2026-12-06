/**
 * `dstudio import db <file>`: an `er` diagram from a Prisma schema (.prisma) or SQL DDL (.sql).
 * Small hand-written parsers, enough for the common shapes: tables/models, primary and foreign
 * keys, unique columns, nullable foreign keys. Anything else is skipped and listed in `notes`.
 */
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import type { Cardinality, DiagramDocument } from '@diagram/core';
import { AgentError } from '../agent.js';
import {
  IdAllocator,
  writeImported,
  type CodeImportFlags,
  type CodeImportResult,
} from './common.js';

export interface Column {
  name: string;
  pk: boolean;
  fk: boolean;
  unique: boolean;
}

export interface ForeignKey {
  columns: string[];
  /** Table the columns point to. */
  parent: string;
  /** True when the foreign key allows no row to point anywhere. */
  optional: boolean;
  /** The child side holds at most one row per parent (the columns are unique or the key). */
  single: boolean;
  label: string;
}

export interface Table {
  name: string;
  columns: Column[];
  foreignKeys: ForeignKey[];
}

/** Many-to-many link with no table of its own (Prisma implicit relations). */
export interface ManyToMany {
  a: string;
  b: string;
  label: string;
}

export interface Schema {
  tables: Table[];
  manyToMany: ManyToMany[];
  skipped: string[];
}

function attributeText(c: Column): string {
  const tags = [c.pk && 'PK', c.fk && 'FK', c.unique && !c.pk && 'UNIQUE'].filter(Boolean);
  return tags.length > 0 ? `${c.name} ${tags.join(', ')}` : c.name;
}

// ---------------------------------------------------------------------------------------------
// Prisma
// ---------------------------------------------------------------------------------------------

interface PrismaField {
  name: string;
  type: string;
  list: boolean;
  optional: boolean;
  id: boolean;
  unique: boolean;
  relationFields: string[];
  relationName?: string;
}

const list = (text: string | undefined) =>
  (text ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

export function parsePrisma(source: string): Schema {
  const text = source.replace(/\/\*[\s\S]*?\*\//g, '');
  const models = new Map<
    string,
    { fields: PrismaField[]; compositeId: string[]; uniques: string[][] }
  >();
  const enums = new Set<string>();
  for (const m of text.matchAll(/^\s*enum\s+(\w+)\s*\{/gm)) enums.add(m[1]!);
  const skipped: string[] = [];

  for (const block of text.matchAll(/^\s*model\s+(\w+)\s*\{([\s\S]*?)^\s*\}/gm)) {
    const fields: PrismaField[] = [];
    let compositeId: string[] = [];
    const uniques: string[][] = [];
    for (const raw of block[2]!.split(/\r?\n/)) {
      const line = raw.replace(/\/\/.*$/, '').trim();
      if (!line) continue;
      if (line.startsWith('@@')) {
        const id = /^@@id\(\s*\[([^\]]*)\]/.exec(line);
        const unique = /^@@unique\(\s*\[([^\]]*)\]/.exec(line);
        if (id) compositeId = list(id[1]);
        else if (unique) uniques.push(list(unique[1]));
        continue;
      }
      const field = /^(\w+)\s+(\w+)(\[\])?(\?)?\s*(.*)$/.exec(line);
      if (!field) continue;
      const attrs = field[5]!;
      const relation = /@relation\(([^)]*)\)/.exec(attrs)?.[1];
      const relationName =
        /^\s*"([^"]+)"/.exec(relation ?? '')?.[1] ?? /name:\s*"([^"]+)"/.exec(relation ?? '')?.[1];
      fields.push({
        name: field[1]!,
        type: field[2]!,
        list: !!field[3],
        optional: !!field[4],
        id: /@id\b/.test(attrs),
        unique: /@unique\b/.test(attrs),
        relationFields: list(/fields:\s*\[([^\]]*)\]/.exec(relation ?? '')?.[1]),
        ...(relationName ? { relationName } : {}),
      });
    }
    models.set(block[1]!, { fields, compositeId, uniques });
  }

  const tables: Table[] = [];
  const manyToMany: ManyToMany[] = [];
  for (const [name, model] of [...models].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const isRelation = (f: PrismaField) => models.has(f.type) && !enums.has(f.type);
    const fkColumns = new Set(model.fields.flatMap((f) => (isRelation(f) ? f.relationFields : [])));
    const pkColumns = new Set(
      model.compositeId.length > 0
        ? model.compositeId
        : model.fields.filter((f) => f.id).map((f) => f.name),
    );
    const columns: Column[] = model.fields
      .filter((f) => !isRelation(f))
      .map((f) => ({
        name: f.name,
        pk: pkColumns.has(f.name),
        fk: fkColumns.has(f.name),
        unique: f.unique || model.uniques.some((u) => u.length === 1 && u[0] === f.name),
      }));
    const foreignKeys: ForeignKey[] = [];
    for (const f of model.fields.filter(isRelation)) {
      if (f.relationFields.length > 0) {
        const single =
          f.relationFields.every((c) => columns.find((x) => x.name === c)?.unique) ||
          (pkColumns.size === f.relationFields.length &&
            f.relationFields.every((c) => pkColumns.has(c))) ||
          model.uniques.some(
            (u) =>
              u.length === f.relationFields.length && u.every((c) => f.relationFields.includes(c)),
          );
        foreignKeys.push({
          columns: f.relationFields,
          parent: f.type,
          optional: f.optional,
          single,
          label: f.name,
        });
      } else if (f.list) {
        // Implicit many-to-many: both sides are lists and neither holds the key.
        const other = models.get(f.type)!;
        const back = other.fields.filter((o) => o.type === name && isRelation(o));
        const hasKeySide = back.some((o) => o.relationFields.length > 0);
        const bothLists = back.some((o) => o.list && o.relationFields.length === 0);
        if (!hasKeySide && bothLists && (name < f.type || name === f.type))
          manyToMany.push({ a: name, b: f.type, label: f.relationName ?? f.name });
      }
    }
    tables.push({ name, columns, foreignKeys });
  }
  if (models.size === 0) skipped.push('No `model` blocks found.');
  return { tables, manyToMany, skipped };
}

// ---------------------------------------------------------------------------------------------
// SQL DDL
// ---------------------------------------------------------------------------------------------

const IDENT = String.raw`(?:"[^"]+"|\x60[^\x60]+\x60|\[[^\]]+\]|[\w$]+)`;
const QUALIFIED = String.raw`${IDENT}(?:\s*\.\s*${IDENT})*`;

/** `"public"."Clientes"` -> `Clientes`: schema prefixes and quotes are dropped. */
function identName(text: string): string {
  const last = text.split('.').pop()!.trim();
  return last.replace(/^["`[]|["`\]]$/g, '');
}

function splitTopLevel(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote = '';
  let current = '';
  for (const ch of text) {
    if (quote) {
      if (ch === quote) quote = '';
    } else if (ch === "'" || ch === '"' || ch === '`') quote = ch;
    else if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (ch === ',' && depth === 0) {
      parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

const columnList = (text: string | undefined) => list(text).map(identName);

interface SqlTable {
  name: string;
  columns: { name: string; notNull: boolean; unique: boolean; pk: boolean }[];
  pk: string[];
  uniques: string[][];
  fks: { columns: string[]; parent: string }[];
}

export function parseSql(source: string): Schema {
  const text = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--[^\n]*/g, '');
  const tables = new Map<string, SqlTable>();
  const skipped: string[] = [];

  const addConstraint = (table: SqlTable, def: string) => {
    const body = def.replace(new RegExp(String.raw`^CONSTRAINT\s+${IDENT}\s+`, 'i'), '');
    const pk = /^PRIMARY\s+KEY\s*\(([^)]*)\)/i.exec(body);
    const fk = new RegExp(
      String.raw`^FOREIGN\s+KEY\s*\(([^)]*)\)\s*REFERENCES\s+(${QUALIFIED})`,
      'i',
    ).exec(body);
    const unique = /^UNIQUE(?:\s+(?:KEY|INDEX))?\s*(?:\w+\s*)?\(([^)]*)\)/i.exec(body);
    if (pk) table.pk = columnList(pk[1]);
    else if (fk) table.fks.push({ columns: columnList(fk[1]), parent: identName(fk[2]!) });
    else if (unique) table.uniques.push(columnList(unique[1]));
  };

  for (const stmt of text.split(';')) {
    const create = new RegExp(
      String.raw`^\s*CREATE\s+(?:(?:GLOBAL\s+|LOCAL\s+)?(?:TEMP|TEMPORARY)\s+|UNLOGGED\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(${QUALIFIED})\s*\(([\s\S]*)\)[^)]*$`,
      'i',
    ).exec(stmt);
    if (create) {
      const table: SqlTable = {
        name: identName(create[1]!),
        columns: [],
        pk: [],
        uniques: [],
        fks: [],
      };
      for (const def of splitTopLevel(create[2]!)) {
        if (/^(?:CONSTRAINT|PRIMARY|FOREIGN|UNIQUE|CHECK|KEY|INDEX|FULLTEXT)\b/i.test(def)) {
          addConstraint(table, def);
          continue;
        }
        const col = new RegExp(String.raw`^(${IDENT})\s+([\s\S]*)$`).exec(def);
        if (!col) continue;
        const rest = col[2]!;
        const ref = new RegExp(String.raw`\bREFERENCES\s+(${QUALIFIED})`, 'i').exec(rest);
        const name = identName(col[1]!);
        const pk = /\bPRIMARY\s+KEY\b/i.test(rest);
        table.columns.push({
          name,
          notNull: /\bNOT\s+NULL\b/i.test(rest) || pk,
          unique: /\bUNIQUE\b/i.test(rest),
          pk,
        });
        if (ref) table.fks.push({ columns: [name], parent: identName(ref[1]!) });
      }
      tables.set(table.name, table);
      continue;
    }
    const alter = new RegExp(
      String.raw`^\s*ALTER\s+TABLE\s+(?:ONLY\s+)?(?:IF\s+EXISTS\s+)?(${QUALIFIED})\s+ADD\s+([\s\S]*)$`,
      'i',
    ).exec(stmt);
    if (alter) {
      const table = tables.get(identName(alter[1]!));
      if (table) addConstraint(table, alter[2]!.trim().replace(/^COLUMN\s+/i, ''));
      continue;
    }
    if (/^\s*CREATE\s+(?:UNIQUE\s+)?INDEX\b/i.test(stmt)) {
      const unique = new RegExp(
        String.raw`^\s*CREATE\s+UNIQUE\s+INDEX\s+[\s\S]*?\bON\s+(${QUALIFIED})\s*(?:USING\s+\w+\s*)?\(([^)]*)\)`,
        'i',
      ).exec(stmt);
      const table = unique && tables.get(identName(unique[1]!));
      if (table) table.uniques.push(columnList(unique![2]));
    }
  }

  const result: Table[] = [];
  for (const t of [...tables.values()].sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const pk = new Set([...t.pk, ...t.columns.filter((c) => c.pk).map((c) => c.name)]);
    const isUnique = (cols: string[]) =>
      cols.every((c) => t.columns.find((x) => x.name === c)?.unique) ||
      (pk.size === cols.length && cols.every((c) => pk.has(c))) ||
      t.uniques.some((u) => u.length === cols.length && u.every((c) => cols.includes(c)));
    const fkColumns = new Set(t.fks.flatMap((f) => f.columns));
    result.push({
      name: t.name,
      columns: t.columns.map((c) => ({
        name: c.name,
        pk: pk.has(c.name),
        fk: fkColumns.has(c.name),
        unique: c.unique || t.uniques.some((u) => u.length === 1 && u[0] === c.name),
      })),
      foreignKeys: t.fks.map((f) => ({
        columns: f.columns,
        parent: f.parent,
        optional: !f.columns.every(
          (c) => t.columns.find((x) => x.name === c)?.notNull || pk.has(c),
        ),
        single: isUnique(f.columns),
        label: f.columns.join(', '),
      })),
    });
  }
  if (result.length === 0) skipped.push('No `CREATE TABLE` statements found.');
  return { tables: result, manyToMany: [], skipped };
}

// ---------------------------------------------------------------------------------------------
// Schema to diagram
// ---------------------------------------------------------------------------------------------

export function schemaToDiagram(
  schema: Schema,
  title: string,
): { doc: DiagramDocument; notes: string[] } {
  const ids = new IdAllocator();
  const idOf = new Map<string, string>();
  for (const t of schema.tables) idOf.set(t.name, ids.allocate(t.name, 'tabla'));
  const notes = [...schema.skipped];
  const relIds = new IdAllocator();
  const relations: Extract<DiagramDocument, { type: 'er' }>['relations'] = [];
  const unknown = new Set<string>();

  for (const t of schema.tables) {
    for (const fk of t.foreignKeys) {
      const parent = idOf.get(fk.parent);
      if (!parent) {
        unknown.add(fk.parent);
        continue;
      }
      const cardinality: { from: Cardinality; to: Cardinality } = {
        from: fk.optional ? 'zero-or-one' : 'one',
        to: fk.single ? 'zero-or-one' : 'zero-or-many',
      };
      relations.push({
        id: relIds.allocate(`${parent}-${idOf.get(t.name)}-${fk.label}`),
        kind: 'relationship',
        from: parent,
        to: idOf.get(t.name)!,
        label: fk.label,
        cardinality,
      });
    }
  }
  for (const m of schema.manyToMany) {
    relations.push({
      id: relIds.allocate(`${idOf.get(m.a)}-${idOf.get(m.b)}-${m.label}`),
      kind: 'relationship',
      from: idOf.get(m.a)!,
      to: idOf.get(m.b)!,
      label: m.label,
      cardinality: { from: 'zero-or-many', to: 'zero-or-many' },
    });
  }
  if (unknown.size > 0)
    notes.push(
      `Foreign keys to tables not in the file were skipped: ${[...unknown].sort().join(', ')}.`,
    );

  const doc: DiagramDocument = {
    version: 1,
    id: 'database',
    type: 'er',
    title,
    elements: schema.tables.map((t) => ({
      id: idOf.get(t.name)!,
      kind: 'entity' as const,
      name: t.name,
      ...(t.columns.length > 0 ? { attributes: t.columns.map(attributeText) } : {}),
    })),
    relations,
  };
  return { doc, notes };
}

export async function importDb(path: string, flags: CodeImportFlags): Promise<CodeImportResult> {
  const text = await readFile(path, 'utf8').catch(() => {
    throw new AgentError(`Cannot read '${path}'.`, 'Check the path.');
  });
  const prisma = /\.prisma$/i.test(path);
  if (!prisma && !/\.sql$/i.test(path)) {
    throw new AgentError(
      `'${path}' is not a .prisma or .sql file.`,
      'Pass a Prisma schema or a SQL DDL file.',
    );
  }
  const schema = prisma ? parsePrisma(text) : parseSql(text);
  const { doc, notes } = schemaToDiagram(schema, flags.title ?? `Database: ${basename(path)}`);
  return writeImported(doc, flags, notes);
}
