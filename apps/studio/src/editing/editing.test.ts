import { readFileSync } from 'node:fs';
import { applyOps, readDiagram, validateDiagram, type ClassDocument } from '@diagram/core';
import { describe, expect, it } from 'vitest';
import {
  allowedRelationKinds,
  issuesByItem,
  newElementOps,
  newRelationOps,
  uniqueId,
} from './create.js';
import { changedIds } from './diff.js';
import {
  displayValue,
  elementFields,
  fieldOperation,
  objectValue,
  parseValue,
  relationFields,
} from './schemaForm.js';

const tienda = readDiagram(
  readFileSync(
    new URL('../../../../examples/class-tienda-pedidos.diagram.yaml', import.meta.url),
    'utf8',
  ),
).doc as ClassDocument;

describe('schema forms', () => {
  it('lists the fields of each element and relation schema, in schema order', () => {
    expect(elementFields('class').map((f) => [f.key, f.kind])).toEqual([
      ['id', 'id'],
      ['kind', 'enum'],
      ['name', 'text'],
      ['stereotype', 'text'],
      ['description', 'longText'],
      ['attributes', 'lines'],
      ['methods', 'lines'],
    ]);
    const multiplicity = relationFields('class').find((f) => f.key === 'multiplicity')!;
    expect(multiplicity.kind).toBe('object');
    expect(multiplicity.fields!.map((f) => f.key)).toEqual(['from', 'to']);
    expect(relationFields('flowchart').find((f) => f.key === 'from')!.kind).toBe('ref');
    expect(elementFields('flowchart').find((f) => f.key === 'kind')!.options).toEqual([
      'start',
      'end',
      'process',
      'decision',
      'io',
    ]);
  });

  it('converts between form text and document values', () => {
    const [, , name, stereotype, , attributes] = elementFields('class');
    expect(displayValue(attributes!, ['+a: Int', '+b: Int'])).toBe('+a: Int\n+b: Int');
    expect(parseValue(attributes!, ' +a: Int \n\n+b: Int ')).toEqual(['+a: Int', '+b: Int']);
    expect(parseValue(attributes!, '\n')).toBeNull();
    expect(parseValue(stereotype!, '')).toBeNull(); // optional: removed
    expect(parseValue(name!, '')).toBe(''); // required: core rejects it with a message
  });

  it('turns a field change into exactly one operation, or none when unchanged', () => {
    const pedido = tienda.elements.find((e) => e.id === 'pedido')!;
    const fields = elementFields('class');
    const field = (key: string) => fields.find((f) => f.key === key)!;
    const target = { group: 'element' as const, item: pedido };
    expect(fieldOperation(target, field('name'), 'Pedido')).toBeNull();
    expect(fieldOperation(target, field('name'), 'Orden')).toEqual({
      op: 'updateElement',
      id: 'pedido',
      changes: { name: 'Orden' },
    });
    expect(fieldOperation(target, field('id'), 'orden')).toEqual({
      op: 'renameElement',
      id: 'pedido',
      newId: 'orden',
    });
    const relation = tienda.relations[0]!;
    const idField = relationFields('class').find((f) => f.key === 'id')!;
    expect(fieldOperation({ group: 'relation', item: relation }, idField, 'otro')).toBeNull();
  });

  it('edits one part of a multiplicity', () => {
    expect(objectValue({ from: '1', to: '0..*' }, 'to', '1..*')).toEqual({ from: '1', to: '1..*' });
    expect(objectValue({ from: '1' }, 'from', null)).toBeNull();
  });
});

describe('creating on the canvas', () => {
  it('makes unique, readable ids', () => {
    expect(uniqueId('Item pedido', new Set())).toBe('item-pedido');
    expect(uniqueId('Class', new Set(['class', 'class-2']))).toBe('class-3');
    expect(uniqueId('¿?', new Set())).toBe('item');
  });

  it('adds a pinned element that passes validation', () => {
    const { id, ops } = newElementOps(tienda, 'interface', { x: 10.4, y: 20.6 });
    expect(id).toBe('interface');
    const result = applyOps(tienda, ops);
    expect(result.ok).toBe(true);
    expect(result.doc.layout?.pinned?.interface).toEqual({ x: 10, y: 21 });
    expect(validateDiagram(result.doc).filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('offers only the relation kinds allowed between two element kinds', () => {
    const withInterface = applyOps(tienda, newElementOps(tienda, 'interface', { x: 0, y: 0 }).ops)
      .doc as ClassDocument;
    const kinds = allowedRelationKinds(withInterface, 'pedido', 'interface');
    expect(kinds).toContain('realization');
    expect(kinds).not.toContain('inheritance');
    expect(allowedRelationKinds(withInterface, 'pedido', 'cliente')).not.toContain('realization');
    const { ops } = newRelationOps(withInterface, 'realization', 'pedido', 'interface');
    expect(applyOps(withInterface, ops).ok).toBe(true);
  });

  it('finds which item each issue is about', () => {
    const broken = { ...tienda, layout: { pinned: { fantasma: { x: 0, y: 0 } } } };
    broken.elements = [...tienda.elements, { id: 'pedido', kind: 'class', name: 'Copia' }];
    const byItem = issuesByItem(broken, validateDiagram(broken));
    expect(byItem.get('pedido')?.[0]?.code).toBe('duplicate-id');
    expect(byItem.get('fantasma')?.[0]?.code).toBe('stale-pin');
  });
});

describe('changedIds', () => {
  it('lists new and modified elements and relations', () => {
    const after = {
      ...tienda,
      elements: tienda.elements.map((e) => (e.id === 'pedido' ? { ...e, name: 'Orden' } : e)),
      relations: [
        ...tienda.relations,
        { id: 'nueva', kind: 'dependency' as const, from: 'pedido', to: 'producto' },
      ],
    };
    expect(changedIds(tienda, after)).toEqual(['pedido', 'nueva']);
    expect(changedIds(tienda, tienda)).toEqual([]);
    expect(changedIds(null, tienda)).toHaveLength(7);
  });
});
