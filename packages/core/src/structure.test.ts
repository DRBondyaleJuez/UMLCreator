import { describe, expect, it } from 'vitest';
import type { DiagramDocument, DiagramElement } from './schema.js';
import { validateDiagram } from './validate.js';

describe('package diagrams', () => {
  const doc = (): DiagramDocument => ({
    version: 1,
    id: 'p',
    type: 'package',
    title: 'P',
    elements: [
      { id: 'app', kind: 'package', name: 'app' },
      { id: 'dominio', kind: 'package', name: 'dominio', parent: 'app' },
      { id: 'pedido', kind: 'class', name: 'Pedido', parent: 'dominio' },
      { id: 'infra', kind: 'package', name: 'infra' },
    ],
    relations: [{ id: 'infra-dominio', kind: 'import', from: 'infra', to: 'dominio' }],
  });

  it('nests packages and lets packages depend on packages', () => {
    expect(validateDiagram(doc())).toEqual([]);
  });

  it('does not let a class contain anything', () => {
    const bad = doc();
    (bad.elements as DiagramElement[]).push({
      id: 'x',
      kind: 'class',
      name: 'X',
      parent: 'pedido',
    });
    expect(validateDiagram(bad)[0]).toMatchObject({ code: 'invalid-nesting' });
  });
});

describe('deployment diagrams', () => {
  it('nests artifacts in runtimes in nodes, and connects nodes', () => {
    const doc: DiagramDocument = {
      version: 1,
      id: 'd',
      type: 'deployment',
      title: 'D',
      elements: [
        { id: 'servidor', kind: 'node', name: 'Servidor', technology: 'Ubuntu 24.04' },
        { id: 'jvm', kind: 'environment', name: 'JVM', parent: 'servidor' },
        { id: 'api', kind: 'artifact', name: 'api.jar', parent: 'jvm' },
        { id: 'movil', kind: 'device', name: 'Móvil' },
      ],
      relations: [
        {
          id: 'movil-servidor',
          kind: 'communication',
          from: 'movil',
          to: 'servidor',
          technology: 'HTTPS',
        },
      ],
    };
    expect(validateDiagram(doc)).toEqual([]);
  });
});

describe('object diagrams', () => {
  it('has objects with slot values and links, and no containers', () => {
    const doc: DiagramDocument = {
      version: 1,
      id: 'o',
      type: 'object',
      title: 'O',
      elements: [
        { id: 'ana', kind: 'object', name: 'ana : Cliente', attributes: ['nombre = "Ana"'] },
        { id: 'p1', kind: 'object', name: 'p1 : Pedido', parent: 'ana' },
      ],
      relations: [{ id: 'realiza', kind: 'link', from: 'ana', to: 'p1', label: 'realiza' }],
    };
    expect(validateDiagram(doc).map((i) => i.code)).toEqual(['invalid-nesting']);
  });
});
