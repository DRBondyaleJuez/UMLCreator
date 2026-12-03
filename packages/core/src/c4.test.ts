import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { C4_BOUNDARY_KIND, c4View, c4Zoomable } from './c4.js';
import type { DiagramDocument } from './schema.js';
import { validateDiagram } from './validate.js';
import { readDiagram } from './yaml.js';

const model = readDiagram(
  readFileSync(new URL('../../../examples/c4-tienda.diagram.yaml', import.meta.url), 'utf8'),
).doc!;

const ids = (doc: DiagramDocument) => doc.elements.map((e) => e.id).sort();
const lines = (doc: DiagramDocument) => doc.relations.map((r) => `${r.from}->${r.to}`).sort();

describe('C4 views', () => {
  it('shows people and systems at the top level, with relations moved up to them', () => {
    const view = c4View(model);
    expect(ids(view)).toEqual(['administrador', 'banco', 'cliente', 'correo', 'tienda']);
    expect(lines(view)).toEqual([
      'administrador->tienda',
      'cliente->tienda',
      'tienda->banco',
      'tienda->correo',
    ]);
  });

  it('zooms into a system: its containers inside a boundary, and who they talk to', () => {
    const view = c4View(model, 'tienda');
    const boundary = view.elements.find((e) => e.id === 'tienda')!;
    expect(boundary.kind).toBe(C4_BOUNDARY_KIND);
    expect(ids(view)).toEqual(
      [
        'administrador',
        'banco',
        'base-datos',
        'cache',
        'cliente',
        'correo',
        'tienda',
        'web',
        'api',
      ].sort(),
    );
    expect(lines(view)).toContain('web->api');
    expect(lines(view)).toContain('api->banco');
    expect(lines(view)).not.toContain('tienda->banco');
  });

  it('zooms into a container: its components, and the neighbours at their own level', () => {
    const view = c4View(model, 'api');
    expect(ids(view)).toContain('controlador-pedidos');
    expect(ids(view)).toContain('web');
    expect(ids(view)).not.toContain('cliente'); // talks to the web app, not to the API
    expect(ids(view)).not.toContain('tienda');
    expect(lines(view)).toContain('web->controlador-pedidos');
    expect(lines(view)).toContain('repositorio-pedidos->base-datos');
  });

  it('lists what can be zoomed into, and leaves other types alone', () => {
    expect(c4Zoomable(model).sort()).toEqual(['api', 'tienda']);
    const flow = { ...model, type: 'flowchart' } as unknown as DiagramDocument;
    expect(c4View(flow, 'tienda')).toBe(flow);
  });

  it('checks the C4 levels', () => {
    expect(validateDiagram(model)).toEqual([]);
    const bad = structuredClone(model);
    const component = bad.elements.find((e) => e.id === 'servicio-pagos') as { parent?: string };
    component.parent = 'tienda';
    expect(validateDiagram(bad)[0]!.message).toContain('belongs inside a container');
  });
});
