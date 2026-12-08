import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { diagramFromTemplate } from './agent.js';
import { validateDiagram } from './validate.js';
import { readDiagram, writeDiagram } from './yaml.js';

const exampleText = readFileSync(
  new URL('../../../examples/state-pedido.diagram.yaml', import.meta.url),
  'utf8',
);

function template() {
  const result = readDiagram(exampleText);
  if (!result.ok) throw new Error('example does not read');
  return result.doc;
}

describe('diagramFromTemplate', () => {
  it('keeps the content and gives the copy its own title and id', () => {
    const source = template();
    const copy = diagramFromTemplate(source, { title: '  Pedidos de la sucursal ñandú ' });
    expect(copy.title).toBe('Pedidos de la sucursal ñandú');
    expect(copy.id).toBe('pedidos-de-la-sucursal-nandu');
    expect(copy.type).toBe(source.type);
    expect(copy.elements).toEqual(source.elements);
    expect(copy.relations).toEqual(source.relations);
    expect(copy.$schema).toBeUndefined();
    expect(copy.description).toBeUndefined();
    expect(validateDiagram(copy).filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('does not share objects with the template', () => {
    const source = template();
    const copy = diagramFromTemplate(source, { title: 'Copia' });
    copy.elements[0]!.name = 'Cambiado';
    expect(source.elements[0]!.name).not.toBe('Cambiado');
  });

  it('writes the same text for the same input, with Spanish text intact', () => {
    const a = writeDiagram(diagramFromTemplate(template(), { title: '¿Qué pasa?', id: 'que' }));
    const b = writeDiagram(diagramFromTemplate(template(), { title: '¿Qué pasa?', id: 'que' }));
    expect(a).toBe(b);
    expect(a).toContain('title: ¿Qué pasa?');
    expect(a).toContain('Inicio preparación');
  });

  it('refuses an empty title', () => {
    expect(() => diagramFromTemplate(template(), { title: '  ' })).toThrow(/title is empty/);
  });
});
