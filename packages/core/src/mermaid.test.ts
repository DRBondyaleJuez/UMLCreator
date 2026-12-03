import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { exportMermaid, importMermaid, mermaidBlocks } from './mermaid.js';
import type { Issue } from './issues.js';
import type { DiagramDocument } from './schema.js';
import { readDiagram, writeDiagram } from './yaml.js';

const reference = readFileSync(
  new URL('../../../docs/reference/uml-examples.md', import.meta.url),
  'utf8',
);
const blocks = mermaidBlocks(reference);

const imported = (index: number, options = {}) => {
  const block = blocks[index]!;
  return importMermaid(block.code, options, block.line);
};

const errors = (issues: Issue[]) => issues.filter((i) => i.severity === 'error');

describe('mermaidBlocks', () => {
  it('finds the five diagrams of the course PDF', () => {
    expect(blocks).toHaveLength(5);
    expect(blocks[0]!.code.startsWith('flowchart TB')).toBe(true);
    expect(blocks[2]!.code.startsWith('sequenceDiagram')).toBe(true);
  });
});

describe('importMermaid with the reference examples', () => {
  it('imports every block into a valid diagram without warnings', () => {
    for (const [index, block] of blocks.entries()) {
      const result = imported(index);
      expect(result.issues, block.heading).toEqual([]);
      expect(result.doc, block.heading).toBeDefined();
      // And it survives a save and a reload byte for byte.
      const text = writeDiagram(result.doc!);
      expect(writeDiagram(readDiagram(text).doc!)).toBe(text);
    }
  });

  it('reads a use case view: stadium nodes outside the subgraph are actors', () => {
    const doc = imported(0).doc!;
    expect(doc.type).toBe('usecase');
    const byId = new Map(doc.elements.map((e) => [e.id, e]));
    expect(byId.get('cliente')).toMatchObject({ kind: 'actor', name: 'Cliente' });
    expect(byId.get('sistema-tienda-online')).toMatchObject({ kind: 'system' });
    expect(byId.get('anadir-al-carrito')).toMatchObject({
      kind: 'usecase',
      name: 'Añadir al carrito',
      parent: 'sistema-tienda-online',
    });
    // "Cliente --> UC1 & UC2 & UC3 & UC4" is four associations.
    expect(doc.relations.filter((r) => r.from === 'cliente')).toHaveLength(4);
    expect(doc.relations.every((r) => r.kind === 'association')).toBe(true);
  });

  it('reads a flowchart with decisions, labelled branches and chains', () => {
    const doc = imported(1).doc!;
    expect(doc.type).toBe('flowchart');
    expect(doc.layout?.direction).toBe('right');
    const decision = doc.elements.find((e) => e.name === '¿Dentro de 30 días?')!;
    expect(decision).toMatchObject({ id: 'dentro-de-30-dias', kind: 'decision' });
    const branches = doc.relations.filter((r) => r.from === decision.id);
    expect(branches.map((r) => r.label).sort()).toEqual(['No', 'Sí']);
    // "E --> H[...] --> I[...]" is two flows.
    expect(doc.relations.find((r) => r.from === 'procesar-reembolso')?.to).toBe(
      'notificar-cliente',
    );
    expect(doc.relations).toHaveLength(12);
  });

  it('reads a sequence diagram: aliases become names, --> > is a reply', () => {
    const doc = imported(2).doc!;
    expect(doc.type).toBe('sequence');
    expect(doc.elements.map((e) => e.id)).toEqual([
      'cliente',
      'web-frontend',
      'api-backend',
      'servicio-pagos',
      'banco',
      'base-de-datos',
    ]);
    expect(doc.relations).toHaveLength(12);
    expect(doc.relations[0]).toMatchObject({
      id: 'confirmar-compra',
      kind: 'sync',
      from: 'cliente',
      to: 'web-frontend',
    });
    expect(doc.relations[3]).toMatchObject({ kind: 'reply', label: 'Stock disponible' });
  });

  it('reads a class diagram with members, multiplicities and labels', () => {
    const doc = imported(3).doc!;
    expect(doc.type).toBe('class');
    const cliente = doc.elements.find(
      (e) => e.id === 'cliente',
    ) as DiagramDocument['elements'][number] & {
      attributes?: string[];
      methods?: string[];
    };
    expect(cliente.attributes).toContain('+nombre: String');
    expect(cliente.methods).toContain('+registrarse()');
    expect(doc.elements.map((e) => e.id)).toContain('item-pedido');
    expect(doc.relations.find((r) => r.kind === 'composition')).toMatchObject({
      from: 'pedido',
      to: 'item-pedido',
      label: 'contiene',
      multiplicity: { from: '1', to: '1..*' },
    });
  });

  it('reads a component view: groups, databases and external systems', () => {
    const doc = imported(4).doc!;
    expect(doc.type).toBe('component');
    const byId = new Map(doc.elements.map((e) => [e.id, e as { kind: string; parent?: string }]));
    expect(byId.get('backend-services')?.kind).toBe('group');
    expect(byId.get('api-gateway')).toMatchObject({
      kind: 'component',
      parent: 'backend-services',
    });
    expect(byId.get('base-de-datos')?.kind).toBe('database');
    expect(byId.get('api-banco')?.kind).toBe('external');
    expect(doc.relations.filter((r) => r.from === 'api-gateway')).toHaveLength(5);
  });

  it('can force a type for a flowchart with subgraphs', () => {
    const doc = imported(0, { type: 'component' }).doc!;
    expect(doc.type).toBe('component');
    expect(doc.elements.find((e) => e.id === 'sistema-tienda-online')?.kind).toBe('group');
  });
});

