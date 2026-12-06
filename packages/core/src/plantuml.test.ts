import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { importPlantuml } from './plantuml.js';
import { readDiagram, writeDiagram } from './yaml.js';

const fixture = (name: string) =>
  readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url), 'utf8');

describe('importPlantuml: class diagrams', () => {
  const result = importPlantuml(fixture('tienda.class.puml'));
  const doc = result.doc!;
  const byId = new Map(doc.elements.map((e) => [e.id, e]));

  it('imports a valid class diagram that survives a save and a reload', () => {
    expect(doc.type).toBe('class');
    expect(doc.title).toBe('Tienda online – modelo de pedidos');
    expect(result.issues.filter((i) => i.severity === 'error')).toEqual([]);
    const text = writeDiagram(doc);
    expect(writeDiagram(readDiagram(text).doc!)).toBe(text);
  });

  it('reads kinds, members and aliases, with ids built from the names', () => {
    expect(byId.get('pagable')).toMatchObject({
      kind: 'interface',
      methods: ['+pagar(): Boolean'],
    });
    expect(byId.get('persona')).toMatchObject({ kind: 'abstract' });
    expect(byId.get('persona')).toMatchObject({
      attributes: ['+nombre: String', '+email: String'],
    });
    expect(byId.get('cliente')).toMatchObject({
      attributes: ['+teléfono: String'],
      methods: ['+registrarse()'],
    });
    expect(byId.get('linea-de-pedido')).toMatchObject({ kind: 'class', name: 'Línea de pedido' });
    expect(byId.get('estado')).toMatchObject({
      kind: 'enum',
      attributes: ['PENDIENTE', 'ENVIADO'],
    });
    // "Producto : +precio : Double" outside the block.
    expect(byId.get('producto')).toMatchObject({ attributes: ['+precio: Double'] });
  });

  it('reads relations with direction, labels and multiplicities', () => {
    const rel = (from: string, to: string) =>
      doc.relations.find((r) => r.from === from && r.to === to);
    expect(rel('cliente', 'persona')).toMatchObject({ kind: 'inheritance' });
    expect(rel('pedido', 'pagable')).toMatchObject({ kind: 'realization' });
    expect(rel('cliente', 'pedido')).toMatchObject({
      kind: 'association',
      label: 'realiza',
      multiplicity: { from: '1', to: '0..*' },
    });
    expect(rel('pedido', 'linea-de-pedido')).toMatchObject({
      kind: 'composition',
      multiplicity: { from: '1', to: '1..*' },
    });
    expect(rel('linea-de-pedido', 'producto')).toMatchObject({ kind: 'aggregation' });
    expect(rel('pedido', 'estado')).toMatchObject({ kind: 'dependency', label: 'usa' });
    expect(rel('cliente', 'producto')).toMatchObject({ kind: 'association' });
    expect(doc.relations).toHaveLength(7);
  });

  it('reports what it skips, with line numbers', () => {
    const lines = result.issues.map((i) => i.line);
    expect(result.issues.every((i) => i.code === 'unsupported-syntax')).toBe(true);
    expect(lines).toEqual([4, 47]); // skinparam, note
    expect(result.issues[0]!.message).toContain('skinparam');
    expect(result.issues[1]!.message).toContain('note');
  });

  it('is deterministic', () => {
    expect(writeDiagram(importPlantuml(fixture('tienda.class.puml')).doc!)).toBe(writeDiagram(doc));
  });

  it('reports an arrow it cannot express', () => {
    const { issues } = importPlantuml('@startuml\nclass A\nclass B\nA #-- B\n@enduml');
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ severity: 'warning', line: 4 });
  });
});

describe('importPlantuml: sequence diagrams', () => {
  const result = importPlantuml(fixture('pago.sequence.puml'));
  const doc = result.doc!;

  it('imports participants with their kinds and display names', () => {
    expect(doc.type).toBe('sequence');
    expect(doc.title).toBe('¿Cómo se paga un pedido?');
    expect(doc.elements.map((e) => [e.id, e.kind, e.name])).toEqual([
      ['cliente', 'actor', 'Cliente'],
      ['servicio-de-pagos', 'participant', 'Servicio de pagos'],
      ['base-de-datos', 'database', 'Base de datos'],
    ]);
  });

  it('reads messages, return, and reversed arrows', () => {
    expect(doc.relations.map((r) => [r.kind, r.from, r.to, r.label])).toEqual([
      ['sync', 'cliente', 'servicio-de-pagos', 'Pagar pedido'],
      ['sync', 'servicio-de-pagos', 'base-de-datos', 'Guardar cobro'],
      ['reply', 'base-de-datos', 'servicio-de-pagos', 'OK'],
      ['async', 'servicio-de-pagos', 'cliente', 'Enviar recibo'],
      ['reply', 'servicio-de-pagos', 'cliente', 'Rechazo'],
      ['sync', 'servicio-de-pagos', 'cliente', 'Reintentar'],
    ]);
  });

  it('reads alt/else and loop fragments', () => {
    const fragments = (doc as unknown as { fragments: Record<string, unknown>[] }).fragments;
    expect(fragments).toHaveLength(2);
    expect(fragments[0]).toMatchObject({
      kind: 'alt',
      label: '¡Pago correcto!',
      else: [{ label: 'Pago rechazado' }],
    });
    expect(fragments[1]).toMatchObject({ kind: 'loop', label: 'cada reintento' });
  });

  it('reports notes and separators, and survives a save and a reload', () => {
    expect(result.issues.map((i) => [i.line, i.severity])).toEqual([
      [21, 'warning'],
      [22, 'warning'],
    ]);
    expect(result.issues[0]!.message).toContain('note');
    const text = writeDiagram(doc);
    expect(writeDiagram(readDiagram(text).doc!)).toBe(text);
  });

  it('warns about a return with nothing to answer', () => {
    const { issues } = importPlantuml('@startuml\nA -> B : hola\nreturn x\nreturn y\n@enduml');
    expect(issues).toHaveLength(1);
    expect(issues[0]!.line).toBe(4);
  });
});

describe('importPlantuml: other input', () => {
  it('uses the options for id and title', () => {
    const { doc } = importPlantuml(fixture('pago.sequence.puml'), { id: 'pago', title: 'Pago' });
    expect(doc).toMatchObject({ id: 'pago', title: 'Pago' });
  });

  it('is an error when the text is not a class or sequence diagram', () => {
    const result = importPlantuml('@startuml\nstart\n:hola;\nstop\n@enduml');
    expect(result.doc).toBeUndefined();
    expect(result.issues[0]).toMatchObject({ severity: 'error', code: 'unsupported-syntax' });
  });
});
