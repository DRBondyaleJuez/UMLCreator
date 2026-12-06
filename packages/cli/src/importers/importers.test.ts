import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readDiagram, type DiagramDocument } from '@diagram/core';
import { describe, expect, it } from 'vitest';
import { runCli, type CliIo } from '../cli.js';
import { importClasses } from './classes.js';
import { importDb, parsePrisma, parseSql } from './db.js';
import { importDeps, parseWorkspaceGlobs } from './deps.js';

type El = { kind: string; description?: string; attributes?: string[]; methods?: string[] };
type Rel = { cardinality?: object };

const fixtures = fileURLToPath(new URL('./__fixtures__/', import.meta.url));
const tmp = () => join(mkdtempSync(join(tmpdir(), 'dstudio-import-')), 'out.diagram.yaml');

function load(file: string): DiagramDocument {
  const read = readDiagram(readFileSync(file, 'utf8'));
  expect(read.issues.filter((i) => i.severity === 'error')).toEqual([]);
  return read.doc!;
}

function el(doc: DiagramDocument, id: string): El {
  const found = doc.elements.find((e) => e.id === id);
  if (!found) throw new Error(`no element ${id}`);
  return found as unknown as El;
}

const ids = (list: { id: string }[]) => list.map((x) => x.id);

describe('import deps', () => {
  it('reads pnpm-workspace.yaml globs', () => {
    expect(
      parseWorkspaceGlobs("packages:\n  - 'packages/*' # comment\n  - apps/*\nother: 1\n"),
    ).toEqual(['packages/*', 'apps/*']);
  });

  it('makes one box per workspace package, with declared and import-only relations', async () => {
    const out = tmp();
    const result = await importDeps(join(fixtures, 'ws'), { out });
    expect(result.ok && result.written).toBe(true);
    const doc = load(out);
    expect(doc.type).toBe('package');
    expect(doc.title).toBe('Dependencies of tienda');
    expect(ids(doc.elements)).toEqual(['app', 'extra', 'nucleo', 'utiles']);
    expect(doc.elements.find((e) => e.id === 'nucleo')?.description).toBe(
      'Núcleo de la tienda: pedidos y precios.',
    );
    expect(doc.relations.map((r) => `${r.from}>${r.to}:${r.kind}`).sort()).toEqual([
      'app>nucleo:dependency',
      'app>utiles:import',
      'nucleo>utiles:dependency',
    ]);
  });

  it('is deterministic', async () => {
    const a = tmp();
    const b = tmp();
    await importDeps(join(fixtures, 'ws'), { out: a });
    await importDeps(join(fixtures, 'ws'), { out: b });
    expect(readFileSync(a, 'utf8')).toBe(readFileSync(b, 'utf8'));
  });

  it('fails clearly on a folder without workspaces', async () => {
    await expect(importDeps(join(fixtures, 'db'), { out: tmp() })).rejects.toThrow(/no workspaces/);
  });
});

describe('import classes', () => {
  it('reads classes, interfaces and enums with members and relations', async () => {
    const out = tmp();
    const result = await importClasses(join(fixtures, 'ts-project'), { out });
    expect(result.ok).toBe(true);
    const doc = load(out);
    expect(doc.type).toBe('class');
    // Interna is not exported; Cupon is a type alias (needs --types).
    expect(ids(doc.elements)).toEqual([
      'cliente',
      'cliente-vip',
      'direccion',
      'entidad',
      'estado',
      'facturable',
      'pedido',
    ]);
    expect(el(doc, 'entidad').kind).toBe('abstract');
    expect(el(doc, 'facturable').kind).toBe('interface');
    expect(el(doc, 'estado').attributes).toEqual(['Pendiente', 'Enviado', 'Cancelado']);
    expect(el(doc, 'cliente').description).toBe('Una persona que compra en la tienda.');
    expect(el(doc, 'cliente').attributes).toEqual([
      '-contraseña',
      '+pedidos: Pedido[]',
      '+direccion?: Direccion',
      '+nombre: string',
      '+email: string',
    ]);
    expect(el(doc, 'cliente').methods).toEqual(['+hacerPedido(items: number): Pedido']);
    const rel = doc.relations.map(
      (r) => `${r.from}>${r.to}:${r.kind}${'label' in r && r.label ? `:${r.label}` : ''}`,
    );
    expect(rel).toEqual(
      expect.arrayContaining([
        'cliente-vip>cliente:inheritance',
        'pedido>entidad:inheritance',
        'pedido>facturable:realization',
        'cliente>pedido:association:pedidos',
        'cliente>direccion:association:direccion',
        'pedido>cliente:association:cliente',
        'pedido>estado:association:estado',
      ]),
    );
    const pedidos = doc.relations.find((r) => 'label' in r && r.label === 'pedidos');
    expect(pedidos && 'multiplicity' in pedidos && pedidos.multiplicity).toEqual({ to: '*' });
  });

  it('--all adds unexported declarations, --types adds object type aliases', async () => {
    const all = await importClasses(join(fixtures, 'ts-project'), { out: tmp(), all: true });
    expect(all.elements).toBe(8);
    const types = await importClasses(join(fixtures, 'ts-project'), { out: tmp(), types: true });
    expect(types.elements).toBe(8);
  });

  it('--max keeps the most connected declarations', async () => {
    const out = tmp();
    const result = await importClasses(join(fixtures, 'ts-project'), { out, max: 3 });
    expect(result.elements).toBe(3);
    expect(result.notes.join(' ')).toMatch(/3 most connected of 7/);
    expect(ids(load(out).elements)).toEqual(['cliente', 'cliente-vip', 'pedido']);
  });

  it('accepts a single file and is deterministic', async () => {
    const file = join(fixtures, 'ts-project/src/extra.ts');
    const a = tmp();
    const b = tmp();
    await importClasses(file, { out: a });
    await importClasses(file, { out: b });
    expect(readFileSync(a, 'utf8')).toBe(readFileSync(b, 'utf8'));
    expect(ids(load(a).elements)).toEqual(['cliente-vip']);
  });
});

