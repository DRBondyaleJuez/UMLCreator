import { readFileSync } from 'node:fs';
import {
  applyOps,
  readDiagram,
  writeDiagram,
  type DiagramDocument,
  type Operation,
} from '@diagram/core';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { isEmptyYDoc, readFromYDoc, stableJson, writeToYDoc } from './ydoc.js';

const load = (name: string) =>
  readFileSync(new URL(`../../../examples/${name}.diagram.yaml`, import.meta.url), 'utf8');

const tienda = load('class-tienda-pedidos');
const parsed = readDiagram(tienda);
const base = parsed.doc as DiagramDocument;

function edit(doc: DiagramDocument, ...ops: Operation[]): DiagramDocument {
  const result = applyOps(doc, ops);
  if (!result.ok) throw new Error(result.issues[0]?.message ?? 'rejected');
  return result.doc;
}

/** Two copies that start from the same seeded state, like two studios that have just joined. */
function pair() {
  const a = new Y.Doc();
  writeToYDoc(a, base, { leadingComment: parsed.leadingComment });
  const b = new Y.Doc();
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
  return { a, b };
}

/** Delivers every update each side has that the other lacks, both ways. */
function exchange(a: Y.Doc, b: Y.Doc) {
  const toB = Y.encodeStateAsUpdate(a, Y.encodeStateVector(b));
  const toA = Y.encodeStateAsUpdate(b, Y.encodeStateVector(a));
  Y.applyUpdate(b, toB);
  Y.applyUpdate(a, toA);
}

const text = (ydoc: Y.Doc) => {
  const { doc, leadingComment } = readFromYDoc(ydoc);
  expect(doc).not.toBeNull();
  return writeDiagram(doc as DiagramDocument, { leadingComment });
};

