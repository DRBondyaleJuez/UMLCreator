import { readFileSync } from 'node:fs';
import { readDiagram, stepLook, stepStates, type DiagramDocument } from '@diagram/core';
import { layoutGraph } from '@diagram/layout';
import { lightTheme, measureDocument, renderDiagram } from '@diagram/render';
import { describe, expect, it } from 'vitest';
import { stressDiagram } from '../workspace/stress.js';
import { buildEdges, buildNodes, sameIds } from './flowModel.js';

const doc = readDiagram(
  readFileSync(
    new URL('../../../../examples/class-tienda-pedidos.diagram.yaml', import.meta.url),
    'utf8',
  ),
).doc!;

const none = { selection: new Set<string>(), issues: new Map() };

describe('flowModel', () => {
  it('marks what a step hides, dims and highlights', async () => {
    const layout = await layoutGraph(doc, measureDocument(doc, lightTheme));
    const [first, , third] = stepStates(doc);
    const nodes = buildNodes(doc, layout, lightTheme, { ...none, step: first });
    expect(nodes.find((n) => n.id === 'cliente')!.className).toBeUndefined();
    const pedido = nodes.find((n) => n.id === 'pedido')!;
    expect(pedido.className).toBe('step-hidden');
    expect(pedido.selectable).toBe(false);
    const edges = buildEdges(doc, layout, lightTheme, { ...none, step: third });
    expect(edges.find((e) => e.id === 'pedido-contiene-items')!.className).toBe('step-highlight');
    expect(edges.find((e) => e.id === 'cliente-realiza-pedido')!.className).toBe('step-dim');
    expect(stepLook('cliente', null)).toBe('normal');
  });

  it('makes one node per element at its laid-out place, drawn like the export', async () => {
    const layout = await layoutGraph(doc, measureDocument(doc, lightTheme));
    const nodes = buildNodes(doc, layout, lightTheme, {
      selection: new Set(['pedido']),
      issues: new Map(),
    });
    expect(nodes.map((n) => n.id)).toEqual(['cliente', 'pedido', 'item-pedido', 'producto']);
    const producto = nodes.find((n) => n.id === 'producto')!;
    expect(producto.position).toEqual({ x: 480, y: 120 }); // pinned in the file
    expect(producto.data.pinned).toBe(true);
    expect(nodes.find((n) => n.id === 'pedido')!.selected).toBe(true);

    // The canvas markup for a box is the same markup the exporter writes, minus the offset.
    const exported = await renderDiagram(doc, { theme: lightTheme });
    expect(producto.data.markup).toContain('>Producto</text>');
    expect(exported).toContain('>+aplicarDescuento()</text>');
    expect(producto.data.markup).toContain('>+aplicarDescuento()</text>');
  });

  it('makes one edge per relation with its route', async () => {
    const layout = await layoutGraph(doc, measureDocument(doc, lightTheme));
    const edges = buildEdges(doc, layout, lightTheme, none);
    expect(edges.map((e) => [e.id, e.source, e.target])).toEqual([
      ['cliente-realiza-pedido', 'cliente', 'pedido'],
      ['pedido-contiene-items', 'pedido', 'item-pedido'],
      ['item-incluye-producto', 'item-pedido', 'producto'],
    ]);
    expect(edges[0]!.data!.route.points.length).toBeGreaterThanOrEqual(2);
  });

  it('skips elements the current layout does not know yet', async () => {
    const layout = await layoutGraph(doc, measureDocument(doc, lightTheme));
    const newer = {
      ...doc,
      elements: [...doc.elements, { id: 'pago', kind: 'class', name: 'Pago' }],
    } as DiagramDocument;
    expect(buildNodes(newer, layout, lightTheme, none)).toHaveLength(4);
  });

  it('builds a 200-node stress diagram quickly', async () => {
    const big = stressDiagram(200);
    const layout = await layoutGraph(big, measureDocument(big, lightTheme));
    const started = performance.now();
    const nodes = buildNodes(big, layout, lightTheme, none);
    const edges = buildEdges(big, layout, lightTheme, none);
    expect(nodes).toHaveLength(200);
    expect(edges).toHaveLength(199);
    expect(performance.now() - started).toBeLessThan(500);
  });

  it('compares id lists without caring about order', () => {
    expect(sameIds(['a', 'b'], ['b', 'a'])).toBe(true);
    expect(sameIds(['a'], ['a', 'b'])).toBe(false);
  });
});