describe('import db', () => {
  it('reads a Prisma schema', async () => {
    const out = tmp();
    await importDb(join(fixtures, 'db/tienda.prisma'), { out });
    const doc = load(out);
    expect(doc.type).toBe('er');
    expect(ids(doc.elements)).toEqual([
      'cliente',
      'etiqueta',
      'item-pedido',
      'pedido',
      'perfil',
      'producto',
    ]);
    expect(el(doc, 'item-pedido').attributes).toEqual([
      'pedidoId PK, FK',
      'productoId PK, FK',
      'cantidad',
    ]);
    expect(el(doc, 'cliente').attributes).toEqual(['id PK', 'nombre', 'email UNIQUE']);
    const rel = (from: string, to: string) =>
      doc.relations.find((r) => r.from === from && r.to === to) as unknown as Rel;
    expect(rel('cliente', 'pedido').cardinality).toEqual({ from: 'one', to: 'zero-or-many' });
    expect(rel('cliente', 'perfil').cardinality).toEqual({ from: 'one', to: 'zero-or-one' });
    expect(rel('etiqueta', 'producto').cardinality).toEqual({
      from: 'zero-or-many',
      to: 'zero-or-many',
    });
  });

  it('reads SQL DDL, with comments, quoted names, inline and ALTER foreign keys', async () => {
    const schema = parseSql(readFileSync(join(fixtures, 'db/tienda.sql'), 'utf8'));
    expect(schema.tables.map((t) => t.name)).toEqual([
      'categorias',
      'clientes',
      'items_pedido',
      'pedidos',
      'productos',
    ]);
    const out = tmp();
    await importDb(join(fixtures, 'db/tienda.sql'), { out });
    const doc = load(out);
    expect(el(doc, 'clientes').attributes).toEqual(['id PK', 'nombre', 'email UNIQUE']);
    expect(el(doc, 'items-pedido').attributes).toEqual([
      'pedido_id PK, FK',
      'producto_id PK, FK',
      'cantidad',
    ]);
    expect(el(doc, 'categorias').attributes).toEqual(['id PK', 'nombre']);
    const rel = (from: string, to: string) =>
      doc.relations.find((r) => r.from === from && r.to === to) as unknown as Rel;
    expect(rel('clientes', 'pedidos').cardinality).toEqual({ from: 'one', to: 'zero-or-many' });
    expect(rel('categorias', 'productos').cardinality).toEqual({
      from: 'zero-or-one',
      to: 'zero-or-many',
    });
    expect(rel('productos', 'items-pedido')).toBeTruthy();
    expect(rel('pedidos', 'items-pedido')).toBeTruthy();
  });

  it('parses small inline schemas', () => {
    const prisma = parsePrisma(
      'model A {\n  id Int @id\n  b B @relation(fields: [bId], references: [id])\n  bId Int\n}\nmodel B {\n  id Int @id\n  as A[]\n}',
    );
    expect(prisma.tables[0]!.foreignKeys[0]).toMatchObject({ parent: 'B', single: false });
    expect(parseSql('CREATE TABLE t (id int);').tables[0]!.columns).toEqual([
      { name: 'id', pk: false, fk: false, unique: false },
    ]);
  });

  it('rejects other file types', async () => {
    await expect(importDb(join(fixtures, 'ws/package.json'), { out: tmp() })).rejects.toThrow(
      /not a .prisma or .sql/,
    );
  });

  it('is deterministic', async () => {
    const a = tmp();
    const b = tmp();
    await importDb(join(fixtures, 'db/tienda.prisma'), { out: a });
    await importDb(join(fixtures, 'db/tienda.prisma'), { out: b });
    expect(readFileSync(a, 'utf8')).toBe(readFileSync(b, 'utf8'));
  });
});

