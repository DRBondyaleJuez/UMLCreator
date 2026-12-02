import { describe, expect, it } from 'vitest';
import { devolucionFlowchart, tiendaClassDiagram } from './__fixtures__/documents.js';
import { formatPath, parsePath, type Issue } from './issues.js';
import type { ClassDocument } from './schema.js';
import { closest, slugify } from './suggest.js';
import { validateDiagram } from './validate.js';
import { readDiagram, writeDiagram } from './yaml.js';

function only(issues: Issue[], code: Issue['code']): Issue[] {
  return issues.filter((i) => i.code === code);
}

function expectActionable(issue: Issue | undefined) {
  expect(issue).toBeDefined();
  expect(issue!.path).toBeTruthy();
  expect(issue!.message.length).toBeGreaterThan(10);
  expect(issue!.fix, `no fix for: ${issue!.message}`).toBeTruthy();
}

describe('validateDiagram: valid documents', () => {
  it('finds no issues in the PDF examples', () => {
    expect(validateDiagram(devolucionFlowchart())).toEqual([]);
    expect(validateDiagram(tiendaClassDiagram())).toEqual([]);
  });
});

describe('schema issues are actionable', () => {
  it('suggests the closest diagram type', () => {
    const [issue] = validateDiagram({ ...tiendaClassDiagram(), type: 'clas' });
    expect(issue).toMatchObject({ code: 'schema', path: 'type', fix: "Did you mean 'class'?" });
    expect(issue!.message).toContain('Supported types: flowchart, class');
  });

  it('names the element by id and suggests the closest kind', () => {
    const doc = tiendaClassDiagram() as unknown as { elements: { kind: string }[] };
    doc.elements[1]!.kind = 'clas';
    const [issue] = validateDiagram(doc);
    expect(issue).toMatchObject({ path: 'elements[1].kind', fix: "Did you mean 'class'?" });
    expect(issue!.message).toContain("elements[1] ('pedido')");
    expect(issue!.message).toContain('class diagram');
  });

  it('suggests the right field name for a typo', () => {
    const doc = tiendaClassDiagram() as unknown as { elements: Record<string, unknown>[] };
    doc.elements[0]!.atributes = doc.elements[0]!.attributes;
    delete doc.elements[0]!.attributes;
    const [issue] = validateDiagram(doc);
    expect(issue).toMatchObject({
      path: 'elements[0].atributes',
      fix: "Did you mean 'attributes'?",
    });
  });

  it('lists allowed fields when nothing is close', () => {
    const doc = { ...devolucionFlowchart(), colour: 'red' };
    const [issue] = validateDiagram(doc);
    expect(issue!.fix).toContain('Allowed fields:');
  });

  it('proposes a kebab-case id', () => {
    const doc = tiendaClassDiagram();
    doc.elements[2]!.id = 'Item Pedido';
    const [issue] = validateDiagram(doc);
    expect(issue).toMatchObject({ path: 'elements[2].id', fix: "Use 'item-pedido'." });
  });

  it('reports a missing required field', () => {
    const doc = devolucionFlowchart() as unknown as Record<string, unknown>;
    delete doc.title;
    const [issue] = validateDiagram(doc);
    expect(issue).toMatchObject({ path: 'title' });
    expect(issue!.message).toContain("missing the required field 'title'");
    expectActionable(issue);
  });

  it('explains an unsupported version', () => {
    const [issue] = validateDiagram({ ...devolucionFlowchart(), version: 2 });
    expect(issue!.message).toContain('format version 1');
    expect(issue!.fix).toBe('Set "version: 1".');
  });
});

describe('duplicate ids', () => {
  it('flags a second element with the same id', () => {
    const doc = devolucionFlowchart();
    doc.elements[3]!.id = 'verificar';
    const [issue] = only(validateDiagram(doc), 'duplicate-id');
    expect(issue).toMatchObject({ severity: 'error', path: 'elements[3].id' });
    expect(issue!.message).toContain('first at elements[2].id');
    expectActionable(issue);
  });

  it('flags a relation that reuses an element id', () => {
    const doc = devolucionFlowchart();
    doc.relations[0]!.id = 'solicitar';
    expect(only(validateDiagram(doc), 'duplicate-id')[0]?.path).toBe('relations[0].id');
  });
});

describe('references', () => {
  it('suggests the element a relation probably meant', () => {
    const doc = tiendaClassDiagram();
    doc.relations[2]!.to = 'prodcto';
    const [issue] = only(validateDiagram(doc), 'unknown-reference');
    expect(issue).toMatchObject({ path: 'relations[2].to', fix: "Change 'to' to 'producto'." });
    expect(issue!.message).toBe(
      "relation 'item-incluye-producto' targets 'prodcto', which doesn't exist. Did you mean 'producto'?",
    );
  });

  it('explains when a relation points at another relation', () => {
    const doc = tiendaClassDiagram();
    doc.relations[0]!.from = 'pedido-contiene-items';
    const [issue] = only(validateDiagram(doc), 'unknown-reference');
    expect(issue!.message).toContain('which is a relation');
  });

  it('suggests adding the element when nothing is close', () => {
    const doc = devolucionFlowchart();
    doc.relations[0]!.from = 'inventario';
    const [issue] = only(validateDiagram(doc), 'unknown-reference');
    expect(issue!.fix).toContain("Add an element with id 'inventario'");
  });

  it('checks ids used in steps', () => {
    const doc = tiendaClassDiagram();
    doc.steps![1]!.show = ['pedido', 'cliente-realiza-pedid'];
    const [issue] = only(validateDiagram(doc), 'unknown-reference');
    expect(issue).toMatchObject({
      path: 'steps[1].show[1]',
      fix: "Replace it with 'cliente-realiza-pedido'.",
    });
  });
});

