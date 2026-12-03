import { readFileSync } from 'node:fs';
import { readDiagram, type DiagramDocument } from '@diagram/core';
import { describe, expect, it } from 'vitest';
import { layoutDiagram, type LayoutSizes, type Rect } from './layout.js';

const doc = readDiagram(
  readFileSync(
    new URL('../../../examples/activity-devolucion.diagram.yaml', import.meta.url),
    'utf8',
  ),
).doc!;

function sizesFor(d: DiagramDocument): LayoutSizes {
  return {
    elements: Object.fromEntries(
      d.elements.map((e) => [
        e.id,
        e.kind === 'lane' ? { width: 140, height: 60 } : { width: 120, height: 40 },
      ]),
    ),
    labels: Object.fromEntries(
      d.relations
        .filter((r) => r.label)
        .map((r) => [r.id, [{ position: 'center' as const, width: 30, height: 18 }]]),
    ),
  };
}

const inside = (inner: Rect, outer: Rect) =>
  inner.x >= outer.x &&
  inner.x + inner.width <= outer.x + outer.width &&
  inner.y >= outer.y &&
  inner.y + inner.height <= outer.y + outer.height;

const crosses = (a: { x: number; y: number }, b: { x: number; y: number }, box: Rect) => {
  const [x0, x1] = [Math.min(a.x, b.x), Math.max(a.x, b.x)];
  const [y0, y1] = [Math.min(a.y, b.y), Math.max(a.y, b.y)];
  return (
    x1 > box.x + 2 && x0 < box.x + box.width - 2 && y1 > box.y + 2 && y0 < box.y + box.height - 2
  );
};

describe('swimlane layout', () => {
  it('puts lanes side by side, full height, each holding its own nodes', async () => {
    const result = await layoutDiagram(doc, sizesFor(doc));
    const cliente = result.nodes['carril-cliente']!;
    const tienda = result.nodes['carril-tienda']!;
    expect(tienda.x).toBe(cliente.x + cliente.width);
    expect(tienda.height).toBe(cliente.height);
    for (const element of doc.elements) {
      if (element.kind === 'lane' || !('parent' in element) || !element.parent) continue;
      expect(inside(result.nodes[element.id]!, result.nodes[element.parent]!), element.id).toBe(
        true,
      );
    }
  });

  it('keeps the flow going down', async () => {
    const result = await layoutDiagram(doc, sizesFor(doc));
    const y = (id: string) => result.nodes[id]!.y;
    expect(y('solicitar')).toBeGreaterThan(y('inicio'));
    expect(y('dentro-plazo')).toBeGreaterThan(y('solicitar'));
    expect(y('fin')).toBeGreaterThan(y('recibir'));
  });

  it('routes lines with right angles that never run through another box', async () => {
    const result = await layoutDiagram(doc, sizesFor(doc));
    const boxes = doc.elements.filter((e) => e.kind !== 'lane').map((e) => result.nodes[e.id]!);
    for (const relation of doc.relations) {
      const points = result.edges[relation.id]!.points;
      for (let i = 1; i < points.length; i++) {
        const [a, b] = [points[i - 1]!, points[i]!];
        expect(a.x === b.x || a.y === b.y).toBe(true);
        for (const box of boxes) {
          if (box.id === relation.from || box.id === relation.to) continue;
          expect(crosses(a, b, box), `${relation.id} through ${box.id}`).toBe(false);
        }
      }
    }
  });

  it('falls back to the graph layout when there are no lanes', async () => {
    const plain = {
      ...doc,
      elements: doc.elements
        .filter((e) => e.kind !== 'lane')
        .map((e) => ({ ...e, parent: undefined })),
    } as DiagramDocument;
    const result = await layoutDiagram(plain, sizesFor(plain));
    expect(Object.keys(result.nodes)).toHaveLength(plain.elements.length);
  });
});
