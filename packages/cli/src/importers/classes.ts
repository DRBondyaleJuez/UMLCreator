/**
 * `dstudio import classes <path>`: a `class` diagram read with the TypeScript compiler API.
 * Classes, interfaces and enums (and, with `--types`, object-shaped type aliases) become boxes with
 * their members; `extends` becomes inheritance, `implements` realization, and a property whose type
 * mentions another found class becomes an association. Exported declarations only unless `--all`.
 */
import { basename, dirname, resolve } from 'node:path';
import type { ClassElement, ClassRelation, DiagramDocument } from '@diagram/core';
import { slugify } from '@diagram/core';
import ts from 'typescript';
import {
  IdAllocator,
  pathKind,
  sourceFiles,
  writeImported,
  type CodeImportFlags,
  type CodeImportResult,
} from './common.js';

export interface ClassesFlags extends CodeImportFlags {
  /** Include declarations that are not exported. */
  all?: boolean;
  /** Include exported `type X = { ... }` aliases as classes. */
  types?: boolean;
  /** Show at most this many boxes, keeping the most connected ones. 0 = no limit. */
  max?: number;
  /** Members listed per box. */
  members?: number;
}

export const DEFAULT_MAX = 40;
const DEFAULT_MEMBERS = 12;

interface Found {
  name: string;
  kind: ClassElement['kind'];
  stereotype?: string;
  description?: string;
  attributes: string[];
  methods: string[];
  extendsNames: string[];
  implementsNames: string[];
  /** Property name, target type names, and how it is held. */
  properties: { name: string; targets: string[]; many: boolean; optional: boolean }[];
}

const modifiers = (node: ts.Node): readonly ts.Modifier[] =>
  ts.canHaveModifiers(node) ? (ts.getModifiers(node) ?? []) : [];
const hasModifier = (node: ts.Node, kind: ts.SyntaxKind) =>
  modifiers(node).some((m) => m.kind === kind);

function visibility(node: ts.Node, inInterface: boolean): string {
  if (inInterface) return '+';
  if (hasModifier(node, ts.SyntaxKind.PrivateKeyword)) return '-';
  if (hasModifier(node, ts.SyntaxKind.ProtectedKeyword)) return '#';
  const name = (node as ts.NamedDeclaration).name;
  if (name && ts.isPrivateIdentifier(name)) return '-';
  return '+';
}

function jsDocSummary(node: ts.Node): string | undefined {
  const docs = (node as { jsDoc?: ts.JSDoc[] }).jsDoc;
  const last = docs?.[docs.length - 1];
  if (!last || last.comment === undefined) return undefined;
  const text =
    typeof last.comment === 'string' ? last.comment : ts.getTextOfJSDocComment(last.comment);
  const first = (text ?? '')
    .split(/\r?\n\s*\r?\n/)[0]!
    .replace(/\s+/g, ' ')
    .trim();
  return first || undefined;
}

const COLLECTIONS = new Set(['Array', 'ReadonlyArray', 'Set', 'ReadonlySet', 'Map', 'ReadonlyMap']);

/** Type names a type node mentions, whether it is a collection, and whether it may be missing. */
function typeInfo(node: ts.TypeNode | undefined, optionalMark: boolean) {
  const names: string[] = [];
  let many = false;
  let optional = optionalMark;
  const visit = (n: ts.Node) => {
    if (ts.isArrayTypeNode(n) || ts.isTupleTypeNode(n)) many = true;
    if (ts.isTypeReferenceNode(n)) {
      const name = ts.isIdentifier(n.typeName) ? n.typeName.text : n.typeName.right.text;
      if (COLLECTIONS.has(name)) many = true;
      else names.push(name);
    }
    if (ts.isUnionTypeNode(n)) {
      for (const t of n.types) {
        if (t.kind === ts.SyntaxKind.UndefinedKeyword) optional = true;
        if (ts.isLiteralTypeNode(t) && t.literal.kind === ts.SyntaxKind.NullKeyword)
          optional = true;
      }
    }
    // A function type's parameters are not what this box holds.
    if (ts.isFunctionTypeNode(n) || ts.isTypeLiteralNode(n)) return;
    ts.forEachChild(n, visit);
  };
  if (node) visit(node);
  return { names, many, optional };
}