describe('unsupported Mermaid', () => {
  it('reports what it skipped, with the line, instead of dropping it silently', () => {
    const result = importMermaid(
      ['sequenceDiagram', '  A->>B: hola', '  Note over A,B: una nota', '  rect rgb(0,0,0)'].join(
        '\n',
      ),
    );
    expect(result.doc!.relations).toHaveLength(1);
    expect(result.issues.map((i) => [i.code, i.line])).toEqual([
      ['unsupported-syntax', 3],
      ['unsupported-syntax', 4],
    ]);
  });

  it('refuses diagram kinds it cannot import, as an error', () => {
    const result = importMermaid('pie title Ventas\n  "A" : 1');
    expect(result.doc).toBeUndefined();
    expect(errors(result.issues)[0]!.message).toContain('"pie"');
  });

  it('warns about styling it leaves to the theme', () => {
    const result = importMermaid('flowchart TD\n  A --> B\n  style A fill:#f00');
    expect(result.doc!.relations).toHaveLength(1);
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0]!.severity).toBe('warning');
  });

  it('imports alt fragments with their else sections', () => {
    const result = importMermaid(
      [
        'sequenceDiagram',
        '  C->>T: Pagar',
        '  alt Pago aprobado',
        '    T-->>C: OK',
        '  else Rechazado',
        '    T-->>C: Error',
        '  end',
      ].join('\n'),
    );
    expect(result.issues).toEqual([]);
    const doc = result.doc as DiagramDocument & { fragments?: unknown[] };
    expect(doc.fragments).toEqual([
      {
        id: 'alt-pago-aprobado',
        kind: 'alt',
        label: 'Pago aprobado',
        from: 'ok',
        to: 'error',
        else: [{ at: 'error', label: 'Rechazado' }],
      },
    ]);
  });
});

describe('exportMermaid', () => {
  it('round-trips the reference examples: export, import, same diagram', () => {
    for (const [index, block] of blocks.entries()) {
      const doc = imported(index).doc!;
      const { text, issues } = exportMermaid(doc);
      expect(issues).toEqual([]);
      const again = importMermaid(text!, { type: doc.type as 'flowchart' });
      expect(again.issues, block.heading).toEqual([]);
      const shape = (d: DiagramDocument) => ({
        type: d.type,
        elements: d.elements.map((e) => [e.id, e.kind, e.name, (e as { parent?: string }).parent]),
        relations: d.relations.map((r) => [r.kind, r.from, r.to, r.label]),
      });
      expect(shape(again.doc!), block.heading).toEqual(shape(doc));
    }
  });

  it('writes the class diagram the way Mermaid expects', () => {
    const { text } = exportMermaid(imported(3).doc!);
    expect(text).toContain('  Pedido "1" *-- "1..*" ItemPedido : contiene\n');
    expect(text).toContain('    +nombre: String\n');
  });

  it('keeps sequence fragments', () => {
    const doc = importMermaid(
      'sequenceDiagram\n  A->>B: uno\n  loop Cada item\n    B->>A: dos\n  end\n',
    ).doc!;
    expect(exportMermaid(doc).text).toBe(
      [
        'sequenceDiagram',
        '  participant a as A',
        '  participant b as B',
        '  a->>b: uno',
        '  loop Cada item',
        '    b->>a: dos',
        '  end',
        '',
      ].join('\n'),
    );
  });

  it('renames ids Mermaid reads as keywords, and drops the brackets it adds itself', () => {
    const flow = importMermaid('flowchart TD\n  A([Inicio]) --> B([End])').doc!;
    expect(flow.elements.map((e) => [e.id, e.kind])).toEqual([
      ['inicio', 'start'],
      ['end', 'end'],
    ]);
    expect(exportMermaid(flow).text).toContain('  inicio --> end_\n');
    const quoted = importMermaid('flowchart LR\n  A["Lista [beta]"] --> B{"¿Sí?"}').doc!;
    expect(quoted.elements.map((e) => e.name)).toEqual(['Lista [beta]', '¿Sí?']);
    const seq = importMermaid(
      'sequenceDiagram\n  A->>B: uno\n  opt [con stock]\n    B->>A: dos\n  end',
    ).doc!;
    expect(exportMermaid(seq).text).toContain('  opt con stock\n');
  });

  it('refuses types Mermaid has no syntax for here', () => {
    const doc = { version: 1, id: 'x', type: 'er', title: 'X', elements: [], relations: [] };
    const { text, issues } = exportMermaid(doc as unknown as DiagramDocument);
    expect(text).toBeUndefined();
    expect(issues[0]!.severity).toBe('error');
  });
});
