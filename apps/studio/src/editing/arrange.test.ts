import { readFileSync } from 'node:fs';
import { applyOps, readDiagram, type DiagramDocument } from '@diagram/core';
import { describe, expect, it } from 'vitest';
import {
  alignOps,
  deleteOps,
  dropOps,
  duplicateOps,
  relayoutOps,
  snapToGuides,
} from './arrange.js';

const tienda = readDiagram(
  readFileSync(
    new URL('../../../../examples/class-tienda-pedidos.diagram.yaml', import.meta.url),
    'utf8',
  ),
).doc as DiagramDocument;

const rects = {
  cliente: { x: 0, y: 0, width: 100, height: 50 },
  pedido: { x: 10, y: 200, width: 120, height: 60 },
  producto: { x: 300, y: 90, width: 80, height: 40 },
};

describe('arrange', () => {
  it('deletes elements with their relations, and lone relations, in one valid batch', () => {
    const ops = deleteOps(tienda, ['pedido', 'cliente-realiza-pedido', 'item-incluye-producto']);
    expect(ops).toEqual([
      { op: 'removeRelation', id: 'item-incluye-producto' },
      { op: 'removeElement', id: 'pedido' },
    ]);
    const result = applyOps(tienda, ops);
    expect(result.ok).toBe(true);
    expect(result.doc.relations).toEqual([]);
  });

  it('duplicates elements, their pins and the relations between them', () => {
    const { ops, ids } = duplicateOps(tienda, ['cliente', 'pedido'], rects);
    expect(ids).toEqual(['cliente-copy', 'pedido-copy']);
    const result = applyOps(tienda, ops);
    expect(result.ok).toBe(true);
    expect(result.doc.layout?.pinned?.['cliente-copy']).toEqual({ x: 24, y: 24 });
    expect(result.doc.relations.at(-1)).toMatchObject({
      id: 'cliente-realiza-pedido-copy',
      from: 'cliente-copy',
      to: 'pedido-copy',
    });
  });

  it('aligns edges and centres', () => {
    const ids = ['cliente', 'pedido', 'producto'];
    expect(alignOps(ids, rects, 'left').map((op) => 'x' in op && op.x)).toEqual([0, 0, 0]);
    expect(alignOps(ids, rects, 'right').map((op) => 'x' in op && op.x)).toEqual([280, 260, 300]);
    expect(alignOps(ids, rects, 'top').map((op) => 'y' in op && op.y)).toEqual([0, 0, 0]);
    expect(alignOps(ids, rects, 'middle').map((op) => 'y' in op && op.y)).toEqual([0, -5, 5]);
    expect(alignOps(['cliente'], rects, 'left')).toEqual([]);
  });

  it('re-layout unpins every pinned element', () => {
    expect(relayoutOps(tienda)).toEqual([{ op: 'unpin', id: 'producto' }]);
  });

  it('pins dropped boxes at whole pixels', () => {
    expect(dropOps([{ id: 'a', x: 10.4, y: -3.6 }])).toEqual([
      { op: 'pin', id: 'a', x: 10, y: -4 },
    ]);
  });

  it('snaps a dragged box to a nearby edge and shows a guide', () => {
    const moving = { x: 104, y: 400, width: 50, height: 30 };
    const snapped = snapToGuides(moving, [rects.cliente]);
    expect(snapped.x).toBe(100); // its left edge meets cliente's right edge
    expect(snapped.y).toBe(400);
    expect(snapped.guides).toEqual([{ axis: 'x', at: 100, from: 0, to: 430 }]);
  });

  it('leaves a box alone when nothing is near', () => {
    const moving = { x: 700, y: 700, width: 50, height: 30 };
    expect(snapToGuides(moving, Object.values(rects))).toEqual({ x: 700, y: 700, guides: [] });
  });
});