function describeMembers(
  sf: ts.SourceFile,
  members: readonly ts.Node[],
  inInterface: boolean,
  found: Found,
) {
  const text = (n: ts.Node | undefined) => (n ? n.getText(sf).replace(/\s+/g, ' ') : undefined);
  for (const m of members) {
    if (ts.isPropertySignature(m) || ts.isPropertyDeclaration(m)) {
      if (!m.name || ts.isComputedPropertyName(m.name)) continue;
      const mark = visibility(m, inInterface);
      const name = m.name.getText(sf);
      const opt = m.questionToken ? '?' : '';
      const type = text(m.type);
      found.attributes.push(`${mark}${name}${opt}${type ? `: ${type}` : ''}`);
      const info = typeInfo(m.type, !!m.questionToken);
      if (info.names.length > 0 && mark !== '-')
        found.properties.push({
          name,
          targets: info.names,
          many: info.many,
          optional: info.optional,
        });
    } else if (ts.isMethodSignature(m) || ts.isMethodDeclaration(m)) {
      if (ts.isComputedPropertyName(m.name)) continue;
      const params = m.parameters.map((p) => `${p.name.getText(sf)}: ${text(p.type) ?? 'any'}`);
      const ret = text(m.type);
      found.methods.push(
        `${visibility(m, inInterface)}${m.name.getText(sf)}(${params.join(', ')})${ret ? `: ${ret}` : ''}`,
      );
    } else if (ts.isConstructorDeclaration(m)) {
      // Constructor parameters with modifiers are properties; the rest is not worth a line.
      for (const p of m.parameters) {
        if (modifiers(p).length === 0 || !ts.isIdentifier(p.name)) continue;
        const mark = visibility(p, false);
        found.attributes.push(`${mark}${p.name.text}: ${text(p.type) ?? 'any'}`);
        const info = typeInfo(p.type, !!p.questionToken);
        if (info.names.length > 0 && mark !== '-')
          found.properties.push({
            name: p.name.text,
            targets: info.names,
            many: info.many,
            optional: info.optional,
          });
      }
    }
  }
}

function heritage(node: ts.ClassLikeDeclaration | ts.InterfaceDeclaration, found: Found) {
  for (const clause of node.heritageClauses ?? []) {
    for (const type of clause.types) {
      const expr = type.expression;
      const name = ts.isIdentifier(expr)
        ? expr.text
        : ts.isPropertyAccessExpression(expr)
          ? expr.name.text
          : undefined;
      if (!name) continue;
      if (clause.token === ts.SyntaxKind.ImplementsKeyword) found.implementsNames.push(name);
      else found.extendsNames.push(name);
    }
  }
}

function collect(sf: ts.SourceFile, flags: ClassesFlags): Found[] {
  const out: Found[] = [];
  const exported = (node: ts.Node) => flags.all || hasModifier(node, ts.SyntaxKind.ExportKeyword);
  const base = (name: string, kind: Found['kind'], node: ts.Node): Found => {
    const description = jsDocSummary(node);
    return {
      name,
      kind,
      ...(description ? { description } : {}),
      attributes: [],
      methods: [],
      extendsNames: [],
      implementsNames: [],
      properties: [],
    };
  };
  for (const node of sf.statements) {
    if (!exported(node)) continue;
    if (ts.isClassDeclaration(node) && node.name) {
      const f = base(
        node.name.text,
        hasModifier(node, ts.SyntaxKind.AbstractKeyword) ? 'abstract' : 'class',
        node,
      );
      heritage(node, f);
      describeMembers(sf, node.members, false, f);
      out.push(f);
    } else if (ts.isInterfaceDeclaration(node)) {
      const f = base(node.name.text, 'interface', node);
      heritage(node, f);
      describeMembers(sf, node.members, true, f);
      out.push(f);
    } else if (ts.isEnumDeclaration(node)) {
      const f = base(node.name.text, 'enum', node);
      f.attributes = node.members.map((m) => m.name.getText(sf));
      out.push(f);
    } else if (flags.types && ts.isTypeAliasDeclaration(node) && ts.isTypeLiteralNode(node.type)) {
      const f = base(node.name.text, 'class', node);
      f.stereotype = 'type';
      describeMembers(sf, node.type.members, true, f);
      out.push(f);
    }
  }
  return out;
}

/** "core" for `packages/core/src`, "classes" for `src/classes.ts`: a short name for the title. */
function scopeName(path: string): string {
  const full = resolve(path).replace(/\.[cm]?tsx?$/, '');
  const name = basename(full);
  return name === 'src' ? basename(dirname(full)) : name;
}

const cap = (lines: string[], limit: number): string[] =>
  limit > 0 && lines.length > limit
    ? [...lines.slice(0, limit), `… +${lines.length - limit} more`]
    : lines;

