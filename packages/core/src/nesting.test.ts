import { describe, expect, it } from 'vitest';
import { applyOps } from './ops.js';
import type { DiagramDocument, DiagramElement, DiagramRelation } from './schema.js';
import { validateDiagram } from './validate.js';

function tienda(): DiagramDocument {
  return {
    version: 1,
    id: 'tienda',
    type: 'usecase',
    title: 'Tienda',
    elements: [
      { id: 'cliente', kind: 'actor', name: 'Cliente' },
      { id: 'sistema', kind: 'system', name: 'Sistema Tienda Online' },
      { id: 'comprar', kind: 'usecase', name: 'Comprar', parent: 'sistema' },
      { id: 'pagar', kind: 'usecase', name: 'Pagar', parent: 'sistema' },
    ],
    relations: [
      { id: 'cliente-comprar', kind: 'association', from: 'cliente', to: 'comprar' },
      { id: 'comprar-pagar', kind: 'include', from: 'comprar', to: 'pagar' },
    ],
  } as DiagramDocument;
}

const codes = (doc: DiagramDocument) => validateDiagram(doc).map((i) => `${i.code} ${i.path}`);

describe('use case rules', () => {
  it('accepts a valid diagram', () => {
    expect(validateDiagram(tienda())).toEqual([]);
  });

  it('checks which kinds each relation may connect', () => {
    const doc = tienda();
    (doc.relations as DiagramRelation[]).push(
      { id: 'mal-1', kind: 'include', from: 'cliente', to: 'pagar' },
      { id: 'mal-2', kind: 'association', from: 'comprar', to: 'pagar' },
      { id: 'mal-3', kind: 'generalization', from: 'cliente', to: 'pagar' },
    );
    expect(codes(doc)).toEqual([
      'invalid-connection relations[2].kind',
      'invalid-connection relations[3].kind',
      'invalid-connection relations[4].kind',
    ]);
  });

  it('keeps actors outside the system and lines off the boundary', () => {
    const doc = tienda();
    (doc.elements as DiagramElement[])[0] = {
      id: 'cliente',
      kind: 'actor',
      name: 'Cliente',
      parent: 'sistema',
    };
    (doc.relations as DiagramRelation[]).push({
      id: 'al-sistema',
      kind: 'association',
      from: 'cliente',
      to: 'sistema',
    });
    const issues = validateDiagram(doc);
    expect(issues.map((i) => i.code)).toEqual(['invalid-nesting', 'invalid-connection']);
    expect(issues[0]!.message).toContain('actors are outside the system');
    expect(issues[1]!.fix).toContain("inside 'sistema'");
  });
});

describe('nesting through parent', () => {
  it('reports an unknown parent with a suggestion', () => {
    const doc = tienda();
    (doc.elements[2] as { parent?: string }).parent = 'sistem';
    const [issue] = validateDiagram(doc);
    expect(issue).toMatchObject({ code: 'unknown-reference', path: 'elements[2].parent' });
    expect(issue!.message).toContain("Did you mean 'sistema'?");
  });

  it('only lets containers contain', () => {
    const doc = tienda();
    (doc.elements[3] as { parent?: string }).parent = 'comprar';
    expect(validateDiagram(doc)[0]).toMatchObject({
      code: 'invalid-nesting',
      path: 'elements[3].parent',
    });
  });

  it('finds loops in the nesting', () => {
    const doc: DiagramDocument = {
      version: 1,
      id: 'c',
      type: 'component',
      title: 'C',
      elements: [
        { id: 'a', kind: 'group', name: 'A', parent: 'b' },
        { id: 'b', kind: 'group', name: 'B', parent: 'a' },
      ],
      relations: [],
    };
    expect(validateDiagram(doc).map((i) => i.message)).toContainEqual(
      expect.stringContaining('ends up inside itself'),
    );
  });

  it('removing a container keeps what was inside it, and undo puts it back', () => {
    const before = tienda();
    const result = applyOps(before, [{ op: 'removeElement', id: 'sistema' }]);
    expect(result.ok).toBe(true);
    expect(result.doc.elements.map((e) => ('parent' in e ? e.parent : undefined))).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
    expect(applyOps(result.doc, result.inverseOps).doc).toEqual(before);
  });

  it('renaming a container updates what is inside it', () => {
    const result = applyOps(tienda(), [
      { op: 'renameElement', id: 'sistema', newId: 'tienda-online' },
    ]);
    expect(result.ok).toBe(true);
    expect(
      result.doc.elements.filter((e) => 'parent' in e && e.parent === 'tienda-online'),
    ).toHaveLength(2);
  });
});