describe('re-import', () => {
  it('keeps pins, steps, layout and descriptions, and drops what left the code', async () => {
    const out = tmp();
    await importClasses(join(fixtures, 'ts-project'), { out });
    // A person edits the file: pins, a step, a description, an animated relation, a stale element.
    let text = readFileSync(out, 'utf8');
    text = text.replace(
      'elements:\n',
      `layout:\n  direction: right\n  pinned:\n    cliente: {x: 10, y: 20}\n    fantasma: {x: 1, y: 2}\n\nsteps:\n  - show: [cliente, fantasma]\n    highlight: [pedido]\n    note: Paso uno\n  - show: [fantasma]\n    note: Solo fantasma\n\nelements:\n  - id: fantasma\n    kind: class\n    name: Fantasma\n`,
    );
    text = text.replace(
      'name: Direccion\n',
      'name: Direccion\n    description: Dónde se entrega\n',
    );
    writeFileSync(out, text, 'utf8');
    expect(readDiagram(text).issues.filter((i) => i.severity === 'error')).toEqual([]);

    const result = await importClasses(join(fixtures, 'ts-project'), { out });
    expect(result.kept).toEqual({ pins: 1, steps: 2, descriptions: 1 });
    expect(result.removed).toEqual({ elements: 1, relations: 0 });
    const doc = load(out);
    expect(ids(doc.elements)).not.toContain('fantasma');
    expect(doc.layout).toEqual({ direction: 'right', pinned: { cliente: { x: 10, y: 20 } } });
    expect(doc.steps).toEqual([
      { show: ['cliente'], highlight: ['pedido'], note: 'Paso uno' },
      { note: 'Solo fantasma' },
    ]);
    expect(doc.elements.find((e) => e.id === 'direccion')?.description).toBe('Dónde se entrega');
  });

  it('a second import of an unchanged source changes nothing', async () => {
    const out = tmp();
    await importDb(join(fixtures, 'db/tienda.sql'), { out });
    const first = readFileSync(out, 'utf8');
    await importDb(join(fixtures, 'db/tienda.sql'), { out });
    expect(readFileSync(out, 'utf8')).toBe(first);
  });

  it('refuses to overwrite a diagram of another type', async () => {
    const out = tmp();
    await importDb(join(fixtures, 'db/tienda.sql'), { out });
    await expect(importClasses(join(fixtures, 'ts-project'), { out })).rejects.toThrow(
      /er diagram/,
    );
  });
});

describe('dstudio import deps|classes|db', () => {
  async function run(args: string[]) {
    let stdout = '';
    let stderr = '';
    const io: CliIo = {
      cwd: fixtures,
      stdout: (t) => (stdout += t),
      stderr: (t) => (stderr += t),
    };
    const code = await runCli(args, io);
    return { code, stdout, stderr };
  }

  it('writes a file and prints a summary', async () => {
    const out = tmp();
    const r = await run(['import', 'db', 'db/tienda.sql', '--out', out]);
    expect(r.code).toBe(0);
    expect(r.stdout).toMatch(/Created .*\(er, 5 elements, 4 relations\)/);
    const again = await run(['import', 'db', 'db/tienda.sql', '--out', out]);
    expect(again.stdout).toMatch(
      /Updated .*\nKept 0 pins, 0 steps; dropped 0 elements and 0 relations/,
    );
  });

  it('--json and --dry-run', async () => {
    const out = tmp();
    const r = await run(['import', 'classes', 'ts-project', '--out', out, '--dry-run', '--json']);
    expect(r.code).toBe(0);
    const json = JSON.parse(r.stdout);
    expect(json).toMatchObject({
      ok: true,
      files: [{ type: 'class', elements: 7, written: false }],
    });
    expect(() => readFileSync(out)).toThrow();
  });

  it('deps works from the command line', async () => {
    const out = tmp();
    const r = await run(['import', 'deps', 'ws', '--out', out, '--title', 'Mi tienda']);
    expect(r.code).toBe(0);
    expect(load(out).title).toBe('Mi tienda');
  });

  it('exits 2 for a bad path', async () => {
    const r = await run(['import', 'db', 'no-existe.sql', '--out', tmp(), '--json']);
    expect(r.code).toBe(2);
    expect(JSON.parse(r.stdout).ok).toBe(false);
  });
});
