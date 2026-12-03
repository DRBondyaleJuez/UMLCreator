import { readFileSync } from 'node:fs';
import { readDiagram, type DiagramDocument } from '@diagram/core';
import { describe, expect, it } from 'vitest';
import { layoutDiagram, type LayoutSizes } from './layout.js';
import { dayNumber } from './timeline.js';

function example(name: string): DiagramDocument {
  return readDiagram(readFileSync(new URL(`../../../examples/${name}`, import.meta.url), 'utf8'))
    .doc!;
}

const sizesFor = (doc: DiagramDocument): LayoutSizes => ({
  elements: Object.fromEntries(doc.elements.map((e) => [e.id, { width: 150, height: 20 }])),
});

describe('timeline layout', () => {
  const doc = example('timeline-proyecto.diagram.yaml');

  it('draws bars to scale: same length for the same number of days', async () => {
    const result = await layoutDiagram(doc, sizesFor(doc));
    const { requisitos, devoluciones } = result.nodes;
    // Requisitos: 12 days; Devoluciones: 19 days.
    expect(devoluciones!.width / requisitos!.width).toBeCloseTo(19 / 12, 2);
    // Later dates are further right.
    expect(result.nodes.salida!.x).toBeGreaterThan(result.nodes.pruebas!.x);
  });

  it('gives each item its own row, grouped under its section', async () => {
    const result = await layoutDiagram(doc, sizesFor(doc));
    const rows = result.timeline!.rows.map((r) => r.id);
    expect(rows.slice(0, 4)).toEqual(['diseno', 'requisitos', 'prototipo', 'diseno-aprobado']);
    const ys = result.timeline!.rows.map((r) => r.y);
    expect([...ys].sort((a, b) => a - b)).toEqual(ys);
    const band = result.nodes.diseno!;
    const bar = result.nodes.prototipo!;
    expect(bar.y).toBeGreaterThan(band.y);
    expect(bar.y + bar.height).toBeLessThan(band.y + band.height);
  });

  it('labels the calendar by month for a plan of a few months', async () => {
    const result = await layoutDiagram(doc, sizesFor(doc));
    expect(result.timeline!.ticks.map((t) => t.label)).toEqual(['2027-02', '2027-03', '2027-04']);
  });

  it('draws dependencies from the end of one item to the start of the next', async () => {
    const result = await layoutDiagram(doc, sizesFor(doc));
    const edge = result.edges['catalogo-carrito']!;
    const catalogo = result.nodes.catalogo!;
    const carrito = result.nodes.carrito!;
    expect(edge.points[0]!.x).toBe(catalogo.x + catalogo.width);
    expect(edge.points.at(-1)!.x).toBe(carrito.x);
  });

  it('counts days in UTC, the same on every machine', () => {
    expect(dayNumber('2027-01-02') - dayNumber('2027-01-01')).toBe(1);
    expect(dayNumber('2027-03-01') - dayNumber('2027-02-28')).toBe(1);
  });
});

describe('mind map layout', () => {
  const doc = example('mindmap-tienda.diagram.yaml');

  it('puts half the main topics on each side of the root, deeper topics further out', async () => {
    const result = await layoutDiagram(doc, sizesFor(doc));
    const root = result.nodes.tienda!;
    const centre = root.x + root.width / 2;
    expect(result.nodes.catalogo!.x).toBeGreaterThan(centre);
    expect(result.nodes.compra!.x).toBeGreaterThan(centre);
    expect(result.nodes.clientes!.x).toBeLessThan(centre);
    expect(result.nodes.posventa!.x).toBeLessThan(centre);
    expect(result.nodes.reembolsos!.x).toBeLessThan(result.nodes.devoluciones!.x);
  });

  it('never overlaps two topics', async () => {
    const result = await layoutDiagram(doc, sizesFor(doc));
    const boxes = Object.values(result.nodes);
    for (const [i, a] of boxes.entries()) {
      for (const b of boxes.slice(i + 1)) {
        const overlap =
          a.x < b.x + b.width &&
          b.x < a.x + a.width &&
          a.y < b.y + b.height &&
          b.y < a.y + a.height;
        expect(overlap, `${a.id} and ${b.id}`).toBe(false);
      }
    }
  });

  it('has a branch for every topic', async () => {
    const result = await layoutDiagram(doc, sizesFor(doc));
    expect(result.mindmap!.branches).toHaveLength(doc.elements.length - 1);
  });
});
