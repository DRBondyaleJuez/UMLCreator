import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { importPlantuml, readDiagram } from '@diagram/core';
import { Window } from 'happy-dom';
import { describe, expect, it } from 'vitest';
import { drawioElementId, drawioRelationId, exportDrawio } from './drawio.js';

const examples = fileURLToPath(new URL('../../../examples/', import.meta.url));
const load = (name: string) => readDiagram(readFileSync(`${examples}${name}`, 'utf8')).doc!;

const window = new Window();

function parse(xml: string) {
  const dom = new window.DOMParser().parseFromString(xml, 'text/xml');
  const cells = [...dom.querySelectorAll('mxCell')];
  return {
    dom,
    cells,
    vertices: cells.filter((c) => c.getAttribute('vertex') === '1'),
    edges: cells.filter((c) => c.getAttribute('edge') === '1'),
  };
}

describe('exportDrawio', () => {
  it('writes one vertex per element and one edge per relation', async () => {
    const doc = load('class-tienda-pedidos.diagram.yaml');
    const { dom, cells, vertices, edges } = parse(await exportDrawio(doc));
    expect(dom.querySelector('parsererror')).toBeNull();
    expect(dom.querySelector('mxfile mxGraphModel root')).not.toBeNull();
    // The two root cells every draw.io page has.
    expect(cells[0]!.getAttribute('id')).toBe('0');
    expect(cells[1]!.getAttribute('parent')).toBe('0');
    expect(vertices).toHaveLength(doc.elements.length);
    expect(edges).toHaveLength(doc.relations.length);
    expect(vertices.map((v) => v.getAttribute('value'))).toEqual(
      expect.arrayContaining(doc.elements.map((e) => e.name)),
    );
    const ids = new Set(vertices.map((v) => v.getAttribute('id')));
    for (const relation of doc.relations) {
      const edge = edges.find((e) => e.getAttribute('id') === drawioRelationId(relation.id))!;
      expect(edge.getAttribute('value')).toBe(relation.label);
      expect(edge.getAttribute('source')).toBe(drawioElementId(relation.from));
      expect(edge.getAttribute('target')).toBe(drawioElementId(relation.to));
      expect(ids.has(edge.getAttribute('source'))).toBe(true);
    }
    for (const vertex of vertices) {
      const box = vertex.querySelector('mxGeometry')!;
      expect(Number(box.getAttribute('width'))).toBeGreaterThan(0);
      expect(Number(box.getAttribute('x'))).toBeGreaterThanOrEqual(0);
    }
  });

  it('is deterministic', async () => {
    const doc = load('sequence-checkout.diagram.yaml');
    expect(await exportDrawio(doc)).toBe(await exportDrawio(doc));
  });

  it('keeps Spanish text and escapes XML characters', async () => {
    const { doc } = importPlantuml(
      '@startuml\nclass "Línea & <pedido>" as L\nclass Cliente\nCliente --> L : ¿añade "ítem"?\n@enduml',
    );
    const xml = await exportDrawio(doc!);
    expect(xml).toContain('value="Línea &amp; &lt;pedido&gt;"');
    const { vertices, edges } = parse(xml);
    expect(vertices.map((v) => v.getAttribute('value'))).toContain('Línea & <pedido>');
    expect(edges[0]!.getAttribute('value')).toBe('¿añade "ítem"?');
  });

  it('exports every example diagram', async () => {
    for (const name of readdirSync(examples).filter((f) => f.endsWith('.diagram.yaml'))) {
      const doc = load(name);
      const { vertices, edges } = parse(await exportDrawio(doc));
      if (doc.type !== 'c4') {
        expect(vertices.length, name).toBe(doc.elements.length);
        expect(edges.length, name).toBe(doc.relations.length);
      }
    }
  });
});
