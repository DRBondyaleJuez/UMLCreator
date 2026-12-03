import { readFileSync } from 'node:fs';
import { readDiagram, type DiagramDocument } from '@diagram/core';
import { describe, expect, it } from 'vitest';
import type { LayoutSizes } from './layout.js';
import { layoutDiagram } from './layout.js';
import { layoutSequence } from './sequence.js';

function example(name: string): DiagramDocument {
  const text = readFileSync(new URL(`../../../examples/${name}`, import.meta.url), 'utf8');
  return readDiagram(text).doc!;
}

/** Every participant 100×40; every message label 80×18. */
function sizesFor(doc: DiagramDocument): LayoutSizes {
  return {
    elements: Object.fromEntries(doc.elements.map((e) => [e.id, { width: 100, height: 40 }])),
    labels: Object.fromEntries(
      doc.relations.map((r) => [r.id, [{ position: 'center' as const, width: 80, height: 18 }]]),
    ),
  };
}

const checkout = example('sequence-checkout.diagram.yaml');
const rechazado = example('sequence-pago-rechazado.diagram.yaml');

describe('sequence layout', () => {
  it('puts participants in columns in file order, messages in rows in file order', () => {
    const result = layoutSequence(checkout, sizesFor(checkout));
    const xs = checkout.elements.map((e) => result.nodes[e.id]!.x);
    expect([...xs].sort((a, b) => a - b)).toEqual(xs);
    const ys = checkout.relations.map((r) => result.edges[r.id]!.points[0]!.y);
    for (let i = 1; i < ys.length; i++) expect(ys[i]!).toBeGreaterThan(ys[i - 1]!);
    expect(result.sequence!.rows.map((r) => r.id)).toEqual(checkout.relations.map((r) => r.id));
  });

  it('draws every message as a horizontal line between the two lifelines', () => {
    const result = layoutSequence(checkout, sizesFor(checkout));
    const lifeline = new Map(result.sequence!.lifelines.map((l) => [l.id, l.x]));
    for (const message of checkout.relations) {
      const [a, b] = result.edges[message.id]!.points;
      expect(a!.y).toBe(b!.y);
      // Ends at the lifeline, or at the edge of an activation bar on it (5 px away).
      expect(Math.abs(a!.x - lifeline.get(message.from)!)).toBeLessThanOrEqual(10);
      expect(Math.abs(b!.x - lifeline.get(message.to)!)).toBeLessThanOrEqual(10);
    }
  });

  it('activates a participant from a call until its reply', () => {
    const result = layoutSequence(checkout, sizesFor(checkout));
    const y = (id: string) => result.edges[id]!.points[0]!.y;
    const pagos = result.sequence!.activations.filter((a) => a.participant === 'pagos');
    expect(pagos).toHaveLength(1);
    expect(pagos[0]!.y).toBe(y('solicitar-pago'));
    expect(pagos[0]!.y + pagos[0]!.height).toBe(y('confirmacion-pago'));
    // A call without a reply ends when the caller moves on.
    const db = result.sequence!.activations.filter((a) => a.participant === 'base-de-datos');
    expect(db.map((a) => a.y + a.height).every((end) => end < y('pedido-creado'))).toBe(true);
  });

  it('makes room for long labels between neighbouring columns', () => {
    const base = sizesFor(checkout);
    const sizes: LayoutSizes = {
      ...base,
      labels: { ...base.labels, 'post-checkout': [{ position: 'center', width: 400, height: 18 }] },
    };
    const result = layoutSequence(checkout, sizes);
    const gap = result.nodes.api!.x - result.nodes.web!.x;
    expect(gap).toBeGreaterThanOrEqual(400);
  });

  it('boxes a fragment around its messages, with a divider per else section', () => {
    const result = layoutSequence(rechazado, sizesFor(rechazado));
    const [fragment] = result.sequence!.fragments;
    const y = (id: string) => result.edges[id]!.points[0]!.y;
    expect(fragment).toMatchObject({ id: 'resultado-pago', kind: 'alt' });
    expect(fragment!.y).toBeLessThan(y('pago-aprobado'));
    expect(fragment!.y + fragment!.height).toBeGreaterThan(y('mostrar-error'));
    expect(fragment!.sections).toHaveLength(1);
    expect(fragment!.sections[0]!.y).toBeGreaterThan(y('confirmacion-pedido'));
    expect(fragment!.sections[0]!.y).toBeLessThan(y('pago-rechazado'));
    // It spans from the client's lifeline to the bank's.
    const lifeline = new Map(result.sequence!.lifelines.map((l) => [l.id, l.x]));
    expect(fragment!.x).toBeLessThan(lifeline.get('cliente')!);
    expect(fragment!.x + fragment!.width).toBeGreaterThan(lifeline.get('banco')!);
  });

  it('repeats the participants under the last message', () => {
    const result = layoutSequence(checkout, sizesFor(checkout));
    const last = Math.max(...Object.values(result.edges).map((e) => e.points[0]!.y));
    for (const element of checkout.elements) {
      expect(result.sequence!.footers[element.id]!.y).toBeGreaterThan(last);
    }
  });

  it('draws a message to itself as a loop', () => {
    const doc = {
      ...checkout,
      relations: [
        ...checkout.relations,
        { id: 'registrar', kind: 'sync', from: 'api', to: 'api', label: 'Registrar' },
      ],
    } as DiagramDocument;
    const loop = layoutSequence(doc, sizesFor(doc)).edges.registrar!;
    expect(loop.points).toHaveLength(4);
    expect(loop.points[1]!.x).toBeGreaterThan(loop.points[0]!.x);
    expect(loop.points[2]!.y).toBeGreaterThan(loop.points[1]!.y);
  });

  it('is what layoutDiagram uses for sequence diagrams, and is deterministic', async () => {
    const a = await layoutDiagram(checkout, sizesFor(checkout));
    const b = await layoutDiagram(structuredClone(checkout), sizesFor(checkout));
    expect(a).toEqual(b);
    expect(a.sequence).toBeDefined();
  });
});