describe('diagram <-> Y.Doc', () => {
  it('round-trips a diagram exactly, with its comment and Spanish text', () => {
    const ydoc = new Y.Doc();
    expect(isEmptyYDoc(ydoc)).toBe(true);
    writeToYDoc(ydoc, base, { leadingComment: parsed.leadingComment });
    expect(isEmptyYDoc(ydoc)).toBe(false);
    const read = readFromYDoc(ydoc);
    expect(read.leadingComment).toBe(parsed.leadingComment);
    expect(writeDiagram(read.doc as DiagramDocument, { leadingComment: read.leadingComment })).toBe(
      writeDiagram(base, { leadingComment: parsed.leadingComment }),
    );
    expect(read.doc?.title).toBe('Tienda online – modelo de pedidos');
  });

  it('round-trips every example diagram', () => {
    for (const name of [
      'activity-devolucion',
      'c4-tienda',
      'component-tienda',
      'deployment-tienda',
      'er-tienda',
      'flowchart-devolucion',
      'mindmap-tienda',
      'object-pedido',
      'package-tienda',
      'sequence-checkout',
      'sequence-pago-rechazado',
      'state-pedido',
      'timeline-proyecto',
      'usecase-tienda',
    ]) {
      const source = readDiagram(load(name));
      const ydoc = new Y.Doc();
      writeToYDoc(ydoc, source.doc as DiagramDocument, { leadingComment: source.leadingComment });
      const again = new Y.Doc();
      Y.applyUpdate(again, Y.encodeStateAsUpdate(ydoc));
      expect(text(again), name).toBe(
        writeDiagram(source.doc as DiagramDocument, { leadingComment: source.leadingComment }),
      );
    }
  });

  it('keeps accents, ¿ ¡ and ñ in names and descriptions', () => {
    const doc = edit(
      base,
      {
        op: 'addElement',
        element: { id: 'nandu', kind: 'class', name: '¿Está “bien”? ¡Sí! Ñandú' },
      },
      { op: 'setMeta', changes: { description: 'Descripción con acentos: áéíóú ü ñ ¿?' } },
    );
    const ydoc = new Y.Doc();
    writeToYDoc(ydoc, doc);
    const out = readFromYDoc(ydoc).doc;
    expect(out?.description).toBe('Descripción con acentos: áéíóú ü ñ ¿?');
    expect(out?.elements.find((e) => e.id === 'nandu')?.name).toBe('¿Está “bien”? ¡Sí! Ñandú');
  });

  it('writes nothing when the document is unchanged, and only the difference otherwise', () => {
    const ydoc = new Y.Doc();
    writeToYDoc(ydoc, base);
    expect(writeToYDoc(ydoc, base)).toBe(false);
    const updates: Uint8Array[] = [];
    ydoc.on('update', (update: Uint8Array) => updates.push(update));
    const moved = edit(base, { op: 'pin', id: 'cliente', x: 40, y: 80 });
    expect(writeToYDoc(ydoc, moved)).toBe(true);
    expect(updates).toHaveLength(1); // one transaction
    expect(updates[0]!.length).toBeLessThan(200); // a pin, not the whole diagram
    expect(readFromYDoc(ydoc).doc?.layout?.pinned?.cliente).toEqual({ x: 40, y: 80 });
  });

  it('tells local changes from remote ones by origin', () => {
    const { a, b } = pair();
    const origins: unknown[] = [];
    b.on('update', (_update: Uint8Array, origin: unknown) => origins.push(origin));
    writeToYDoc(b, edit(base, { op: 'setMeta', changes: { title: 'Local' } }));
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    expect(origins).toEqual(['local']);
  });

  it('merges concurrent edits to different elements', () => {
    const { a, b } = pair();
    writeToYDoc(
      a,
      edit(base, { op: 'updateElement', id: 'cliente', changes: { name: 'Comprador' } }),
    );
    writeToYDoc(
      b,
      edit(
        base,
        { op: 'updateElement', id: 'pedido', changes: { name: 'Orden' } },
        { op: 'pin', id: 'producto', x: 8, y: 16 },
      ),
    );
    exchange(a, b);
    expect(text(a)).toBe(text(b));
    const merged = readFromYDoc(a).doc as DiagramDocument;
    expect(merged.elements.find((e) => e.id === 'cliente')?.name).toBe('Comprador');
    expect(merged.elements.find((e) => e.id === 'pedido')?.name).toBe('Orden');
    expect(merged.layout?.pinned?.producto).toEqual({ x: 8, y: 16 });
  });

  it('merges concurrent edits to different fields of the same element', () => {
    const { a, b } = pair();
    writeToYDoc(
      a,
      edit(base, { op: 'updateElement', id: 'cliente', changes: { name: 'Comprador' } }),
    );
    writeToYDoc(
      b,
      edit(base, { op: 'updateElement', id: 'cliente', changes: { description: 'Quien compra' } }),
    );
    exchange(a, b);
    expect(text(a)).toBe(text(b));
    const cliente = readFromYDoc(a).doc?.elements.find((e) => e.id === 'cliente');
    expect(cliente?.name).toBe('Comprador');
    expect(cliente?.description).toBe('Quien compra');
  });

  it('converges, to one valid document, when both edit the same field', () => {
    const { a, b } = pair();
    writeToYDoc(a, edit(base, { op: 'updateElement', id: 'cliente', changes: { name: 'Uno' } }));
    writeToYDoc(b, edit(base, { op: 'updateElement', id: 'cliente', changes: { name: 'Dos' } }));
    exchange(a, b);
    expect(text(a)).toBe(text(b));
    expect(['Uno', 'Dos']).toContain(
      readFromYDoc(a).doc?.elements.find((e) => e.id === 'cliente')?.name,
    );
  });

  it('converges when two people add different elements at the same place', () => {
    const { a, b } = pair();
    writeToYDoc(
      a,
      edit(base, { op: 'addElement', element: { id: 'envio', kind: 'class', name: 'Envío' } }),
    );
    writeToYDoc(
      b,
      edit(base, { op: 'addElement', element: { id: 'pago', kind: 'class', name: 'Pago' } }),
    );
    exchange(a, b);
    const merged = readFromYDoc(a).doc as DiagramDocument;
    expect(text(a)).toBe(text(b));
    expect(merged.elements.map((e) => e.id).sort()).toEqual(
      [...base.elements.map((e) => e.id), 'envio', 'pago'].sort(),
    );
    // Existing elements keep their relative order.
    expect(
      merged.elements.map((e) => e.id).filter((id) => base.elements.some((x) => x.id === id)),
    ).toEqual(base.elements.map((e) => e.id));
  });

  it('converges when one adds and the other removes at the same time', () => {
    const { a, b } = pair();
    writeToYDoc(
      a,
      edit(
        base,
        { op: 'addElement', element: { id: 'envio', kind: 'class', name: 'Envío' } },
        {
          op: 'addRelation',
          relation: { id: 'pedido-envio', kind: 'association', from: 'pedido', to: 'envio' },
        },
      ),
    );
    writeToYDoc(b, edit(base, { op: 'removeElement', id: 'producto' }));
    exchange(a, b);
    expect(text(a)).toBe(text(b));
    const merged = readFromYDoc(a).doc as DiagramDocument;
    const ids = merged.elements.map((e) => e.id);
    expect(ids).toContain('envio');
    expect(ids).not.toContain('producto');
    expect(merged.relations.map((r) => r.id)).toContain('pedido-envio');
    // No relation is left pointing at the removed element.
    expect(merged.relations.every((r) => ids.includes(r.from) && ids.includes(r.to))).toBe(true);
  });

  it('drops a relation added to an element that someone else removed concurrently', () => {
    const { a, b } = pair();
    writeToYDoc(
      a,
      edit(base, {
        op: 'addRelation',
        relation: { id: 'nueva', kind: 'association', from: 'cliente', to: 'producto' },
      }),
    );
    writeToYDoc(b, edit(base, { op: 'removeElement', id: 'producto' }));
    exchange(a, b);
    expect(text(a)).toBe(text(b));
    const merged = readFromYDoc(a).doc as DiagramDocument;
    expect(merged.relations.map((r) => r.id)).not.toContain('nueva');
  });

  it('applies a reorder and a rename', () => {
    const ydoc = new Y.Doc();
    writeToYDoc(ydoc, base);
    const next = edit(
      base,
      { op: 'moveElement', id: 'producto', index: 0 },
      { op: 'renameElement', id: 'cliente', newId: 'comprador' },
    );
    writeToYDoc(ydoc, next);
    expect(readFromYDoc(ydoc).doc?.elements.map((e) => e.id)).toEqual(
      next.elements.map((e) => e.id),
    );
    expect(text(ydoc)).toBe(writeDiagram(next));
  });

  it('reports a damaged room instead of throwing', () => {
    const ydoc = new Y.Doc();
    writeToYDoc(ydoc, base);
    ydoc.getMap('meta').set('type', 'no-existe');
    const read = readFromYDoc(ydoc);
    expect(read.doc).toBeNull();
    expect(read.issues[0]?.severity).toBe('error');
  });

  it('compares values without regard to key order', () => {
    expect(stableJson({ b: 1, a: [{ d: 1, c: 2 }] })).toBe(
      stableJson({ a: [{ c: 2, d: 1 }], b: 1 }),
    );
  });
});