export async function importClasses(path: string, flags: ClassesFlags): Promise<CodeImportResult> {
  const files = (await pathKind(path)) === 'dir' ? await sourceFiles(path, /\.[cm]?tsx?$/) : [path];
  const program = ts.createProgram(files, {
    noResolve: true,
    skipLibCheck: true,
    noLib: true,
    allowJs: false,
    target: ts.ScriptTarget.ES2022,
  });
  const all: Found[] = [];
  for (const file of files) {
    const sf = program.getSourceFile(file);
    if (sf) all.push(...collect(sf, flags));
  }
  const notes: string[] = [];
  if (!flags.all) notes.push('Exported declarations only (use --all for the rest).');

  // First declaration of a name wins when two files declare the same name.
  const byName = new Map<string, Found>();
  for (const f of all) if (!byName.has(f.name)) byName.set(f.name, f);
  const unique = [...byName.values()];
  if (unique.length < all.length)
    notes.push(
      `${all.length - unique.length} declarations skipped because another had the same name.`,
    );

  interface Edge {
    from: string;
    to: string;
    kind: ClassRelation['kind'];
    label?: string;
    to_mult?: string;
  }
  const edges: Edge[] = [];
  for (const f of unique) {
    for (const t of f.extendsNames)
      if (byName.has(t) && t !== f.name) edges.push({ from: f.name, to: t, kind: 'inheritance' });
    for (const t of f.implementsNames)
      if (byName.has(t)) edges.push({ from: f.name, to: t, kind: 'realization' });
    for (const p of f.properties) {
      for (const t of [...new Set(p.targets)]) {
        if (!byName.has(t) || t === f.name) continue;
        edges.push({
          from: f.name,
          to: t,
          kind: 'association',
          label: p.name,
          ...(p.many ? { to_mult: '*' } : p.optional ? { to_mult: '0..1' } : {}),
        });
      }
    }
  }

  // Keep the most connected boxes when there are too many (ties: by name, so output is stable).
  const max = flags.max ?? DEFAULT_MAX;
  let kept = unique;
  if (max > 0 && unique.length > max) {
    const degree = new Map(unique.map((f) => [f.name, 0]));
    for (const e of edges) {
      degree.set(e.from, degree.get(e.from)! + 1);
      degree.set(e.to, degree.get(e.to)! + 1);
    }
    kept = [...unique]
      .sort((a, b) => degree.get(b.name)! - degree.get(a.name)! || (a.name < b.name ? -1 : 1))
      .slice(0, max);
    notes.push(
      `Showing the ${max} most connected of ${unique.length} declarations (--max ${max}; 0 shows all).`,
    );
  }
  const shown = new Set(kept.map((f) => f.name));
  kept = [...kept].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

  const ids = new IdAllocator();
  const idOf = new Map<string, string>();
  for (const f of kept) idOf.set(f.name, ids.allocate(f.name, 'type'));

  const limit = flags.members ?? DEFAULT_MEMBERS;
  const elements: ClassElement[] = kept.map((f) => ({
    id: idOf.get(f.name)!,
    kind: f.kind,
    name: f.name,
    ...(f.stereotype ? { stereotype: f.stereotype } : {}),
    ...(f.description ? { description: f.description } : {}),
    ...(f.attributes.length > 0 ? { attributes: cap(f.attributes, limit) } : {}),
    ...(f.methods.length > 0 ? { methods: cap(f.methods, limit) } : {}),
  }));

  const relIds = new IdAllocator();
  const relations: ClassRelation[] = [];
  const seen = new Set<string>();
  const kindWord: Record<string, string> = {
    inheritance: 'extends',
    realization: 'implements',
    association: 'has',
  };
  for (const e of edges) {
    if (!shown.has(e.from) || !shown.has(e.to)) continue;
    const key = `${e.from}|${e.to}|${e.kind}|${e.label ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    relations.push({
      id: relIds.allocate(
        `${idOf.get(e.from)}-${slugify(e.label ?? kindWord[e.kind]!)}-${idOf.get(e.to)}`,
      ),
      kind: e.kind,
      from: idOf.get(e.from)!,
      to: idOf.get(e.to)!,
      ...(e.label ? { label: e.label } : {}),
      ...(e.to_mult ? { multiplicity: { to: e.to_mult } } : {}),
    });
  }

  const doc: DiagramDocument = {
    version: 1,
    id: 'classes',
    type: 'class',
    title: flags.title ?? `Classes in ${scopeName(path)}`,
    elements,
    relations,
  };
  return writeImported(doc, flags, notes);
}
