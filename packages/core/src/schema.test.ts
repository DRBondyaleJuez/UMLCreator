import { describe, expect, expectTypeOf, it } from 'vitest';
import { devolucionFlowchart, tiendaClassDiagram } from './__fixtures__/documents.js';
import { DIAGRAM_TYPE_NAMES, DIAGRAM_TYPES, isDiagramType } from './diagramTypes.js';
import {
  DiagramDocumentSchema,
  SCHEMA_VERSION,
  type ClassElement,
  type DiagramDocument,
  type DiagramElement,
  type DiagramType,
} from './schema.js';

function parse(input: unknown) {
  return DiagramDocumentSchema.safeParse(input);
}

function issuePaths(input: unknown): string[] {
  const result = parse(input);
  if (result.success) return [];
  return result.error.issues.map((i) => i.path.join('.'));
}

describe('DiagramDocumentSchema: valid documents', () => {
  it('accepts the PDF returns flowchart', () => {
    const result = parse(devolucionFlowchart());
    expect(result.success).toBe(true);
  });

  it('accepts the PDF class diagram with style, pins and steps', () => {
    const result = parse(tiendaClassDiagram());
    expect(result.success).toBe(true);
  });

  it('accepts a minimal document with empty elements and relations', () => {
    const minimal = {
      version: 1,
      id: 'empty',
      type: 'flowchart',
      title: 'Vacío',
      elements: [],
      relations: [],
    };
    expect(parse(minimal).success).toBe(true);
  });

  it('accepts a $schema line and Spanish text', () => {
    const doc = { ...devolucionFlowchart(), $schema: '../packages/core/schema/v1.json' };
    expect(parse(doc).success).toBe(true);
  });

  it('accepts every multiplicity form UML uses', () => {
    for (const m of ['1', '*', '0..1', '1..*', '0..*', '2..5']) {
      const doc = tiendaClassDiagram();
      doc.relations[0]!.multiplicity = { from: m, to: m };
      expect(parse(doc).success, m).toBe(true);
    }
  });
});

describe('DiagramDocumentSchema: common mistakes', () => {
  it('rejects an unknown diagram type', () => {
    expect(issuePaths({ ...devolucionFlowchart(), type: 'flowchrat' })).toEqual(['type']);
  });

  it('rejects a future file-format version', () => {
    expect(issuePaths({ ...devolucionFlowchart(), version: 2 })).toEqual(['version']);
  });

  it('rejects an element kind from another diagram type', () => {
    const doc = devolucionFlowchart() as unknown as { elements: { kind: string }[] };
    doc.elements[0]!.kind = 'class';
    expect(issuePaths(doc)).toEqual(['elements.0.kind']);
  });

  it('rejects a misspelled field instead of ignoring it', () => {
    const doc = tiendaClassDiagram() as unknown as { elements: Record<string, unknown>[] };
    const el = doc.elements[0]!;
    el.atributes = el.attributes;
    delete el.attributes;
    const result = parse(doc);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.code).toBe('unrecognized_keys');
  });

  it('rejects ids that are not kebab-case', () => {
    const doc = tiendaClassDiagram();
    doc.elements[2]!.id = 'Item Pedido';
    expect(issuePaths(doc)).toEqual(['elements.2.id']);
  });

  it('rejects a missing or empty name', () => {
    const doc = devolucionFlowchart();
    doc.elements[1]!.name = '';
    expect(issuePaths(doc)).toEqual(['elements.1.name']);
    const noName = devolucionFlowchart() as unknown as { elements: Record<string, unknown>[] };
    delete noName.elements[1]!.name;
    expect(issuePaths(noName)).toEqual(['elements.1.name']);
  });

  it('rejects a malformed multiplicity', () => {
    const doc = tiendaClassDiagram();
    doc.relations[1]!.multiplicity = { from: '1', to: 'many' };
    expect(issuePaths(doc)).toEqual(['relations.1.multiplicity.to']);
  });

  it('rejects class-only fields on a flowchart element', () => {
    const doc = devolucionFlowchart() as unknown as { elements: Record<string, unknown>[] };
    doc.elements[2]!.attributes = ['x'];
    expect(parse(doc).success).toBe(false);
  });

  it('rejects an unknown layout direction and a non-numeric pin', () => {
    const doc = tiendaClassDiagram() as unknown as { layout: Record<string, unknown> };
    doc.layout.direction = 'sideways';
    doc.layout.pinned = { producto: { x: '480', y: 120 } };
    expect(issuePaths(doc).sort()).toEqual(['layout.direction', 'layout.pinned.producto.x']);
  });
});

describe('types and registry', () => {
  it('infers TypeScript types from the schema', () => {
    expectTypeOf<DiagramDocument['type']>().toEqualTypeOf<DiagramType>();
    expectTypeOf<'usecase'>().toMatchTypeOf<DiagramType>();
    expectTypeOf<ClassElement['attributes']>().toEqualTypeOf<string[] | undefined>();
    expectTypeOf<DiagramElement>().toHaveProperty('kind');
  });

  it('lists every type with its element and relation kinds', () => {
    expect(DIAGRAM_TYPE_NAMES.slice(0, 4)).toEqual(['flowchart', 'class', 'usecase', 'component']);
    for (const type of DIAGRAM_TYPE_NAMES) {
      const info = DIAGRAM_TYPES[type];
      for (const kind of info.containerKinds) expect(info.elementKinds).toContain(kind);
    }
    expect(DIAGRAM_TYPES.class.relationKinds).toContain('composition');
    expect(DIAGRAM_TYPES.flowchart.elementKinds).toContain('decision');
    expect(isDiagramType('class')).toBe(true);
    expect(isDiagramType('toString')).toBe(false);
  });

  it('exposes the format version', () => {
    expect(SCHEMA_VERSION).toBe(1);
  });
});
