import { readFileSync } from 'node:fs';
import { readDiagram } from '@diagram/core';
import { describe, expect, it } from 'vitest';
import { blockAtLine, completionsAt, findItemBlocks } from './yamlText.js';

const text = readFileSync(
  new URL('../../../../examples/class-tienda-pedidos.diagram.yaml', import.meta.url),
  'utf8',
);
const doc = readDiagram(text).doc!;
const lines = text.split('\n');
const lineOf = (snippet: string) => lines.findIndex((l) => l.includes(snippet)) + 1;

/** Completions with the cursor right after `prefix`, appended to the text up to `afterLine`. */
function complete(afterLine: string, prefix: string) {
  const cut = text.indexOf(afterLine) + afterLine.length;
  const source = `${text.slice(0, cut)}\n${prefix}`;
  return completionsAt(source, source.length, doc);
}

describe('findItemBlocks', () => {
  it('finds every element and relation block with its lines', () => {
    const blocks = findItemBlocks(text);
    expect(blocks.map((b) => `${b.group}:${b.id}`)).toEqual([
      'elements:cliente',
      'elements:pedido',
      'elements:item-pedido',
      'elements:producto',
      'relations:cliente-realiza-pedido',
      'relations:pedido-contiene-items',
      'relations:item-incluye-producto',
    ]);
    const pedido = blocks[1]!;
    expect(pedido.fromLine).toBe(lineOf('- id: pedido'));
    expect(pedido.toLine).toBe(lineOf('methods: ["+calcularTotal()"'));
    // The last relation ends before the blank line and `style:`.
    expect(blocks.at(-1)!.toLine).toBe(lineOf('multiplicity: {from: "1", to: "1"}'));
  });

  it('tells which block a line is in', () => {
    const blocks = findItemBlocks(text);
    expect(blockAtLine(blocks, lineOf('+precioUnitario'))?.id).toBe('item-pedido');
    expect(blockAtLine(blocks, lineOf('title:'))).toBeUndefined();
  });
});

describe('completionsAt', () => {
  it('offers element keys inside elements', () => {
    const result = complete('methods: ["+actualizarStock()", "+aplicarDescuento()"]', '    ste');
    expect(result?.options.map((o) => o.label)).toContain('stereotype');
    expect(result?.options.map((o) => o.label)).not.toContain('from');
  });

  it('offers relation keys and element ids inside relations', () => {
    expect(complete('    label: incluye', '    multi')?.options.map((o) => o.label)).toContain(
      'multiplicity',
    );
    const ids = complete('    label: incluye', '    to: pro')!;
    expect(ids.options.map((o) => o.label)).toEqual([
      'cliente',
      'pedido',
      'item-pedido',
      'producto',
    ]);
    expect(ids.from).toBe(text.indexOf('    label: incluye') + '    label: incluye'.length + 1 + 8);
  });

  it('offers the kinds that fit the section and diagram type', () => {
    const elementKinds = complete('    name: Producto', '    kind: ')!.options.map((o) => o.label);
    expect(elementKinds).toEqual(['class', 'abstract', 'interface', 'enum']);
    const relationKinds = complete('    label: incluye', '    kind: ')!.options.map((o) => o.label);
    expect(relationKinds).toContain('composition');
  });

  it('offers top-level keys and settings values', () => {
    expect(complete('  legend: true', 'ste')?.options.map((o) => o.label)).toContain('steps');
    expect(complete('  engine: elk-layered', '  direction: ')?.options.map((o) => o.label)).toEqual(
      ['down', 'right', 'up', 'left'],
    );
    expect(
      complete('    note: Todo empieza con un Cliente.', '  - show: [ped')?.options.length,
    ).toBe(7);
  });
});