describe('allowed connections', () => {
  function withRelation(
    kind: ClassDocument['relations'][number]['kind'],
    fromKind: string,
    toKind: string,
  ) {
    const doc = tiendaClassDiagram();
    doc.elements[0]!.kind = fromKind as ClassDocument['elements'][number]['kind'];
    doc.elements[1]!.kind = toKind as ClassDocument['elements'][number]['kind'];
    doc.relations[0]!.kind = kind;
    return only(validateDiagram(doc), 'invalid-connection');
  }

  it('rejects a class inheriting from an interface and suggests realization', () => {
    const [issue] = withRelation('inheritance', 'class', 'interface');
    expect(issue).toMatchObject({
      path: 'relations[0].kind',
      fix: "Change the kind to 'realization'.",
    });
  });

  it('rejects realization towards a class', () => {
    const [issue] = withRelation('realization', 'class', 'class');
    expect(issue!.message).toContain('must point to an interface');
  });

  it('rejects enums in inheritance and interfaces realizing interfaces', () => {
    expect(withRelation('inheritance', 'enum', 'class')).toHaveLength(1);
    expect(withRelation('realization', 'interface', 'interface')[0]?.fix).toContain('inheritance');
  });

  it('accepts the valid combinations', () => {
    expect(withRelation('inheritance', 'class', 'abstract')).toEqual([]);
    expect(withRelation('inheritance', 'interface', 'interface')).toEqual([]);
    expect(withRelation('realization', 'class', 'interface')).toEqual([]);
    expect(withRelation('composition', 'class', 'enum')).toEqual([]);
  });

  it('rejects flows into a start or out of an end', () => {
    const doc = devolucionFlowchart();
    doc.relations.push({ id: 'loop', kind: 'flow', from: 'notificar', to: 'solicitar' });
    const issues = only(validateDiagram(doc), 'invalid-connection');
    expect(issues).toHaveLength(1);
    expect(issues[0]!.message).toContain('start');
    expectActionable(issues[0]);
  });
});

describe('pins and flowchart structure', () => {
  it('warns about a pinned position for a missing element', () => {
    const doc = tiendaClassDiagram();
    doc.layout!.pinned!.pago = { x: 1, y: 1 };
    const [issue] = only(validateDiagram(doc), 'stale-pin');
    expect(issue).toMatchObject({ severity: 'warning', path: 'layout.pinned.pago' });
    expectActionable(issue);
  });

  it('warns about a decision with one branch and an unlabelled branch', () => {
    const doc = devolucionFlowchart();
    doc.relations = doc.relations.filter((r) => r.id !== 'f3');
    delete doc.relations.find((r) => r.id === 'f2')!.label;
    const issues = only(validateDiagram(doc), 'flow-structure');
    expect(issues.map((i) => i.path)).toEqual(['elements[1]', 'relations[1].label']);
    expect(issues.every((i) => i.severity === 'warning')).toBe(true);
  });

  it('lists errors before warnings', () => {
    const doc = tiendaClassDiagram();
    doc.layout!.pinned!.pago = { x: 1, y: 1 };
    doc.relations[0]!.to = 'nada';
    expect(validateDiagram(doc).map((i) => i.severity)).toEqual(['error', 'warning']);
  });
});

describe('readDiagram includes semantic issues with line numbers', () => {
  it('opens a file with a dangling reference and points at its line', () => {
    const text = writeDiagram(tiendaClassDiagram()).replace('to: producto', 'to: prodcto');
    const result = readDiagram(text);
    expect(result.ok).toBe(true);
    const issue = result.issues[0]!;
    expect(issue.code).toBe('unknown-reference');
    expect(text.split('\n')[issue.line! - 1]).toContain('to: prodcto');
  });
});

describe('helpers', () => {
  it('formats and parses paths', () => {
    const cases: [Parameters<typeof formatPath>[0], string][] = [
      [[], '$'],
      [['relations', 1, 'to'], 'relations[1].to'],
      [['layout', 'pinned', 'item-pedido'], 'layout.pinned.item-pedido'],
      [['layout', 'pinned', 'a b'], 'layout.pinned["a b"]'],
    ];
    for (const [segments, text] of cases) {
      expect(formatPath(segments)).toBe(text);
      expect(parsePath(text)).toEqual(segments);
    }
  });

  it('slugifies Spanish and CamelCase labels', () => {
    expect(slugify('Añadir al carrito')).toBe('anadir-al-carrito');
    expect(slugify('ItemPedido')).toBe('item-pedido');
    expect(slugify('¿Fotos válidas?')).toBe('fotos-validas');
  });

  it('only suggests plausible typos', () => {
    expect(closest('prodcto', ['producto', 'pedido'])).toBe('producto');
    expect(closest('inventario', ['producto', 'pedido'])).toBeUndefined();
  });
});
