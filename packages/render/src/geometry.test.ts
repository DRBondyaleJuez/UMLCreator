import { readFileSync } from 'node:fs';
import { readDiagram, type ClassElement, type DiagramDocument } from '@diagram/core';
import { layoutGraph } from '@diagram/layout';
import { describe, expect, it } from 'vitest';
import {
  elementGeometry,
  MAX_LABEL_WIDTH,
  measureDocument,
  relationLabelSizes,
  wrapText,
  type ClassGeometry,
  type ShapeGeometry,
} from './geometry.js';
import { measureText } from './text.js';
import { lightTheme as theme } from './theme.js';

function example(name: string): DiagramDocument {
  const text = readFileSync(new URL(`../../../examples/${name}`, import.meta.url), 'utf8');
  return readDiagram(text).doc!;
}

describe('wrapText', () => {
  it('keeps short labels on one line', () => {
    expect(wrapText('Inicio', 200, { size: 14 })).toEqual(['Inicio']);
  });

  it('wraps long labels at word boundaries', () => {
    const lines = wrapText('Generar etiqueta de envío y enviar al cliente por correo', 160, {
      size: 14,
    });
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) expect(measureText(line, { size: 14 })).toBeLessThanOrEqual(160);
    expect(lines.join(' ')).toBe('Generar etiqueta de envío y enviar al cliente por correo');
  });

  it('never splits a word', () => {
    expect(wrapText('Supercalifragilístico', 20, { size: 14 })).toEqual(['Supercalifragilístico']);
  });
});

describe('elementGeometry', () => {
  it('fits a flowchart label inside each shape with padding', () => {
    for (const kind of ['start', 'process', 'decision', 'io'] as const) {
      const g = elementGeometry(
        'flowchart',
        { id: 'x', kind, name: '¿Dentro de 30 días?' },
        theme,
      ) as ShapeGeometry;
      const textWidth = measureText('¿Dentro de 30 días?', { size: g.fontSize });
      expect(g.width).toBeGreaterThan(textWidth);
      expect(g.height).toBeGreaterThanOrEqual(g.lines.length * g.lineHeight);
    }
  });

  it('makes a diamond large enough that its text stays inside the diamond', () => {
    const g = elementGeometry(
      'flowchart',
      { id: 'x', kind: 'decision', name: '¿Producto en buen estado?' },
      theme,
    ) as ShapeGeometry;
    const tw = Math.max(...g.lines.map((l) => measureText(l, { size: g.fontSize })));
    const th = g.lines.length * g.lineHeight;
    expect(tw / g.width + th / g.height).toBeLessThanOrEqual(1);
  });

  it('wraps very long flowchart labels', () => {
    const g = elementGeometry(
      'flowchart',
      {
        id: 'x',
        kind: 'process',
        name: 'Generar etiqueta de envío para la devolución del producto',
      },
      theme,
    ) as ShapeGeometry;
    expect(g.lines.length).toBeGreaterThan(1);
    expect(g.width).toBeLessThanOrEqual(MAX_LABEL_WIDTH + 2 * theme.space.lg + 1);
  });

  it('sizes class boxes to their widest line and stacks compartments', () => {
    const producto: ClassElement = {
      id: 'producto',
      kind: 'class',
      name: 'Producto',
      attributes: ['+id: String', '+nombre: String', '+categoria: String'],
      methods: ['+actualizarStock()', '+aplicarDescuento()'],
    };
    const g = elementGeometry('class', producto, theme) as ClassGeometry;
    expect(g.width).toBeGreaterThanOrEqual(measureText('+aplicarDescuento()', { size: 12 }) + 24);
    expect(g.width).toBeGreaterThanOrEqual(measureText('Producto', { size: 14, weight: 'bold' }));
    expect(g.sections).toHaveLength(2);
    expect(g.sections[0]!.top).toBe(g.headerHeight);
    expect(g.sections[1]!.top).toBeCloseTo(g.sections[0]!.top + g.sections[0]!.height, 5);
    expect(g.height).toBeGreaterThanOrEqual(g.sections[1]!.top + g.sections[1]!.height);
  });

  it('shows «interface» and keeps empty compartments thin', () => {
    const g = elementGeometry(
      'class',
      { id: 'pagable', kind: 'interface', name: 'Pagable', methods: ['+pagar()'] },
      theme,
    ) as ClassGeometry;
    expect(g.stereotype).toBe('«interface»');
    expect(g.sections[0]!.lines).toEqual([]);
    expect(g.sections[0]!.height).toBeLessThan(g.sections[1]!.height);
  });

  it('draws a header only for a class with no members', () => {
    const g = elementGeometry(
      'class',
      { id: 'a', kind: 'abstract', name: 'Pago' },
      theme,
    ) as ClassGeometry;
    expect(g.sections).toEqual([]);
    expect(g.italicName).toBe(true);
    expect(g.height).toBe(Math.ceil(g.headerHeight));
  });

  it('uses an explicit stereotype over the implied one', () => {
    const g = elementGeometry(
      'class',
      { id: 'e', kind: 'enum', name: 'Estado', stereotype: 'enum' },
      theme,
    ) as ClassGeometry;
    expect(g.stereotype).toBe('«enum»');
  });
});

describe('relationLabelSizes', () => {
  it('measures the label and both multiplicities', () => {
    const sizes = relationLabelSizes(
      {
        id: 'r',
        kind: 'association',
        from: 'a',
        to: 'b',
        label: 'realiza',
        multiplicity: { from: '1', to: '0..*' },
      },
      theme,
    );
    expect(sizes.map((s) => [s.position, s.text])).toEqual([
      ['center', 'realiza'],
      ['tail', '1'],
      ['head', '0..*'],
    ]);
  });

  it('has nothing to measure for a bare flow', () => {
    expect(relationLabelSizes({ id: 'f', kind: 'flow', from: 'a', to: 'b' }, theme)).toEqual([]);
  });
});

describe('measured layout of the PDF examples', () => {
  it.each(['flowchart-devolucion.diagram.yaml', 'class-tienda-pedidos.diagram.yaml'])(
    '%s lays out deterministically with measured sizes',
    async (file) => {
      const doc = example(file);
      const sizes = measureDocument(doc, theme);
      const first = await layoutGraph(doc, sizes);
      expect(await layoutGraph(doc, measureDocument(doc, theme))).toEqual(first);
      for (const element of doc.elements) {
        expect(first.nodes[element.id]).toMatchObject(sizes.elements[element.id]!);
      }
      for (const [id, point] of Object.entries(doc.layout?.pinned ?? {})) {
        expect(first.nodes[id]).toMatchObject(point);
      }
    },
  );
});
